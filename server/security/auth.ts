import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify"
import { Transform } from "node:stream"
import { LessThan } from "typeorm"
import {
  ApiCredential,
  type ApiCredentialEntity,
  DeviceToken,
  InstanceMembership,
  type InstanceMembershipEntity,
  ResourceRecord,
  Session,
  User,
} from "../db/entities.js"
import { AppError } from "./errors.js"
import { hashOpaque, safeEqual } from "./crypto.js"
import { isTrustedOrigin } from "../config.js"
import { requireMobileProof } from "./mobile-proof.js"
import {
  DEFAULT_INSTANCE_ID,
  instanceResourceId,
} from "../db/instances.js"

export const SESSION_COOKIE = "dk_session"

export const rolePermissions: Record<string, string[]> = {
  admin: ["*"],
  operator: [
    "dashboard:read",
    "screens:read",
    "screens:write",
    "rooms:read",
    "rooms:write",
    "meetings:read",
    "meetings:write",
    "assets:read",
    "assets:write",
    "playlists:read",
    "playlists:write",
    "layouts:read",
    "layouts:write",
    "operations:read",
    "update:read",
    "alerts:read",
    "alerts:write",
    "logs:read",
  ],
  viewer: [
    "dashboard:read",
    "screens:read",
    "rooms:read",
    "meetings:read",
    "assets:read",
    "playlists:read",
    "layouts:read",
    "operations:read",
    "update:read",
    "alerts:read",
    "logs:read",
  ],
}

type PermissionSubject = {
  role: string
  permissions: string[]
}

export function permissionsFor(user: PermissionSubject) {
  const presetPermissions = Object.hasOwn(rolePermissions, user.role)
    ? rolePermissions[user.role]
    : []
  return new Set([...(presetPermissions || []), ...user.permissions])
}

export function hasPermission(user: PermissionSubject, permission: string) {
  const permissions = permissionsFor(user)
  return permissions.has("*") || permissions.has(permission)
}

export async function effectivePermissionsForMembership(
  app: FastifyInstance,
  membership: InstanceMembershipEntity,
) {
  const presetPermissions = Object.hasOwn(rolePermissions, membership.role)
    ? rolePermissions[membership.role]
    : []
  const resources = app.db.getRepository(ResourceRecord)
  const [groups, customRole] = await Promise.all([
    membership.groupIds?.length
      ? resources.findBy({
          kind: "group",
          instanceId: membership.instanceId,
        })
      : Promise.resolve([]),
    Object.hasOwn(rolePermissions, membership.role)
      ? Promise.resolve(null)
      : resources.findOneBy({
          id: instanceResourceId(membership.instanceId, membership.role),
          kind: "custom-role",
          instanceId: membership.instanceId,
        }),
  ])
  const inherited = groups
    .filter((group) => membership.groupIds?.includes(group.id))
    .flatMap((group) =>
      Array.isArray(group.data.permissions)
        ? group.data.permissions.filter(
            (permission): permission is string =>
              typeof permission === "string",
          )
        : [],
    )
  const roleInherited = Array.isArray(customRole?.data.permissions)
    ? customRole.data.permissions.filter(
        (permission): permission is string =>
          typeof permission === "string",
      )
    : []
  return new Set([
    ...presetPermissions,
    ...(membership.permissions || []),
    ...inherited,
    ...roleInherited,
  ])
}

export function requireSession(request: FastifyRequest) {
  if (!request.auth)
    throw new AppError(401, "AUTH_REQUIRED", "Authentification requise.")
  return request.auth
}

export function requireActiveInstance(request: FastifyRequest) {
  const instanceId =
    request.desktopMonitorAuth?.instanceId ||
    request.auth?.activeInstanceId ||
    request.apiKeyAuth?.instanceId ||
    request.deviceAuth?.instanceId
  if (!instanceId) {
    throw new AppError(
      401,
      "INSTANCE_CONTEXT_REQUIRED",
      "Aucune instance active n’est associée à cette session.",
    )
  }
  return instanceId
}

