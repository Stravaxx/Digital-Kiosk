import { randomUUID } from "node:crypto"
import type { FastifyInstance } from "fastify"
import { z } from "zod"
import { paginationSchema } from "../../../packages/contracts/src/index.js"
import { ResourceRecord } from "../../db/entities.js"
import { audit } from "../../security/audit.js"
import {
  requireActiveInstance,
  requireDevice,
  requirePermission,
} from "../../security/auth.js"
import { hashOpaque, randomToken } from "../../security/crypto.js"
import { AppError } from "../../security/errors.js"

const clientSchema = z.object({
  clientId: z.string().trim().min(16).max(180),
  name: z.string().trim().min(1).max(180),
  os: z.string().trim().min(1).max(80),
})

export async function registerRelayRoutes(app: FastifyInstance) {
  const records = app.db.getRepository(ResourceRecord)

  app.post("/api/player/relay/clients", async (request, reply) => {
    const relay = requireDevice(request)
    const instanceId = requireActiveInstance(request)
    const input = clientSchema.parse(request.body)
    const existing = await records.findOneBy({
      id: input.clientId,
      kind: "relay-client",
      instanceId,
    })
    const existingById = await records.findOneBy({ id: input.clientId })
    if (
      existingById &&
      (existingById.kind !== "relay-client" ||
        existingById.instanceId !== instanceId)
    ) {
      throw new AppError(
        409,
        "RELAY_CLIENT_ID_CONFLICT",
        "Cet identifiant de client relais est déjà utilisé.",
      )
    }
    const rawToken = randomToken(48)
    const now = new Date()
    const record = await records.save({
      id: input.clientId,
      instanceId,
      kind: "relay-client",
      name: input.name,
      data: {
        relayScreenId: relay.screenId,
        os: input.os,
        ip: request.ip,
        firstConnectedAt: existing?.data.firstConnectedAt || now.toISOString(),
        lastConnectedAt: now.toISOString(),
        status: "online",
        tokenHash: hashOpaque(rawToken, app.config.tokenPepper),
      },
      version: existing ? existing.version + 1 : 1,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    })
    return reply.code(existing ? 200 : 201).send({
      client: {
        id: record.id,
        name: record.name,
        os: record.data.os,
        status: record.data.status,
      },
      clientToken: rawToken,
    })
  })

  app.post("/api/player/relay/clients/:id/heartbeat", async (request) => {
    const relay = requireDevice(request)
    const instanceId = requireActiveInstance(request)
    const { id } = request.params as { id: string }
    const body = z
      .object({
        token: z.string().min(32),
        status: z.enum(["online", "degraded"]),
      })
      .parse(request.body)
    const record = await records.findOneBy({
      id,
      kind: "relay-client",
      instanceId,
    })
    if (
      !record ||
      record.data.relayScreenId !== relay.screenId ||
      hashOpaque(body.token, app.config.tokenPepper) !== record.data.tokenHash
    ) {
      throw new AppError(401, "RELAY_CLIENT_INVALID", "Client relais invalide.")
    }
    record.data = {
      ...record.data,
      status: body.status,
      ip: request.ip,
      lastConnectedAt: new Date().toISOString(),
    }
    record.updatedAt = new Date()
    await records.save(record)
    return { accepted: true }
  })

  app.get(
    "/api/player/relay/clients",
    { preHandler: requirePermission("screens:read") },
    async (request) => {
      const instanceId = requireActiveInstance(request)
      const query = paginationSchema.parse(request.query || {})
      const [items, total] = await records.findAndCount({
        where: { kind: "relay-client", instanceId },
        order: { updatedAt: "DESC" },
        take: query.limit,
        skip: query.offset,
      })
      return {
        records: items.map((item) => ({
          id: item.id,
          name: item.name,
          relayScreenId: item.data.relayScreenId,
          os: item.data.os,
          ip: item.data.ip,
          firstConnectedAt: item.data.firstConnectedAt,
          lastConnectedAt: item.data.lastConnectedAt,
          status: item.data.status,
        })),
        meta: { limit: query.limit, offset: query.offset, total },
      }
    },
  )

  app.delete(
    "/api/player/relay/clients/:id",
    { preHandler: requirePermission("screens:write") },
    async (request) => {
      const { id } = request.params as { id: string }
      const instanceId = requireActiveInstance(request)
      const record = await records.findOneBy({
        id,
        kind: "relay-client",
        instanceId,
      })
      if (!record)
        throw new AppError(
          404,
          "RELAY_CLIENT_NOT_FOUND",
          "Client relais introuvable.",
        )
      record.data = { ...record.data, status: "revoked", tokenHash: null }
      record.version += 1
      record.updatedAt = new Date()
      await records.save(record)
      await audit(request, "revoke", "relay-client", id, "success")
      return { revoked: true }
    },
  )
}
