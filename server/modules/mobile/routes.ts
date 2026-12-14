import { randomUUID } from "node:crypto"
import type { FastifyInstance } from "fastify"
import { IsNull } from "typeorm"
import { z } from "zod"
import {
  ApiCredential,
  Instance,
  InstanceMembership,
  Session,
  ResourceRecord,
} from "../../db/entities.js"
import { audit } from "../../security/audit.js"
import {
  requireActiveInstance,
  requirePermission,
  requireSession,
} from "../../security/auth.js"
import { hashOpaque, randomToken, safeEqual } from "../../security/crypto.js"
import { AppError } from "../../security/errors.js"

const mobileInitSchema = z.object({
  deviceId: z.string().trim().min(16).max(180),
  deviceName: z.string().trim().min(1).max(180),
  platform: z.string().trim().min(1).max(80),
  publicKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  deviceType: z.enum(["phone", "tablet", "pc", "other"]).optional(),
  clientVersion: z.string().trim().min(1).max(80).optional(),
  osVersion: z.string().trim().min(1).max(180).optional(),
})

const mobileApprovalSchema = z.object({
  requestId: z.string().uuid(),
  approved: z.boolean(),
})

const mobileExchangeSchema = z.object({
  requestId: z.string().uuid(),
  pollToken: z.string().min(32).optional(),
  exchangeToken: z.string().min(32).optional(),
})

const signedMobileCredentialLifetimeMs = 7 * 24 * 60 * 60 * 1000
const legacyMobileCredentialLifetimeMs = 30 * 24 * 60 * 60 * 1000

const mobileManagerScopes = [
  "dashboard:read",
  "screens:read",
  "screens:write",
  "rooms:read",
  "rooms:write",
  "meetings:read",
  "meetings:write",
  "alerts:read",
  "alerts:write",
  "assets:read",
  "assets:write",
  "playlists:read",
  "playlists:write",
  "layouts:read",
  "layouts:write",
] as const

const legacyMobileManagerScopes = [
  "dashboard:read",
  "screens:read",
  "screens:write",
  "rooms:read",
  "meetings:read",
  "alerts:read",
  "assets:read",
  "playlists:read",
  "layouts:read",
] as const