export function requirePermission(permission: string) {
  return async (request: FastifyRequest) => {
    if (request.apiKeyAuth) {
      if (!request.apiKeyAuth.instanceId) {
        throw new AppError(
          403,
          "INSTANCE_CONTEXT_REQUIRED",
          "La clé ne dispose pas d’un contexte d’instance.",
        )
      }
      const scopes = new Set(request.apiKeyAuth.scopes)
      if (scopes.has("*") || scopes.has(permission)) return
      throw new AppError(
        403,
        "FORBIDDEN",
        "La clé ne dispose pas de cette permission.",
      )
    }
    const { user } = requireSession(request)
    if (!hasPermission(user, permission)) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Vous ne disposez pas de cette permission.",
      )
    }
  }
}

export function requireAnyPermission(permissions: string[]) {
  return async (request: FastifyRequest) => {
    if (request.apiKeyAuth) {
      if (!request.apiKeyAuth.instanceId) {
        throw new AppError(
          403,
          "INSTANCE_CONTEXT_REQUIRED",
          "La clé ne dispose pas d’un contexte d’instance.",
        )
      }
      const scopes = new Set(request.apiKeyAuth.scopes)
      if (
        scopes.has("*") ||
        permissions.some((permission) => scopes.has(permission))
      ) {
        return
      }
    } else {
      const { user } = requireSession(request)
      if (permissions.some((permission) => hasPermission(user, permission))) {
        return
      }
    }
    throw new AppError(
      403,
      "FORBIDDEN",
      "Vous ne disposez pas d’une permission suffisante.",
    )
  }
}

export function requireDesktopMonitorOrPermission(permission: string) {
  const requireUserPermission = requirePermission(permission)
  return async (request: FastifyRequest) => {
    if (request.desktopMonitorAuth) return
    return requireUserPermission(request)
  }
}

export function requireDevice(
  request: FastifyRequest,
): NonNullable<FastifyRequest["deviceAuth"]> & { instanceId: string } {
  if (!request.deviceAuth) {
    throw new AppError(
      401,
      "DEVICE_AUTH_REQUIRED",
      "Authentification Player requise.",
    )
  }
  if (!request.deviceAuth.instanceId) {
    throw new AppError(
      401,
      "INSTANCE_CONTEXT_REQUIRED",
      "Aucune instance active n’est associée à ce Player.",
    )
  }
  return {
    ...request.deviceAuth,
    instanceId: request.deviceAuth.instanceId,
  }
}

async function mobileCredentialContext(
  app: FastifyInstance,
  credential: ApiCredentialEntity,
) {
  if (credential.ownerType !== "mobile-manager" || !credential.instanceId) return null
  const connectionRecords = await app.db
    .getRepository(ResourceRecord)
    .find({ where: { kind: "mobile-connect" } })
  const connection = connectionRecords.find(
    (record) => record.data.credentialId === credential.id,
  )
  if (
    !connection ||
    typeof connection.data.approvedBy !== "string"
  ) return null
  const membership = await app.db
    .getRepository(InstanceMembership)
    .findOneBy({
      instanceId: credential.instanceId,
      username: connection.data.approvedBy,
      disabled: false,
    })
  if (!membership) return null
  const effective = await effectivePermissionsForMembership(app, membership)
  const approvedScopes = Array.isArray(connection.data.requestedScopes)
    ? connection.data.requestedScopes.filter(
        (scope): scope is string => typeof scope === "string",
      )
    : credential.scopes
  const scopes = approvedScopes.filter(
    (scope) => effective.has("*") || effective.has(scope),
  )
  return {
    credentialId: credential.id,
    ownerType: credential.ownerType,
    ownerId: credential.ownerId,
    scopes,
    instanceId: credential.instanceId,
    mobileSigningPublicKey:
      connection.data.authMode === "signature" &&
      typeof connection.data.publicKey === "string"
        ? connection.data.publicKey
        : undefined,
  }
}

