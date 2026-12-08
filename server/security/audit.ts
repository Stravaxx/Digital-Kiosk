import { randomUUID } from "node:crypto"
import type { FastifyRequest } from "fastify"
import type { EntityManager } from "typeorm"
import { Audit } from "../db/entities.js"

const redactedKeys = new Set([
  "password",
  "token",
  "pin",
  "nonce",
  "proof",
  "secret",
  "cookie",
  "authorization",
])

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact)
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        redactedKeys.has(key.toLowerCase()) ? "[REDACTED]" : redact(item),
      ]),
    )
  }
  return value
}

export async function audit(
  request: FastifyRequest,
  action: string,
  resource: string,
  resourceId: string | null,
  outcome: "success" | "failure",
  details: Record<string, unknown> = {},
  manager?: EntityManager,
) {
  const repository = manager
    ? manager.getRepository(Audit)
    : request.server.db.getRepository(Audit)
  await repository.save({
    id: randomUUID(),
    instanceId:
      request.auth?.activeInstanceId ||
      request.apiKeyAuth?.instanceId ||
      request.deviceAuth?.instanceId,
    actor:
      request.auth?.user.username ||
      request.deviceAuth?.deviceId ||
      request.apiKeyAuth?.ownerId ||
      null,
    action,
    resource,
    resourceId,
    outcome,
    requestId: request.id,
    ip: request.ip || null,
    details: redact(details) as Record<string, unknown>,
    createdAt: new Date(),
  })
}