export async function registerMobileRoutes(app: FastifyInstance) {
  const records = app.db.getRepository(ResourceRecord)
  const credentials = app.db.getRepository(ApiCredential)

  app.get("/api/mobile/connect/auth", async () => ({
    version: 2,
    authorization: ["Bearer", "Ed25519-Signature"],
    flow: "poll-and-exchange",
    tokenReturnedOnce: true,
  }))

  app.post(
    "/api/mobile/connect/init",
    { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } },
    async (request, reply) => {
      const input = mobileInitSchema.parse(request.body)
      const signedConnection = Boolean(input.publicKey)
      const pollToken = signedConnection ? null : randomToken()
      const now = new Date()
      const record = await records.save({
        id: randomUUID(),
        kind: "mobile-connect",
        name: input.deviceName,
        data: {
          ...input,
          requestIp: request.ip,
          userAgent:
            typeof request.headers["user-agent"] === "string"
              ? request.headers["user-agent"].slice(0, 300)
              : null,
          requestedScopes: [...mobileManagerScopes],
          authMode: signedConnection ? "signature" : "bearer",
          pollTokenHash: pollToken
            ? hashOpaque(pollToken, app.config.tokenPepper)
            : null,
          state: "pending",
          expiresAt: new Date(now.getTime() + 10 * 60_000).toISOString(),
        },
        version: 1,
        createdAt: now,
        updatedAt: now,
      })
      return reply.code(201).send({
        requestId: record.id,
        ...(pollToken ? { pollToken } : {}),
        expiresAt: record.data.expiresAt,
      })
    },
  )

  app.get("/api/mobile/connect/status", async (request) => {
    const query = z
      .object({ requestId: z.string().uuid() })
      .parse(request.query)
    const record = await records.findOneBy({
      id: query.requestId,
      kind: "mobile-connect",
    })
    const signedConnection = record?.data.authMode === "signature"
    const pollToken = request.headers["x-mobile-poll-token"]
    const validProof = signedConnection && request.mobileProofId === record?.id
    const validPollToken =
      !signedConnection &&
      typeof pollToken === "string" &&
      pollToken.length >= 32 &&
      record !== null &&
      safeEqual(
        String(record.data.pollTokenHash),
        hashOpaque(pollToken, app.config.tokenPepper),
      )
    if (!record || (!validProof && !validPollToken)) {
      throw new AppError(
        404,
        "MOBILE_REQUEST_NOT_FOUND",
        "Demande introuvable.",
      )
    }
    const expiresAt = Date.parse(String(record.data.expiresAt))
    if (
      (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) &&
      (record.data.state === "pending" || record.data.state === "approved")
    ) {
      record.data = { ...record.data, state: "expired" }
      record.version += 1
      record.updatedAt = new Date()
      await records.save(record)
    }
    const state = String(record.data.state)
    return {
      requestId: record.id,
      state,
      ...(state === "approved"
        ? !signedConnection
          ? {
            exchangeToken: hashOpaque(
              `${record.id}.${pollToken as string}.exchange`,
              app.config.tokenPepper,
            ),
            }
          : {}
        : {}),
    }
  })

  app.get(
    "/api/mobile/connect/requests",
    { preHandler: requirePermission("security:write") },
    async () => {
      // Pairing requests remain unassigned until an administrator approves one.
      const items = await records.find({
        where: { kind: "mobile-connect", instanceId: IsNull() },
        order: { createdAt: "DESC" },
        take: 100,
      })
      return {
        records: items.map((record) => ({
          id: record.id,
          name: record.name,
          state: record.data.state,
          platform: record.data.platform,
          clientVersion: record.data.clientVersion ?? null,
          osVersion: record.data.osVersion ?? null,
          requestIp: record.data.requestIp ?? null,
          userAgent: record.data.userAgent ?? null,
          createdAt: record.createdAt,
          expiresAt: record.data.expiresAt,
          scopes: Array.isArray(record.data.requestedScopes)
            ? record.data.requestedScopes.filter(
                (scope): scope is string => typeof scope === "string",
              )
            : [...legacyMobileManagerScopes],
        })),
      }
    },
  )

  async function approve(request: Parameters<typeof requireSession>[0]) {
    const instanceId = requireActiveInstance(request)
    const input = mobileApprovalSchema.parse(request.body)
    const record = await records.findOneBy({
      id: input.requestId,
      kind: "mobile-connect",
      instanceId: IsNull(),
    })
    if (!record || record.data.state !== "pending") {
      throw new AppError(
        409,
        "MOBILE_REQUEST_NOT_PENDING",
        "Cette demande n’est plus en attente.",
      )
    }
    const expiresAt = Date.parse(String(record.data.expiresAt))
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      record.data = { ...record.data, state: "expired" }
      record.version += 1
      await records.save(record)
      throw new AppError(
        409,
        "MOBILE_REQUEST_EXPIRED",
        "Cette demande a expiré.",
      )
    }
    const actor = requireSession(request).user.username
    record.data = {
      ...record.data,
      state: input.approved ? "approved" : "refused",
      decidedBy: actor,
      decidedAt: new Date().toISOString(),
      ...(input.approved ? { approvedBy: actor } : {}),
    }
    record.instanceId = instanceId
    record.version += 1
    record.updatedAt = new Date()
    await records.save(record)
    await audit(
      request,
      input.approved ? "approve" : "refuse",
      "mobile-connect",
      record.id,
      "success",
    )
    return { requestId: record.id, state: record.data.state }
  }

  app.post(
    "/api/mobile/connect/approve",
    { preHandler: requirePermission("security:write") },
    approve,
  )

  app.post(
    "/api/mobile/connect/exchange",
    { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } },
    async (request, reply) => {
      const input = mobileExchangeSchema.parse(request.body)
      const result = await app.db.transaction(async (manager) => {
        const repository = manager.getRepository(ResourceRecord)
        const record = await repository.findOneBy({
          id: input.requestId,
          kind: "mobile-connect",
        })
        if (!record || record.data.state !== "approved") {
          throw new AppError(
            409,
            "MOBILE_REQUEST_NOT_APPROVED",
            "Cette demande n’est pas approuvée.",
          )
        }
        const instanceId = record.instanceId
        if (!instanceId) {
          throw new AppError(
            409,
            "MOBILE_REQUEST_INSTANCE_REQUIRED",
            "La demande mobile approuvée n’est associée à aucune instance.",
          )
        }
        const signedConnection = record.data.authMode === "signature"
        const pollValid = signedConnection
          ? request.mobileProofId === record.id
          : typeof input.pollToken === "string" &&
            safeEqual(
              String(record.data.pollTokenHash),
              hashOpaque(input.pollToken, app.config.tokenPepper),
            )
        const exchangeValid =
          signedConnection ||
          (typeof input.pollToken === "string" &&
            typeof input.exchangeToken === "string" &&
            safeEqual(
              hashOpaque(
                `${record.id}.${input.pollToken}.exchange`,
                app.config.tokenPepper,
              ),
              input.exchangeToken,
            ))
        if (!pollValid || !exchangeValid) {
          throw new AppError(
            401,
            "MOBILE_EXCHANGE_INVALID",
            "Échange invalide.",
          )
        }
        const expiresAt = Date.parse(String(record.data.expiresAt))
        if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
          record.data = { ...record.data, state: "expired" }
          record.version += 1
          record.updatedAt = new Date()
          await repository.save(record)
          return { expired: true as const }
        }
        const scopes = Array.isArray(record.data.requestedScopes)
          ? record.data.requestedScopes.filter(
              (scope): scope is string => typeof scope === "string",
            )
          : [...legacyMobileManagerScopes]
        const deviceId = String(record.data.deviceId)
        const previousCredentials = await manager
          .getRepository(ApiCredential)
          .findBy({
            ownerType: "mobile-manager",
            ownerId: deviceId,
            instanceId,
          })
        const previousIds = previousCredentials.map(
          (credential) => credential.id,
        )
        for (const credential of previousCredentials) {
          await manager
            .getRepository(Session)
            .delete({ username: `mobile-manager:${credential.id}` })
        }
        await manager.getRepository(ApiCredential).delete({
          ownerType: "mobile-manager",
          ownerId: deviceId,
          instanceId,
        })
        const connectionRecords = await repository.find({
          where: {
            kind: "mobile-connect",
            instanceId,
          },
        })
        const oldRecords = connectionRecords.filter(
          (item) =>
            previousIds.includes(String(item.data.credentialId)) ||
            (item.data.state === "consumed" &&
              item.data.deviceId === deviceId &&
              typeof item.data.approvedBy === "string"),
        )
        if (oldRecords.length) await repository.remove(oldRecords)
        const rawToken = randomToken(48)
        const now = new Date()
        const instance = await manager
          .getRepository(Instance)
          .findOneBy({ id: instanceId })
        const credential = await manager.getRepository(ApiCredential).save({
          id: randomUUID(),
          instanceId: record.instanceId,
          ownerType: "mobile-manager",
          ownerId: deviceId,
          tokenHash: hashOpaque(rawToken, app.config.tokenPepper),
          scopes,
          expiresAt: new Date(
            now.getTime() +
              (signedConnection
                ? signedMobileCredentialLifetimeMs
                : legacyMobileCredentialLifetimeMs),
          ),
          revokedAt: null,
          createdAt: now,
          lastUsedAt: null,
        })
        record.data = {
          ...record.data,
          state: "consumed",
          pollTokenHash: null,
          credentialId: credential.id,
        }
        record.version += 1
        record.updatedAt = now
        await repository.save(record)
        return {
          expired: false as const,
          rawToken,
          credential,
          accountName:
            typeof record.data.approvedBy === "string"
              ? record.data.approvedBy
              : null,
          instanceId,
          instanceName: instance?.name ?? null,
          authMode: signedConnection ? ("signature" as const) : ("bearer" as const),
        }
      })
      if (result.expired) {
        throw new AppError(
          409,
          "MOBILE_REQUEST_EXPIRED",
          "Cette demande mobile a expiré.",
        )
      }
      return reply.code(201).send({
        ...(result.authMode === "signature"
          ? { credentialId: result.credential.id, tokenType: "Signature" }
          : { accessToken: result.rawToken, tokenType: "Bearer" }),
        scopes: result.credential.scopes,
        expiresAt: result.credential.expiresAt,
        accountName: result.accountName,
        instanceId: result.instanceId,
        instanceName: result.instanceName,
      })
    },
  )

  app.post(
    "/api/mobile/connect/rotate",
    { config: { rateLimit: { max: 20, timeWindow: "15 minutes" } } },
    async (request) => {
      const auth = request.apiKeyAuth
      if (auth?.ownerType !== "mobile-manager") {
        throw new AppError(
          401,
          "MOBILE_CREDENTIAL_REQUIRED",
          "Credential mobile requis.",
        )
      }
      const result = await app.db.transaction(async (manager) => {
        const repository = manager.getRepository(ApiCredential)
        const current = await repository.findOneBy({ id: auth.credentialId })
        if (
          !current ||
          current.revokedAt ||
          !current.instanceId ||
          (current.expiresAt && current.expiresAt.getTime() <= Date.now())
        ) {
          throw new AppError(
            401,
            "MOBILE_CREDENTIAL_EXPIRED",
            "La session mobile a expiré. Demandez une nouvelle autorisation.",
          )
        }
        const now = new Date()
        const replacementToken = randomToken(48)
        const replacement = await repository.save({
          id: randomUUID(),
          instanceId: current.instanceId,
          ownerType: current.ownerType,
          ownerId: current.ownerId,
          tokenHash: hashOpaque(replacementToken, app.config.tokenPepper),
          scopes: current.scopes,
          expiresAt: new Date(
            now.getTime() +
              (auth.authMethod === "signature"
                ? signedMobileCredentialLifetimeMs
                : legacyMobileCredentialLifetimeMs),
          ),
          revokedAt: null,
          createdAt: now,
          lastUsedAt: now,
        })
        await manager.getRepository(Session).delete({
          username: `mobile-manager:${current.id}`,
        })
        await repository.delete({ id: current.id })

        const connectionRecords = await manager
          .getRepository(ResourceRecord)
          .find({
            where: {
              kind: "mobile-connect",
              instanceId: current.instanceId,
            },
          })
        const matchingRecords = connectionRecords
          .filter(
            (connection) =>
              connection.data.credentialId === current.id ||
              (connection.data.state === "consumed" &&
                connection.data.deviceId === current.ownerId &&
                typeof connection.data.approvedBy === "string"),
          )
          .sort(
            (left, right) =>
              right.updatedAt.getTime() - left.updatedAt.getTime(),
          )
        const [connection, ...duplicates] = matchingRecords
        if (connection) {
          connection.data = {
            ...connection.data,
            credentialId: replacement.id,
          }
          connection.version += 1
          connection.updatedAt = now
          await manager.getRepository(ResourceRecord).save(connection)
        }
        if (duplicates.length) {
          await manager.getRepository(ResourceRecord).remove(duplicates)
        }
        return {
          credentialId: replacement.id,
          accessToken: replacementToken,
          expiresAt: replacement.expiresAt,
        }
      })
      return auth.authMethod === "signature"
        ? {
            credentialId: result.credentialId,
            expiresAt: result.expiresAt,
            tokenType: "Signature",
          }
        : {
            accessToken: result.accessToken,
            expiresAt: result.expiresAt,
            tokenType: "Bearer",
          }
    },
  )

  app.get("/api/mobile/connect/instances", async (request) => {
    const auth = request.apiKeyAuth
    if (auth?.ownerType !== "mobile-manager") {
      throw new AppError(
        401,
        "MOBILE_CREDENTIAL_REQUIRED",
        "Credential mobile requis.",
      )
    }
    const credential = await credentials.findOneBy({
      id: auth.credentialId,
      ownerType: "mobile-manager",
      revokedAt: IsNull(),
    })
    if (!credential) {
      throw new AppError(401, "MOBILE_CREDENTIAL_REVOKED", "Credential mobile révoqué.")
    }
    const connectionRecords = await records.find({
      where: { kind: "mobile-connect" },
    })
    const connection = connectionRecords.find(
      (record) => record.data.credentialId === credential.id,
    )
    if (!connection || typeof connection.data.approvedBy !== "string") {
      throw new AppError(403, "MOBILE_CREDENTIAL_OWNER_UNKNOWN", "Propriétaire mobile introuvable.")
    }
    const username = connection.data.approvedBy
    const memberships = await app.db
      .getRepository(InstanceMembership)
      .findBy({ username, disabled: false })
    const instances = await Promise.all(
      memberships.map(async (membership) => {
        const instance = await app.db
          .getRepository(Instance)
          .findOneBy({ id: membership.instanceId })
        return instance
          ? {
              id: instance.id,
              name: instance.name,
              role: membership.role,
              active: instance.id === credential.instanceId,
            }
          : null
      }),
    )
    return { records: instances.filter((instance) => instance !== null) }
  })

  app.post(
    "/api/mobile/connect/instances/:instanceId/activate",
    async (request) => {
      const auth = request.apiKeyAuth
      if (auth?.ownerType !== "mobile-manager") {
        throw new AppError(
          401,
          "MOBILE_CREDENTIAL_REQUIRED",
          "Credential mobile requis.",
        )
      }
      const { instanceId } = z
        .object({ instanceId: z.string().trim().min(1).max(36) })
        .parse(request.params)
      const credential = await credentials.findOneBy({
        id: auth.credentialId,
        ownerType: "mobile-manager",
        revokedAt: IsNull(),
      })
      if (!credential) {
        throw new AppError(401, "MOBILE_CREDENTIAL_REVOKED", "Credential mobile révoqué.")
      }
      const connectionRecords = await records.find({
        where: { kind: "mobile-connect" },
      })
      const connection = connectionRecords.find(
        (record) => record.data.credentialId === credential.id,
      )
      if (!connection || typeof connection.data.approvedBy !== "string") {
        throw new AppError(403, "MOBILE_CREDENTIAL_OWNER_UNKNOWN", "Propriétaire mobile introuvable.")
      }
      const membership = await app.db
        .getRepository(InstanceMembership)
        .findOneBy({
          instanceId,
          username: connection.data.approvedBy,
          disabled: false,
        })
      if (!membership) {
        throw new AppError(
          403,
          "INSTANCE_ACCESS_REQUIRED",
          "Vous n’êtes pas membre actif de cette instance.",
        )
      }
      const instance = await app.db
        .getRepository(Instance)
        .findOneBy({ id: instanceId })
      if (!instance) {
        throw new AppError(404, "INSTANCE_NOT_FOUND", "Instance introuvable.")
      }
      credential.instanceId = instanceId
      await credentials.save(credential)
      connection.instanceId = instanceId
      connection.version += 1
      connection.updatedAt = new Date()
      await records.save(connection)
      await app.db.getRepository(Session).update(
        { username: `mobile-manager:${credential.id}` },
        { activeInstanceId: instanceId },
      )
      await audit(request, "activate", "mobile-instance", instanceId, "success")
      return {
        activeInstanceId: instanceId,
        instanceId,
        instanceName: instance.name,
      }
    },
  )

  app.get(
    "/api/mobile/connect/sessions",
    {
      preHandler: async (request) => {
        requireSession(request)
      },
    },
    async (request) => {
      const username = requireSession(request).user.username
      const instanceId = requireActiveInstance(request)
      const now = new Date()
      const mobileCredentials = await credentials.find({
        where: { ownerType: "mobile-manager", instanceId },
      })
      const expired = mobileCredentials.filter(
        (credential) =>
          credential.revokedAt ||
          (credential.expiresAt &&
            credential.expiresAt.getTime() <= now.getTime()),
      )
      const expiredIds = new Set(expired.map((credential) => credential.id))
      const connectionRecords = await records.find({
        where: { kind: "mobile-connect", instanceId },
      })
      const expiredRecords = connectionRecords.filter((record) =>
        expiredIds.has(String(record.data.credentialId)),
      )
      if (expired.length || expiredRecords.length) {
        await app.db.transaction(async (manager) => {
          for (const credential of expired) {
            await manager.getRepository(Session).delete({
              username: `mobile-manager:${credential.id}`,
            })
          }
          if (expired.length) {
            await manager.getRepository(ApiCredential).remove(expired)
          }
          if (expiredRecords.length) {
            await manager.getRepository(ResourceRecord).remove(expiredRecords)
          }
        })
      }

      const activeCredentials = new Map(
        mobileCredentials
          .filter(
            (credential) =>
              !expiredIds.has(credential.id) &&
              !credential.revokedAt &&
              credential.expiresAt &&
              credential.expiresAt.getTime() > now.getTime(),
          )
          .map((credential) => [credential.id, credential]),
      )
      return {
        records: connectionRecords
          .filter(
            (record) =>
              record.data.state === "consumed" &&
              record.data.approvedBy === username &&
              typeof record.data.credentialId === "string",
          )
          .flatMap((record) => {
            const credential = activeCredentials.get(
              String(record.data.credentialId),
            )
            return credential
              ? [
                  {
                    id: credential.id,
                    deviceId: credential.ownerId,
                    name: record.data.deviceName ?? record.name,
                    platform: record.data.platform,
                    deviceType:
                      record.data.deviceType === "phone" ||
                      record.data.deviceType === "tablet" ||
                      record.data.deviceType === "pc" ||
                      record.data.deviceType === "other"
                        ? record.data.deviceType
                        : /ipad|tablet/i.test(
                              `${record.data.deviceName ?? ""} ${record.data.platform ?? ""}`,
                            )
                          ? "tablet"
                          : /android|ios|iphone/i.test(
                                String(record.data.platform ?? ""),
                              )
                            ? "phone"
                            : /windows|linux|macos|darwin/i.test(
                                  String(record.data.platform ?? ""),
                                )
                              ? "pc"
                              : "other",
                    createdAt: credential.createdAt,
                    lastUsedAt: credential.lastUsedAt,
                    expiresAt: credential.expiresAt,
                  },
                ]
              : []
          }),
      }
    },
  )

  app.delete(
    "/api/mobile/connect/sessions/:id",
    {
      preHandler: async (request) => {
        requireSession(request)
      },
    },
    async (request) => {
      const { user } = requireSession(request)
      const instanceId = requireActiveInstance(request)
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params)
      const credential = await credentials.findOneBy({
        id,
        ownerType: "mobile-manager",
        instanceId,
      })
      const connectionRecords = await records.find({
        where: { kind: "mobile-connect", instanceId },
      })
      const ownedRecord = connectionRecords.find(
        (record) =>
          record.data.credentialId === id &&
          record.data.approvedBy === user.username,
      )
      if (!credential || !ownedRecord) {
        throw new AppError(
          404,
          "MOBILE_SESSION_NOT_FOUND",
          "Cette session mobile est introuvable.",
        )
      }
      await app.db.transaction(async (manager) => {
        await manager.getRepository(Session).delete({
          username: `mobile-manager:${credential.id}`,
        })
        await manager.getRepository(ApiCredential).delete({ id: credential.id })
        await manager
          .getRepository(ResourceRecord)
          .delete({ id: ownedRecord.id })
      })
      await audit(
        request,
        "revoke",
        "mobile-credential",
        credential.id,
        "success",
      )
      return { ok: true }
    },
  )

  app.get(
    "/api/mobile/connect/web-session",
    { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } },
    async () => {
      throw new AppError(
        410,
        "MOBILE_WEB_SESSION_DISABLED",
        "Les sessions navigateur ne sont pas disponibles pour le gestionnaire mobile.",
      )
    },
  )

  app.get("/api/mobile/connect/remote/status", async (request) => {
    if (request.apiKeyAuth?.ownerType !== "mobile-manager") {
      throw new AppError(
        401,
        "MOBILE_CREDENTIAL_REQUIRED",
        "Credential mobile requis.",
      )
    }
    if (request.apiKeyAuth.authMethod !== "signature") {
      throw new AppError(
        403,
        "MOBILE_SIGNATURE_REQUIRED",
        "L’accès distant mobile exige une credential Ed25519.",
      )
    }
    return {
      transport: "private-overlay",
      browserAccess: false,
      signatureRequired: true,
      cookieSessions: false,
      allowedAddressRanges: ["100.64.0.0/10"],
      credentialScopes: request.apiKeyAuth.scopes,
      instanceId: request.apiKeyAuth.instanceId,
    }
  })

  app.post("/api/mobile/connect/revoke", async (request) => {
    const auth = request.apiKeyAuth
    if (auth?.ownerType !== "mobile-manager") {
      throw new AppError(
        401,
        "MOBILE_CREDENTIAL_REQUIRED",
        "Credential mobile requis.",
      )
    }
    const credential = await credentials.findOneBy({ id: auth.credentialId })
    if (!credential || credential.revokedAt) {
      throw new AppError(
        401,
        "MOBILE_CREDENTIAL_REVOKED",
        "Credential déjà révoqué.",
      )
    }
    credential.revokedAt = new Date()
    await credentials.save(credential)
    await app.db
      .getRepository(Session)
      .delete({ username: `mobile-manager:${credential.id}` })
    await audit(
      request,
      "revoke",
      "mobile-credential",
      credential.id,
      "success",
    )
    return { ok: true }
  })

  app.get("/mobile/connect/approve", async (request, reply) => {
    const query = z
      .object({ requestId: z.string().uuid() })
      .parse(request.query)
    return reply.redirect(
      `/mobile/connect/enroll?requestId=${encodeURIComponent(query.requestId)}`,
    )
  })

  app.get("/mobile/connect/legacy-approve", async (_request, reply) => {
    const nonce = randomToken(18)
    reply
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer")
      .header(
        "Content-Security-Policy",
        [
          "default-src 'none'",
          `script-src 'nonce-${nonce}'`,
          "style-src 'unsafe-inline'",
          "connect-src 'self'",
          "form-action 'self'",
          "base-uri 'none'",
          "frame-ancestors 'none'",
        ].join("; "),
      )
      .type("text/html; charset=utf-8")
    return reply.send(`<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>Autoriser Digital Kiosk Companion</title>
  <style>
    :root{font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#182230;background:#f3f6fa;font-synthesis:none}
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}
    main{width:min(100%,480px);background:#fff;border:1px solid #e3e8ef;border-radius:24px;padding:32px;box-shadow:0 24px 80px #1d355714}
    .brand{display:flex;align-items:center;gap:12px;color:#175cd3;font-weight:700;letter-spacing:.02em}
    .mark{width:42px;height:42px;border-radius:14px;background:#eff8ff;display:grid;place-items:center;font-size:20px}
    h1{font-size:25px;line-height:1.2;margin:28px 0 8px;color:#101828}p{color:#667085;line-height:1.55;margin:8px 0}
    .device{background:#f8fafc;border:1px solid #eaecf0;border-radius:16px;padding:16px;margin:22px 0}
    .device strong{display:block;color:#101828;font-size:16px}.device small{color:#667085}
    .scope-list{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:10px}
    .scope-list li{display:flex;gap:10px;color:#344054;font-size:14px}.check{color:#039855;font-weight:800}
    label{display:grid;gap:7px;margin:16px 0;color:#344054;font-size:14px;font-weight:600}
    input{width:100%;border:1px solid #d0d5dd;border-radius:10px;padding:12px 13px;font:inherit;color:#101828;background:#fff}
    button{width:100%;border:0;border-radius:11px;padding:13px 16px;font:inherit;font-weight:650;cursor:pointer}
    button:disabled{opacity:.55;cursor:wait}.primary{background:#175cd3;color:white}.secondary{background:#fff;color:#344054;border:1px solid #d0d5dd;margin-top:10px}
    .notice{border-radius:11px;padding:12px 14px;margin:16px 0;background:#eff8ff;color:#175cd3;font-size:14px}
    .notice.error{background:#fef3f2;color:#b42318}.notice[hidden],[hidden]{display:none!important}
    .foot{font-size:12px;margin-top:22px;text-align:center}.divider{height:1px;background:#eaecf0;margin:22px 0}
    @media(prefers-color-scheme:dark){:root{color:#e4e7ec;background:#101828}main{background:#182230;border-color:#344054}.brand{color:#84adff}.mark{background:#1d2939}h1,.device strong{color:#f9fafb}.device{background:#101828;border-color:#344054}.device small,p,.foot{color:#98a2b3}.scope-list li{color:#d0d5dd}input{background:#101828;border-color:#475467;color:#f9fafb}.secondary{background:#182230;border-color:#475467;color:#e4e7ec}.divider{background:#344054}}
  </style>
</head>
<body>
  <main>
    <div class="brand"><span class="mark" aria-hidden="true">▦</span><span>DIGITAL KIOSK</span></div>
    <section id="login-view" hidden>
      <h1>Connexion sécurisée</h1>
      <p>Connectez-vous au serveur pour examiner et autoriser l’accès du compagnon mobile. Vos identifiants restent sur cette page et ne sont pas transmis à l’application.</p>
      <div id="login-error" class="notice error" role="alert" hidden></div>
      <form id="login-form">
        <label>Identifiant<input name="username" autocomplete="username" required maxlength="80"></label>
        <label>Mot de passe<input name="password" type="password" autocomplete="current-password" required maxlength="1024"></label>
        <button class="primary" type="submit">Continuer</button>
      </form>
    </section>
    <section id="consent-view" hidden>
      <h1>Autoriser l’application mobile&nbsp;?</h1>
      <p id="signed-in"></p>
      <div class="device"><strong id="device-name"></strong><small id="device-platform"></small></div>
      <p>Cette application demande les autorisations suivantes&nbsp;:</p>
      <ul id="scope-list" class="scope-list"></ul>
      <p id="expires" class="foot"></p>
      <div id="consent-error" class="notice error" role="alert" hidden></div>
      <button id="approve" class="primary" type="button">Autoriser l’accès</button>
      <button id="reject" class="secondary" type="button">Refuser</button>
    </section>
    <section id="result-view" hidden>
      <h1 id="result-title"></h1><p id="result-message"></p>
      <div class="notice">Vous pouvez fermer cette page et revenir à l’application Digital Kiosk Companion.</div>
    </section>
    <div id="loading-view"><h1>Préparation de l’autorisation…</h1><p>Vérification sécurisée de la demande.</p></div>
    <div class="divider"></div>
    <p class="foot">Autorisation limitée à l’application et aux accès listés ci-dessus. Le jeton est remis directement au compagnon après approbation.</p>
  </main>
  <script nonce="${nonce}">
    const requestId = new URLSearchParams(location.search).get("requestId");
    const views = ["loading-view", "login-view", "consent-view", "result-view"];
    const scopeLabels = {
      "dashboard:read":"Consulter le tableau de bord",
      "screens:read":"Consulter les écrans",
      "screens:write":"Gérer les écrans",
      "rooms:read":"Consulter les salles",
      "rooms:write":"Gérer les salles",
      "meetings:read":"Consulter les événements",
      "meetings:write":"Gérer les événements",
      "alerts:read":"Consulter les alertes",
      "alerts:write":"Gérer les alertes",
      "assets:read":"Consulter les médias",
      "assets:write":"Gérer les médias",
      "playlists:read":"Consulter les playlists",
      "playlists:write":"Gérer les playlists",
      "layouts:read":"Consulter les mises en page",
      "layouts:write":"Gérer les mises en page"
    };
    const show = (view) => { for (const id of views) document.getElementById(id).hidden = id !== view; };
    const message = (id, text) => { const element = document.getElementById(id); element.textContent = text; element.hidden = !text; };
    async function jsonRequest(path, options = {}) {
      const response = await fetch(path, { credentials:"same-origin", ...options,
        headers: { "Content-Type":"application/json", ...(options.headers || {}) } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(body.error?.message || "La demande n’a pas pu être traitée.");
        error.status = response.status;
        throw error;
      }
      return body;
    }
    async function prepareConsent() {
      if (!requestId || !/^[0-9a-f-]{36}$/i.test(requestId)) throw new Error("Le lien d’autorisation est invalide.");
      const session = await jsonRequest("/api/auth/session");
      const user = session.user || {};
      document.getElementById("signed-in").textContent = "Connecté en tant que " + (user.displayName || user.username || "administrateur") + ". Vérifiez les accès avant de continuer.";
      const response = await jsonRequest("/api/mobile/connect/requests");
      const request = (response.records || []).find((item) => item.id === requestId);
      if (!request) throw new Error("Cette demande est introuvable ou vous n’avez pas le droit de l’autoriser.");
      if (request.state !== "pending") throw new Error("Cette demande n’est plus en attente (" + request.state + ").");
      document.getElementById("device-name").textContent = request.name || "Compagnon mobile";
      document.getElementById("device-platform").textContent = (request.platform || "Plateforme inconnue") + " · demande expirant le " + new Date(request.expiresAt).toLocaleString();
      const list = document.getElementById("scope-list");
      list.replaceChildren();
      for (const scope of request.scopes || []) {
        const item = document.createElement("li");
        const check = document.createElement("span");
        check.className = "check";
        check.setAttribute("aria-hidden", "true");
        check.textContent = "✓";
        const label = document.createElement("span");
        label.textContent = scopeLabels[scope] || scope;
        item.append(check);
        item.append(label);
        list.append(item);
      }
      show("consent-view");
    }
    document.getElementById("login-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = event.currentTarget.querySelector("button");
      button.disabled = true;
      message("login-error", "");
      const fields = new FormData(event.currentTarget);
      try {
        await jsonRequest("/api/auth/login", { method:"POST", body:JSON.stringify({
          username:fields.get("username"), password:fields.get("password")
        })});
        await prepareConsent();
      } catch (error) {
        message("login-error", error.message);
      } finally { button.disabled = false; }
    });
    async function decide(approved) {
      const button = document.getElementById(approved ? "approve" : "reject");
      button.disabled = true;
      message("consent-error", "");
      try {
        await jsonRequest("/mobile/connect/authorize", { method:"POST", body:JSON.stringify({requestId, approved}) });
        document.getElementById("result-title").textContent = approved ? "Accès autorisé" : "Demande refusée";
        document.getElementById("result-message").textContent = approved
          ? "Le compagnon peut maintenant terminer la connexion. Le jeton sera échangé directement avec le serveur."
          : "Aucun accès mobile n’a été accordé.";
        show("result-view");
      } catch (error) {
        message("consent-error", error.message);
        button.disabled = false;
      }
    }
    document.getElementById("approve").addEventListener("click", () => decide(true));
    document.getElementById("reject").addEventListener("click", () => decide(false));
    prepareConsent().catch((error) => {
      if (error.status === 401) {
        show("login-view");
      } else {
        show("consent-view");
        message("consent-error", error.message);
        document.getElementById("approve").disabled = true;
        document.getElementById("reject").disabled = true;
      }
    });
  </script>
</body>
</html>`)
  })

  app.post(
    "/mobile/connect/authorize",
    {
      preHandler: requirePermission("security:write"),
      config: { rateLimit: { max: 20, timeWindow: "15 minutes" } },
    },
    async (request) => {
      const origin = request.headers.origin
      const host = request.headers.host
      if (!origin || !host || origin !== `${request.protocol}://${host}`) {
        throw new AppError(
          403,
          "MOBILE_AUTHORIZATION_ORIGIN_DENIED",
          "L’autorisation doit être confirmée depuis la même origine.",
        )
      }
      return approve(request)
    },
  )
}