function isMutation(method: string) {
  return !["GET", "HEAD", "OPTIONS"].includes(method)
}

function csrfExempt(path: string) {
  return [
    "/api/auth/bootstrap",
    "/api/auth/login",
    "/api/auth/password-reset/complete",
    "/api/player/pair/init",
    "/api/player/pair/status",
    "/api/player/pair/claim",
    "/api/player/renew-challenge",
    "/api/player/rotate-token",
    "/api/player/ws-ticket",
    "/api/player/heartbeat",
    "/api/player/command-ack",
  ].some((prefix) => path.startsWith(prefix))
}

export async function installAuthentication(app: FastifyInstance) {
  app.decorateRequest("auth", null)
  app.decorateRequest("deviceAuth", null)
  app.decorateRequest("apiKeyAuth", null)
  app.decorateRequest("desktopMonitorAuth", null)

  app.addHook("preParsing", async (request, _reply, payload) => {
    if (!request.headers["x-dk-mobile-signature"]) return payload

    const chunks: Buffer[] = []
    const capture = new Transform({
      transform(chunk, _encoding, callback) {
        const bytes = Buffer.from(chunk)
        chunks.push(bytes)
        callback(null, bytes)
      },
      flush(callback) {
        request.mobileRawBody = Buffer.concat(chunks)
        callback()
      },
    })
    return payload.pipe(capture)
  })

  app.addHook("onRequest", async (request) => {
    if (
      !request.url.startsWith("/api") &&
      !request.url.startsWith("/ws") &&
      request.url.split("?")[0] !== "/mobile/connect/authorize"
    )
      return

    const rawSession = request.cookies[SESSION_COOKIE]
    if (rawSession) {
      const idHash = hashOpaque(rawSession, app.config.sessionSecret)
      const sessions = app.db.getRepository(Session)
      const session = await sessions.findOneBy({ idHash })
      if (session && session.expiresAt.getTime() > Date.now()) {
        const user = await app.db
          .getRepository(User)
          .findOneBy({ username: session.username })
        if (user && !user.disabled) {
          const activeInstanceId = session.activeInstanceId
          const membership = activeInstanceId
            ? await app.db.getRepository(InstanceMembership).findOneBy({
                instanceId: activeInstanceId,
                username: user.username,
                disabled: false,
              })
            : null
          if (!membership || !activeInstanceId) return
          user.role = membership.role
          user.permissions = membership.permissions || []
          user.groupIds = membership.groupIds || []
          const resources = app.db.getRepository(ResourceRecord)
          const [groups, customRole] = await Promise.all([
            user.groupIds?.length
              ? resources.findBy({
                  kind: "group",
                  instanceId: activeInstanceId,
                })
              : Promise.resolve([]),
            Object.hasOwn(rolePermissions, user.role)
              ? Promise.resolve(null)
              : resources.findOneBy({
                  id: instanceResourceId(activeInstanceId, user.role),
                  kind: "custom-role",
                  instanceId: activeInstanceId,
                }),
          ])
          const inherited = groups
            .filter((group) => user.groupIds?.includes(group.id))
            .flatMap((group) =>
              Array.isArray(group.data.permissions)
                ? group.data.permissions.filter(
                    (permission): permission is string =>
                      typeof permission === "string",
                  )
                : [],
            )
          const roleInherited = Array.isArray(customRole?.data.permissions)
            ? customRole.data.permissions.filter(
                (permission): permission is string =>
                  typeof permission === "string",
              )
            : []
          user.permissions = [
            ...new Set([...user.permissions, ...inherited, ...roleInherited]),
          ]
          request.auth = {
            user,
            activeInstanceId,
            sessionIdHash: idHash,
            csrfHash: session.csrfHash,
          }
          const now = new Date()
          if (now.getTime() - session.lastSeenAt.getTime() > 60_000) {
            session.lastSeenAt = now
            await sessions.save(session)
          }
        }
      }
    }

    const rawMobileSession = request.cookies.dk_mobile_session
    if (rawMobileSession) {
      const idHash = hashOpaque(rawMobileSession, app.config.sessionSecret)
      const sessions = app.db.getRepository(Session)
      const mobileSession = await sessions.findOneBy({ idHash })
      if (
        mobileSession &&
        mobileSession.username.startsWith("mobile-manager:") &&
        mobileSession.expiresAt.getTime() > Date.now()
      ) {
        const credential = await app.db.getRepository(ApiCredential).findOneBy({
          id: mobileSession.username.slice("mobile-manager:".length),
        })
        if (
          credential &&
          !credential.revokedAt &&
          (!credential.expiresAt || credential.expiresAt.getTime() > Date.now())
        ) {
          if (credential.ownerType === "mobile-manager") {
            const context = await mobileCredentialContext(app, credential)
            if (context) request.apiKeyAuth = context
          } else {
            request.apiKeyAuth = {
              credentialId: credential.id,
              ownerType: credential.ownerType,
              ownerId: credential.ownerId,
              scopes: credential.scopes,
              instanceId: credential.instanceId ?? null,
            }
          }
          credential.lastUsedAt = new Date()
          await app.db.getRepository(ApiCredential).save(credential)
          if (Date.now() - mobileSession.lastSeenAt.getTime() > 60_000) {
            mobileSession.lastSeenAt = new Date()
            await sessions.save(mobileSession)
          }
        }
      }
    }

    const authorization = request.headers.authorization
    if (authorization?.startsWith("DesktopMonitor ")) {
      const token = authorization.slice("DesktopMonitor ".length)
      if (
        app.config.desktopMonitorToken &&
        safeEqual(token, app.config.desktopMonitorToken)
      ) {
        request.desktopMonitorAuth = { instanceId: DEFAULT_INSTANCE_ID }
      }
    } else if (authorization?.startsWith("Device ")) {
      const rawToken = authorization.slice("Device ".length)
      const tokenHash = hashOpaque(rawToken, app.config.tokenPepper)
      const token = await app.db
        .getRepository(DeviceToken)
        .findOneBy({ tokenHash })
      if (token && !token.revokedAt) {
        request.deviceAuth = {
          deviceId: token.deviceId,
          screenId: token.screenId,
          tokenId: token.id,
          instanceId: token.instanceId ?? null,
        }
      }
    } else if (authorization?.startsWith("Bearer ")) {
      const rawToken = authorization.slice("Bearer ".length)
      const tokenHash = hashOpaque(rawToken, app.config.tokenPepper)
      const credential = await app.db
        .getRepository(ApiCredential)
        .findOneBy({ tokenHash })
      if (
        credential &&
        !credential.revokedAt &&
        (!credential.expiresAt || credential.expiresAt.getTime() > Date.now())
      ) {
        if (credential.ownerType === "mobile-manager") {
          const context = await mobileCredentialContext(app, credential)
          if (context) request.apiKeyAuth = context
        } else {
          request.apiKeyAuth = {
            credentialId: credential.id,
            ownerType: credential.ownerType,
            ownerId: credential.ownerId,
            scopes: credential.scopes,
            instanceId: credential.instanceId ?? null,
          }
        }
        credential.lastUsedAt = new Date()
        await app.db.getRepository(ApiCredential).save(credential)
      }
    }
  })

  app.addHook("preHandler", async (request) => {
    const signature = request.headers["x-dk-mobile-signature"]
    if (signature !== undefined) {
      const signatureId = request.headers["x-dk-mobile-id"]
      const timestamp = request.headers["x-dk-mobile-timestamp"]
      const nonce = request.headers["x-dk-mobile-nonce"]
      if (
        typeof signature !== "string" ||
        typeof signatureId !== "string" ||
        typeof timestamp !== "string" ||
        typeof nonce !== "string" ||
        request.headers.authorization
      ) {
        throw new AppError(401, "MOBILE_PROOF_INVALID", "Preuve mobile invalide.")
      }

      const path = request.url.split("?")[0]
      const rawBody =
        request.mobileRawBody ??
        (request.body == null
          ? Buffer.alloc(0)
          : undefined)
      let publicKey: string | undefined
      let credential: ApiCredentialEntity | null = null
      let expectedProofId = signatureId

      if (path === "/api/mobile/connect/init") {
        const body = request.body as { deviceId?: unknown; publicKey?: unknown }
        expectedProofId =
          typeof body?.deviceId === "string" ? `init:${body.deviceId}` : ""
        publicKey =
          typeof body?.publicKey === "string" ? body.publicKey : undefined
      } else if (
        path === "/api/mobile/connect/status" ||
        path === "/api/mobile/connect/exchange"
      ) {
        const requestId =
          request.method === "GET"
            ? (request.query as { requestId?: unknown }).requestId
            : (request.body as { requestId?: unknown })?.requestId
        expectedProofId = typeof requestId === "string" ? requestId : ""
        const record = expectedProofId
          ? await app.db.getRepository(ResourceRecord).findOneBy({
              id: expectedProofId,
              kind: "mobile-connect",
            })
          : null
        if (record?.data.authMode === "signature") {
          publicKey =
            typeof record.data.publicKey === "string"
              ? record.data.publicKey
              : undefined
          request.mobileProofId = record.id
        }
      } else {
        credential = await app.db
          .getRepository(ApiCredential)
          .findOneBy({ id: signatureId, ownerType: "mobile-manager" })
        if (
          credential &&
          !credential.revokedAt &&
          (!credential.expiresAt || credential.expiresAt.getTime() > Date.now())
        ) {
          const context = await mobileCredentialContext(app, credential)
          publicKey = context?.mobileSigningPublicKey
          if (context) {
            request.apiKeyAuth = { ...context, authMethod: "signature" }
          }
        }
      }

      if (
        signatureId !== expectedProofId ||
        !publicKey ||
        !rawBody
      ) {
        throw new AppError(401, "MOBILE_PROOF_INVALID", "Preuve mobile invalide.")
      }

      requireMobileProof({
        publicKey,
        subject: signatureId,
        method: request.method,
        url: request.url,
        timestamp,
        nonce,
        signature,
        body: rawBody,
      })

      if (credential) {
        credential.lastUsedAt = new Date()
        await app.db.getRepository(ApiCredential).save(credential)
      }
    }

    if (!request.url.startsWith("/api") || !isMutation(request.method)) return

    const origin = request.headers.origin
    if (origin && !isTrustedOrigin(origin, app.config)) {
      throw new AppError(
        403,
        "ORIGIN_DENIED",
        "Origine de requête non autorisée.",
      )
    }

    if (request.auth && !csrfExempt(request.url)) {
      const token = request.headers["x-csrf-token"]
      if (typeof token !== "string") {
        throw new AppError(403, "CSRF_REQUIRED", "Jeton CSRF requis.")
      }
      const hash = hashOpaque(token, app.config.csrfSecret)
      if (!safeEqual(hash, request.auth.csrfHash)) {
        throw new AppError(403, "CSRF_INVALID", "Jeton CSRF invalide.")
      }
    }
  })

  app.addHook("onReady", async () => {
    await app.db
      .getRepository(Session)
      .delete({ expiresAt: LessThan(new Date()) })
  })
}

export function setSessionCookie(
  reply: FastifyReply,
  value: string,
  secure: boolean,
  expires: Date,
) {
  reply.setCookie(SESSION_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    expires,
  })
}

export function clearSessionCookie(reply: FastifyReply, secure: boolean) {
  reply.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
  })
}
