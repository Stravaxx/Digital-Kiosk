import {
  constants,
  createPublicKey,
  randomUUID,
  verify as verifySignature,
} from "node:crypto"
import type { FastifyInstance, FastifyRequest } from "fastify"
import { z } from "zod"
import { In, IsNull, LessThan } from "typeorm"
import {
  commandSchema,
  announcementDataSchema,
  heartbeatSchema,
  idSchema,
  newsDataSchema,
  paginationSchema,
  pairingApproveSchema,
  pairingClaimSchema,
  pairingInitSchema,
  screenSchema,
} from "../../../packages/contracts/src/index.js"
import {
  DEFAULT_OFFLINE_RETENTION_DAYS,
  MAX_OFFLINE_RETENTION_DAYS,
  isPlayerVersionSupported,
  MINIMUM_PLAYER_VERSION,
  PLAYER_PROTOCOL_VERSION,
  SUPPORTED_LAYOUT_SCHEMA_VERSIONS,
} from "../../../packages/contracts/src/player-protocol.js"
import {
  Command,
  Asset,
  DeviceToken,
  Instance,
  InstanceMembership,
  LogEntry,
  PairingTicket,
  ResourceRecord,
  type ResourceEntity,
} from "../../db/entities.js"
import { instanceResourceId } from "../../db/instances.js"
import { audit } from "../../security/audit.js"
import {
  requireActiveInstance,
  requireDevice,
  requirePermission,
  requireSession,
} from "../../security/auth.js"
import {
  hashOpaque,
  randomPin,
  randomToken,
  safeEqual,
  sha256,
} from "../../security/crypto.js"
import { AppError } from "../../security/errors.js"
import {
  effectiveHeartbeatIntervalSeconds,
  withEffectiveScreenStatus,
} from "./presence.js"
import { expandMeetingOccurrences } from "../scheduling/recurrence.js"
import { renderRichContent } from "../content/rich-content.js"
import {
  getPlayerWeather,
  playerWeatherLocations,
} from "./weather.js"

const ticketTtlMs = 5 * 60_000
const maxPinAttempts = 5
const scopedIdempotencyKey = (instanceId: string, key: string) =>
  `${instanceId}:${sha256(key)}`
const defaultBroadcastSettings = {
  defaultItemDurationSeconds: 30,
  heartbeatIntervalSeconds: 30,
  transitionEffect: "fade" as const,
  transitionDurationMs: 500,
}

async function publicLogoBanner(app: FastifyInstance, instanceId: string) {
  const setting = await app.db.getRepository(ResourceRecord).findOneBy({
    id: instanceResourceId(instanceId || "default", "instance.general"),
    kind: "setting",
    instanceId,
  })
  const banner = setting?.data.logoBanner
  const data =
    typeof banner === "object" && banner !== null && !Array.isArray(banner)
      ? banner as Record<string, unknown>
      : {}
  const configured = Array.isArray(data.logos)
    ? data.logos
        .filter(
          (logo): logo is Record<string, unknown> =>
            typeof logo === "object" &&
            logo !== null &&
            !Array.isArray(logo) &&
            typeof logo.assetId === "string" &&
            typeof logo.position === "number",
        )
        .sort((left, right) => Number(left.position) - Number(right.position))
    : []
  const ids = [...new Set(configured.map((logo) => String(logo.assetId)))]
  const assets = ids.length ? await app.db.getRepository(Asset).find({
        where: { id: In(ids), instanceId, status: "ready" },
        select: { id: true, mime: true },
      }) : []
  const imageIds = new Set(
    assets
      .filter((asset) => asset.mime.startsWith("image/"))
      .map((asset) => asset.id),
  )
  const logos = configured
    .filter((logo) => imageIds.has(String(logo.assetId)))
    .map((logo, position) => ({
      assetId: String(logo.assetId),
      position,
    }))
  return {
    enabled: data.enabled === true && logos.length > 0,
    caption:
      typeof data.caption === "string" ? data.caption.slice(0, 2000) : "",
    logos,
  }
}

async function loadPlayerWeather(
  request: FastifyRequest,
  layoutData: unknown,
  configuredLocation: unknown,
) {
  const locations = playerWeatherLocations(layoutData, configuredLocation)
  return (
    await Promise.all(
      locations.map(async (location) => {
        try {
          return await getPlayerWeather(location)
        } catch (error) {
          request.log.warn(
            { err: error, ...location },
            "Weather provider unavailable for Player",
          )
          return null
        }
      }),
    )
  ).filter((report) => report !== null)
}

export function currentAnnouncements(
  records: ResourceEntity[],
  screenId: string,
  now: Date = new Date(),
  groupIds: string[] = [],
) {
  const priorityOrder = { urgent: 0, high: 1, normal: 2 } as const
  return records
    .flatMap((record) => {
      const parsed = announcementDataSchema.safeParse(record.data)
      if (!parsed.success) return []
      const announcement = parsed.data
      const startsAt = Date.parse(announcement.startsAt)
      const endsAt = Date.parse(announcement.endsAt)
      if (
        !announcement.enabled ||
        (!announcement.screenIds.includes(screenId) &&
          !announcement.groupIds.some((groupId) => groupIds.includes(groupId))) ||
        !Number.isFinite(startsAt) ||
        !Number.isFinite(endsAt) ||
        startsAt > now.getTime() ||
        endsAt <= now.getTime()
      ) {
        return []
      }
      return [
        {
          id: record.id,
          title: announcement.title,
          message: announcement.message,
          priority: announcement.priority,
          startsAt: announcement.startsAt,
          endsAt: announcement.endsAt,
        },
      ]
    })
    .sort(
      (left, right) =>
        priorityOrder[left.priority] - priorityOrder[right.priority] ||
        Date.parse(left.startsAt) - Date.parse(right.startsAt) ||
        left.id.localeCompare(right.id),
    )
}

export function currentNews(records: ResourceEntity[], now: Date = new Date()) {
  return records
    .flatMap((record) => {
      const parsed = newsDataSchema.safeParse(record.data)
      if (!parsed.success) return []
      const { startsAt, endsAt } = parsed.data
      if (
        startsAt &&
        endsAt &&
        (Date.parse(startsAt) > now.getTime() ||
          Date.parse(endsAt) <= now.getTime())
      ) {
        return []
      }
      return [{
        id: record.id,
        title: parsed.data.title,
        message: parsed.data.message,
        contentHtml: renderRichContent(parsed.data.message),
        appearance: parsed.data.appearance,
        ...(startsAt && endsAt ? { startsAt, endsAt } : {}),
        createdAt: record.createdAt.toISOString(),
      }]
    })
    .sort(
      (left, right) =>
        Date.parse(left.createdAt) - Date.parse(right.createdAt) ||
        left.id.localeCompare(right.id),
    )
    .map(({ createdAt: _createdAt, ...item }) => item)
}

export function visiblePlayerPlaylists(
  records: ResourceEntity[],
  screenId: string,
  groupIds: string[],
  playlistIds: Set<string>,
) {
  return records.flatMap((record) => {
    if (!playlistIds.has(record.id)) return []
    const data = record.publishedData ?? record.data
    if (!record.publishedData && data.state === "draft") return []
    const screenTargets = Array.isArray(data.screenIds)
      ? data.screenIds.filter((id): id is string => typeof id === "string")
      : []
    const groupTargets = Array.isArray(data.groupIds)
      ? data.groupIds.filter((id): id is string => typeof id === "string")
      : []
    if (
      (screenTargets.length > 0 || groupTargets.length > 0) &&
      !screenTargets.includes(screenId) &&
      !groupTargets.some((id) => groupIds.includes(id))
    ) {
      return []
    }
    return [{
      ...record,
      name: record.publishedName || record.name,
      data,
    }]
  })
}

function publicContentReplacement(record: ResourceEntity | null) {
  const data = record?.data
  return (data?.sourceType === "media" || data?.sourceType === "playlist") &&
    typeof data.sourceId === "string" &&
    typeof data.message === "string" &&
    typeof data.publishedAt === "string"
    ? {
        sourceType: data.sourceType,
        sourceId: data.sourceId,
        message: data.message,
        publishedAt: data.publishedAt,
      }
    : null
}

function playerBroadcastSettings(record: ResourceEntity | null) {
  const data = record?.data || {}
  return {
    defaultItemDurationSeconds:
      typeof data.defaultItemDurationSeconds === "number" &&
      Number.isInteger(data.defaultItemDurationSeconds) &&
      data.defaultItemDurationSeconds >= 1 &&
      data.defaultItemDurationSeconds <= 86_400
        ? data.defaultItemDurationSeconds
        : defaultBroadcastSettings.defaultItemDurationSeconds,
    heartbeatIntervalSeconds:
      typeof data.heartbeatIntervalSeconds === "number" &&
      Number.isInteger(data.heartbeatIntervalSeconds) &&
      data.heartbeatIntervalSeconds >= 5 &&
      data.heartbeatIntervalSeconds <= 600
        ? data.heartbeatIntervalSeconds
        : defaultBroadcastSettings.heartbeatIntervalSeconds,
    transitionEffect:
      data.transitionEffect === "none" ||
      data.transitionEffect === "slide" ||
      data.transitionEffect === "wipe" ||
      data.transitionEffect === "zoom"
        ? data.transitionEffect
        : defaultBroadcastSettings.transitionEffect,
    transitionDurationMs:
      typeof data.transitionDurationMs === "number" &&
      Number.isInteger(data.transitionDurationMs) &&
      data.transitionDurationMs >= 0 &&
      data.transitionDurationMs <= 10_000
        ? data.transitionDurationMs
        : defaultBroadcastSettings.transitionDurationMs,
  }
}

function assignedPlayerLayout(
  layout: ResourceEntity | null,
): ResourceEntity | null {
  return layout
}

function playerLayoutRevision(layout: ResourceEntity | null) {
  if (!layout) return null
  return [layout.id, layout.version, layout.updatedAt.toISOString()].join(":")
}

function playerCalendarRevision(
  records: Array<
    Pick<ResourceEntity, "id" | "kind" | "version" | "updatedAt">
  >,
) {
  const revisionData = [...records]
    .sort(
      (left, right) =>
        left.kind.localeCompare(right.kind) ||
        left.id.localeCompare(right.id),
    )
    .map(({ id, kind, version, updatedAt }) => [
      kind,
      id,
      version,
      updatedAt.toISOString(),
    ])
  return sha256(JSON.stringify(revisionData))
}

function verifyPlayerProof(message: string, publicKey: string, proof: string) {
  const signature = Buffer.from(proof, "base64")
  const key = createPublicKey(publicKey)
  return (
    verifySignature(
      "sha256",
      Buffer.from(message),
      {
        key,
        padding: constants.RSA_PKCS1_PSS_PADDING,
        saltLength: 32,
      },
      signature,
    ) || verifySignature("sha256", Buffer.from(message), key, signature)
  )
}

const screenQuerySchema = paginationSchema.extend({
  status: z.enum(["online", "degraded", "offline", "pending"]).optional(),
  roomId: idSchema.optional(),
})
const screenUpdateSchema = screenSchema.extend({
  roomId: idSchema.nullable().optional(),
  layoutId: idSchema.nullable().optional(),
})

function publicTicket(ticket: {
  id: string
  deviceName: string
  platform: string
  state: string
  screenId: string | null
  expiresAt: Date
  createdAt: Date
}) {
  return {
    id: ticket.id,
    deviceName: ticket.deviceName,
    platform: ticket.platform,
    state:
      ticket.state === "rejected" || ticket.state === "revoked"
        ? ticket.state
        : ticket.expiresAt.getTime() <= Date.now()
          ? "expired"
          : ticket.state,
    screenId: ticket.screenId,
    reconnect: Boolean(ticket.screenId),
    expiresAt: ticket.expiresAt,
    createdAt: ticket.createdAt,
  }
}

export async function registerPlayerRoutes(app: FastifyInstance) {
  const records = app.db.getRepository(ResourceRecord)
  const tickets = app.db.getRepository(PairingTicket)
  const tokens = app.db.getRepository(DeviceToken)
  const commands = app.db.getRepository(Command)
  const logs = app.db.getRepository(LogEntry)
  const screensRead = requirePermission("screens:read")
  const screensWrite = requirePermission("screens:write")

  async function validateAssignments(
    roomId?: string | null,
    layoutId?: string | null,
    instanceId?: string,
  ) {
    if (
      roomId &&
      !(await records.exist({
        where: { id: roomId, kind: "room", instanceId },
      }))
    ) {
      throw new AppError(404, "ROOM_NOT_FOUND", "Salle introuvable.")
    }
    if (
      layoutId &&
      !(await records.exist({
        where: { id: layoutId, kind: "layout", instanceId },
      }))
    ) {
      throw new AppError(404, "LAYOUT_NOT_FOUND", "Layout introuvable.")
    }
  }

  app.get("/api/screens", { preHandler: screensRead }, async (request) => {
    const query = screenQuerySchema.parse(request.query || {})
    const instanceId = requireActiveInstance(request)
    const [screenRecords, broadcast] = await Promise.all([
      records.findBy({
        kind: "screen",
        instanceId,
      }),
      records.findOneBy({
        id: instanceResourceId(instanceId, "instance.broadcast"),
        kind: "setting",
        instanceId,
      }),
    ])
    const heartbeatIntervalSeconds = effectiveHeartbeatIntervalSeconds(
      broadcast?.data,
    )
    let items = screenRecords.map((record) =>
      withEffectiveScreenStatus(record, heartbeatIntervalSeconds),
    )
    if (query.search) {
      const search = query.search.toLowerCase()
      items = items.filter((item) => item.name.toLowerCase().includes(search))
    }
    if (query.status) {
      items = items.filter((item) => item.data.status === query.status)
    }
    if (query.roomId) {
      items = items.filter((item) => item.data.roomId === query.roomId)
    }
    items.sort((a, b) => a.name.localeCompare(b.name))
    return {
      records: items.slice(query.offset, query.offset + query.limit),
      meta: { limit: query.limit, offset: query.offset, total: items.length },
    }
  })

  app.get("/api/screens/:id", { preHandler: screensRead }, async (request) => {
    const { id } = request.params as { id: string }
    const instanceId = requireActiveInstance(request)
    const [storedRecord, broadcast] = await Promise.all([
      records.findOneBy({ id, kind: "screen", instanceId }),
      records.findOneBy({
        id: instanceResourceId(instanceId, "instance.broadcast"),
        kind: "setting",
        instanceId,
      }),
    ])
    const record = storedRecord
      ? withEffectiveScreenStatus(
          storedRecord,
          effectiveHeartbeatIntervalSeconds(broadcast?.data),
        )
      : null
    if (!record)
      throw new AppError(404, "SCREEN_NOT_FOUND", "Écran introuvable.")
    const pendingCommands = await commands.findBy({
      screenId: id,
      state: "pending",
      instanceId,
    })
    return { record, pendingCommands: pendingCommands.length }
  })

  app.post(
    "/api/screens",
    { preHandler: screensWrite },
    async (request, reply) => {
      const input = screenSchema.parse(request.body)
      const instanceId = requireActiveInstance(request)
      await validateAssignments(input.roomId, input.layoutId, instanceId)
      const existingById = input.id
        ? await records.findOneBy({ id: input.id })
        : null
      if (
        existingById &&
        (existingById.kind !== "screen" ||
          existingById.instanceId !== instanceId)
      ) {
        throw new AppError(
          409,
          "SCREEN_ID_CONFLICT",
          "Cet identifiant d’écran est déjà utilisé.",
        )
      }
      const existing = input.id
        ? await records.findOneBy({
            id: input.id,
            kind: "screen",
            instanceId,
          })
        : null
      const now = new Date()
      const record = {
        id: existing?.id || input.id || randomUUID(),
        instanceId,
        kind: "screen",
        name: input.name,
        data: {
          roomId: input.roomId,
          format: input.format,
          resolution: input.resolution,
          layoutId: input.layoutId,
          displaySettings: input.displaySettings ??
            existing?.data.displaySettings ?? {
              lowVision: false,
              theme: "dark",
            },
          status: existing?.data.status || "pending",
          lastHeartbeatAt: existing?.data.lastHeartbeatAt || null,
        },
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      }
      await records.save(record)
      app.realtime.publish(instanceId, "screen", record.id)
      await audit(
        request,
        existing ? "update" : "create",
        "screen",
        record.id,
        "success",
      )
      return reply.code(existing ? 200 : 201).send({ record })
    },
  )

  app.put("/api/screens/:id", { preHandler: screensWrite }, async (request) => {
    const { id } = request.params as { id: string }
    const instanceId = requireActiveInstance(request)
    const input = screenUpdateSchema.parse(request.body)
    const existing = await records.findOneBy({ id, kind: "screen", instanceId })
    if (!existing)
      throw new AppError(404, "SCREEN_NOT_FOUND", "Écran introuvable.")
    await validateAssignments(input.roomId, input.layoutId, instanceId)
    const data = { ...existing.data }
    if (input.roomId !== undefined) data.roomId = input.roomId
    if (input.format !== undefined) data.format = input.format
    if (input.resolution !== undefined) data.resolution = input.resolution
    if (input.layoutId !== undefined) data.layoutId = input.layoutId
    if (input.displaySettings !== undefined) {
      data.displaySettings = input.displaySettings
    }
    const updated = await records.save({
      ...existing,
      name: input.name,
      data,
      version: existing.version + 1,
      updatedAt: new Date(),
    })
    app.realtime.publish(instanceId, "screen", id)
    await audit(request, "update", "screen", id, "success")
    return { record: updated }
  })

  app.post(
    "/api/screens/:id/transfer",
    { preHandler: screensWrite },
    async (request) => {
      const { id } = request.params as { id: string }
      const input = z
        .object({
          targetInstanceId: z.string().trim().min(1).max(36),
        })
        .parse(request.body)
      const sourceInstanceId = requireActiveInstance(request)
      const { user } = requireSession(request)
      if (input.targetInstanceId === sourceInstanceId) {
        throw new AppError(
          409,
          "SCREEN_TRANSFER_SAME_INSTANCE",
          "L’écran appartient déjà à cette instance.",
        )
      }

      const transferred = await app.db.transaction(async (manager) => {
        const memberships = manager.getRepository(InstanceMembership)
        const sourceMembership = await memberships.findOneBy({
          instanceId: sourceInstanceId,
          username: user.username,
          disabled: false,
        })
        const targetMembership = await memberships.findOneBy({
          instanceId: input.targetInstanceId,
          username: user.username,
          disabled: false,
        })
        if (
          sourceMembership?.role !== "admin" ||
          targetMembership?.role !== "admin"
        ) {
          throw new AppError(
            403,
            "SCREEN_TRANSFER_ADMIN_REQUIRED",
            "Un administrateur des deux instances doit transférer l’écran.",
          )
        }
        if (!(await manager.getRepository(Instance).exist({
            where: { id: input.targetInstanceId },
          }))) {
          throw new AppError(
            404,
            "INSTANCE_NOT_FOUND",
            "L’instance de destination est introuvable.",
          )
        }

        const repository = manager.getRepository(ResourceRecord)
        const screen = await repository.findOneBy({
          id,
          kind: "screen",
          instanceId: sourceInstanceId,
        })
        if (!screen) {
          throw new AppError(404, "SCREEN_NOT_FOUND", "Écran introuvable.")
        }

        const now = new Date()
        screen.instanceId = input.targetInstanceId
        screen.data = {
          ...screen.data,
          roomId: null,
          layoutId: null,
          currentLayoutId: null,
          status: "pending",
          lastHeartbeatAt: null,
        }
        screen.version += 1
        screen.updatedAt = now
        await repository.save(screen)

        await manager.getRepository(DeviceToken).update(
          {
            screenId: id,
            instanceId: sourceInstanceId,
            revokedAt: IsNull(),
          },
          { revokedAt: now },
        )
        const pendingCommands = await manager.getRepository(Command).findBy({
          screenId: id,
          instanceId: sourceInstanceId,
          state: "pending",
        })
        for (const command of pendingCommands) {
          command.state = "failed"
          command.result = { error: "SCREEN_TRANSFERRED" }
          command.acknowledgedAt = now
        }
        if (pendingCommands.length) {
          await manager.getRepository(Command).save(pendingCommands)
        }

        return screen
      })
      await audit(request, "transfer", "screen", id, "success", {
        targetInstanceId: input.targetInstanceId,
      })
      return { record: transferred }
    },
  )

  app.delete(
    "/api/screens/:id",
    { preHandler: screensWrite },
    async (request) => {
      const { id } = request.params as { id: string }
      const instanceId = requireActiveInstance(request)
      const screen = await records.findOneBy({ id, kind: "screen", instanceId })
      if (!screen)
        throw new AppError(404, "SCREEN_NOT_FOUND", "Écran introuvable.")
      await app.db.transaction(async (manager) => {
        await manager
          .getRepository(DeviceToken)
          .update({ screenId: id, instanceId }, { revokedAt: new Date() })
        await manager.getRepository(ResourceRecord).remove(screen)
      })
      await audit(request, "delete", "screen", id, "success")
      return { removed: true }
    },
  )

  app.post(
    "/api/screens/:screenId/command",
    { preHandler: screensWrite },
    async (request, reply) => {
      const { screenId } = request.params as { screenId: string }
      const instanceId = requireActiveInstance(request)
      const input = commandSchema.parse(request.body)
      if (
        !(await records.exist({
          where: { id: screenId, kind: "screen", instanceId },
        }))
      ) {
        throw new AppError(404, "SCREEN_NOT_FOUND", "Écran introuvable.")
      }
      const idempotencyKey = scopedIdempotencyKey(
        instanceId,
        input.idempotencyKey,
      )
      const existing = await commands.findOneBy({
        idempotencyKey,
        instanceId,
      })
      if (existing) return { command: existing, replayed: true }
      const command = await commands.save({
        id: randomUUID(),
        instanceId,
        screenId,
        command: input.command,
        payload: input.payload,
        idempotencyKey,
        state: "pending",
        result: {},
        createdBy: requireSession(request).user.username,
        createdAt: new Date(),
        acknowledgedAt: null,
      })
      await audit(request, "command", "screen", screenId, "success", {
        command: input.command,
      })
      return reply.code(202).send({ command, replayed: false })
    },
  )

  app.post(
    "/api/screens/commands/bulk",
    { preHandler: screensWrite },
    async (request, reply) => {
      const body = request.body as {
        screenIds?: string[]
        command?: string
        payload?: Record<string, unknown>
        idempotencyKey?: string
      }
      if (
        !Array.isArray(body.screenIds) ||
        body.screenIds.length < 1 ||
        body.screenIds.length > 200
      ) {
        throw new AppError(
          400,
          "TARGETS_INVALID",
          "Entre 1 et 200 écrans sont requis.",
        )
      }
      const base = commandSchema.parse({
        command: body.command,
        payload: body.payload || {},
        idempotencyKey: body.idempotencyKey,
      })
      const actor = requireSession(request).user.username
      const instanceId = requireActiveInstance(request)
      const created = []
      for (const screenId of [...new Set(body.screenIds)]) {
        if (
          !(await records.exist({
            where: { id: screenId, kind: "screen", instanceId },
          }))
        )
          continue
        const key = `${scopedIdempotencyKey(instanceId, base.idempotencyKey)}:${screenId}`
        const existing = await commands.findOneBy({
          idempotencyKey: key,
          instanceId,
        })
        if (existing) {
          created.push(existing)
          continue
        }
        created.push(
          await commands.save({
            id: randomUUID(),
            instanceId,
            screenId,
            command: base.command,
            payload: base.payload,
            idempotencyKey: key,
            state: "pending",
            result: {},
            createdBy: actor,
            createdAt: new Date(),
            acknowledgedAt: null,
          }),
        )
      }
      await audit(request, "bulk-command", "screen", null, "success", {
        command: base.command,
        targets: created.length,
      })
      return reply.code(202).send({ records: created })
    },
  )

  app.post(
    "/api/screens/rotate-token/bulk",
    { preHandler: screensWrite },
    async (request, reply) => {
      const body = request.body as {
        screenIds?: string[]
        idempotencyKey?: string
      }
      if (
        !Array.isArray(body.screenIds) ||
        typeof body.idempotencyKey !== "string"
      ) {
        throw new AppError(
          400,
          "ROTATION_INVALID",
          "Cibles et clé d’idempotence requises.",
        )
      }
      request.body = {
        screenIds: body.screenIds,
        command: "refresh-layout",
        payload: { operation: "rotate-token" },
        idempotencyKey: body.idempotencyKey,
      }
      const actor = requireSession(request).user.username
      const instanceId = requireActiveInstance(request)
      const created = []
      for (const screenId of [...new Set(body.screenIds)].slice(0, 200)) {
        const key = `${scopedIdempotencyKey(instanceId, body.idempotencyKey)}:${screenId}:rotate`
        if (
          !(await records.exist({
            where: { id: screenId, kind: "screen", instanceId },
          }))
        )
          continue
        const existing = await commands.findOneBy({
          idempotencyKey: key,
          instanceId,
        })
        created.push(
          existing ||
            (await commands.save({
              id: randomUUID(),
              instanceId,
              screenId,
              command: "rotate-token",
              payload: {},
              idempotencyKey: key,
              state: "pending",
              result: {},
              createdBy: actor,
              createdAt: new Date(),
              acknowledgedAt: null,
            })),
        )
      }
      await audit(request, "bulk-token-rotation", "screen", null, "success", {
        targets: created.length,
      })
      return reply.code(202).send({ records: created })
    },
  )

  app.post(
    "/api/player/pair/init",
    { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } },
    async (request, reply) => {
      const input = pairingInitSchema.parse(request.body)
      await tickets.update({ deviceId: input.deviceId, state: "pending" }, {
        state: "revoked",
        updatedAt: new Date(),
      })
      const history = await tickets.find({
        where: { deviceId: input.deviceId },
        order: { updatedAt: "DESC" },
        take: 100,
      })
      const screenPairings = history.filter(
        (pairing) => pairing.screenId && pairing.instanceId,
      )
      const knownInstances = new Set(
        screenPairings.map((pairing) => pairing.instanceId),
      )
      const reconnectInstanceId =
        input.instanceId ??
        (knownInstances.size === 1 ? [...knownInstances][0] : undefined)
      const previousPairing = reconnectInstanceId
        ? screenPairings.find(
            (pairing) => pairing.instanceId === reconnectInstanceId,
          )
        : undefined
      const deviceFingerprint = sha256(input.publicKey.trim())
      const canReconnect =
        previousPairing !== undefined &&
        previousPairing.deviceFingerprint === deviceFingerprint
      const existingScreen =
        canReconnect && previousPairing?.screenId && previousPairing.instanceId
          ? await records.findOneBy({
              id: previousPairing.screenId,
              kind: "screen",
              instanceId: previousPairing.instanceId,
            })
          : null
      const pin = randomPin()
      const nonce = randomToken()
      const now = new Date()
      const ticket = await tickets.save({
        id: randomUUID(),
        ...input,
        instanceId: existingScreen ? previousPairing?.instanceId : null,
        pinHash: hashOpaque(pin, app.config.tokenPepper),
        nonceHash: hashOpaque(nonce, app.config.tokenPepper),
        state: "pending",
        attemptCount: 0,
        deviceFingerprint,
        approvedBy: null,
        screenId: existingScreen?.id ?? null,
        expiresAt: new Date(now.getTime() + ticketTtlMs),
        createdAt: now,
        updatedAt: now,
      })
      return reply.code(201).send({
        ticketId: ticket.id,
        pin,
        nonce,
        screenId: ticket.screenId,
        reconnect: Boolean(ticket.screenId),
        expiresAt: ticket.expiresAt,
      })
    },
  )

  app.get("/api/player/pair/status", async (request) => {
    const { ticketId, nonce } = request.query as {
      ticketId?: string
      nonce?: string
    }
    if (!ticketId || !nonce)
      throw new AppError(400, "PAIR_QUERY_INVALID", "Ticket et nonce requis.")
    const ticket = await tickets.findOneBy({ id: ticketId })
    if (
      !ticket ||
      !safeEqual(ticket.nonceHash, hashOpaque(nonce, app.config.tokenPepper))
    ) {
      throw new AppError(
        404,
        "PAIR_NOT_FOUND",
        "Demande de pairing introuvable.",
      )
    }
    if (
      ticket.expiresAt.getTime() <= Date.now() &&
      ticket.state !== "expired" &&
      ticket.state !== "rejected" &&
      ticket.state !== "revoked"
    ) {
      ticket.state = "expired"
      ticket.updatedAt = new Date()
      await tickets.save(ticket)
    }
    return { ticket: publicTicket(ticket) }
  })

  app.get(
    "/api/player/pair/requests",
    { preHandler: screensWrite },
    async () => {
      await tickets.update(
        { state: "pending", expiresAt: LessThan(new Date()) },
        { state: "expired", updatedAt: new Date() },
      )
      const pending = await tickets.find({
        where: { state: "pending" },
        order: { createdAt: "ASC" },
        take: 100,
      })
      return { records: pending.map(publicTicket) }
    },
  )

  app.post(
    "/api/player/pair/lookup",
    {
      preHandler: screensWrite,
      config: { rateLimit: { max: 10, timeWindow: "15 minutes" } },
    },
    async (request) => {
      const { pin } = z
        .object({ pin: z.string().regex(/^\d{8}$/) })
        .parse(request.body)
      await tickets.update(
        { state: "pending", expiresAt: LessThan(new Date()) },
        { state: "expired", updatedAt: new Date() },
      )
      const ticket = await tickets.findOneBy({
        state: "pending",
        pinHash: hashOpaque(pin, app.config.tokenPepper),
      })
      if (!ticket || ticket.expiresAt.getTime() <= Date.now()) {
        throw new AppError(
          404,
          "PAIR_NOT_FOUND",
          "PIN invalide ou expiré, ou demande de pairing déjà traitée.",
        )
      }
      return { ticket: publicTicket(ticket) }
    },
  )

  app.post(
    "/api/player/pair/approve",
    { preHandler: screensWrite },
    async (request) => {
      const input = pairingApproveSchema.parse(request.body)
      const instanceId = requireActiveInstance(request)
      const actor =
        request.apiKeyAuth?.ownerType === "mobile-manager"
          ? { username: `mobile-${request.apiKeyAuth.ownerId}` }
          : requireSession(request).user
      const ticket = await tickets.findOneBy({ id: input.ticketId })
      if (!ticket || ticket.state !== "pending") {
        throw new AppError(
          409,
          "PAIR_NOT_PENDING",
          "Cette demande n’est plus en attente.",
        )
      }
      if (ticket.expiresAt.getTime() <= Date.now()) {
        ticket.state = "expired"
        await tickets.save(ticket)
        throw new AppError(409, "PAIR_EXPIRED", "Cette demande a expiré.")
      }
      const now = new Date()
      let screen: ResourceEntity
      const reconnected = Boolean(ticket.screenId)
      if (ticket.screenId) {
        if (ticket.instanceId !== instanceId) {
          throw new AppError(404, "PAIR_NOT_FOUND", "Demande introuvable.")
        }
        const existingScreen = await records.findOneBy({
          id: ticket.screenId,
          kind: "screen",
          instanceId,
        })
        if (!existingScreen) {
          throw new AppError(404, "SCREEN_NOT_FOUND", "Écran introuvable.")
        }
        screen = existingScreen
      } else {
        await validateAssignments(input.roomId, input.layoutId, instanceId)
        screen = await records.save({
          id: randomUUID(),
          instanceId,
          kind: "screen",
          name: input.screenName,
          data: {
            roomId: input.roomId,
            layoutId: input.layoutId,
            status: "pending",
            platform: ticket.platform,
            deviceName: ticket.deviceName,
          },
          version: 1,
          createdAt: now,
          updatedAt: now,
        })
      }
      ticket.state = "approved"
      ticket.instanceId = instanceId
      ticket.screenId = screen.id
      ticket.approvedBy = actor.username
      ticket.updatedAt = now
      await tickets.save(ticket)
      await audit(request, "approve", "pairing", ticket.id, "success", {
        screenId: screen.id,
        reconnected,
      })
      return { ticket: publicTicket(ticket), screen, reconnected }
    },
  )

  app.post(
    "/api/player/pair/reject",
    { preHandler: screensWrite },
    async (request) => {
      const { ticketId } = z
        .object({ ticketId: idSchema })
        .parse(request.body)
      const ticket = await tickets.findOneBy({ id: ticketId })
      if (!ticket || ticket.state !== "pending") {
        throw new AppError(
          409,
          "PAIR_NOT_PENDING",
          "Cette demande n’est plus en attente.",
        )
      }
      if (ticket.expiresAt.getTime() <= Date.now()) {
        ticket.state = "expired"
        ticket.updatedAt = new Date()
        await tickets.save(ticket)
        throw new AppError(409, "PAIR_EXPIRED", "Cette demande a expiré.")
      }

      ticket.state = "rejected"
      ticket.updatedAt = new Date()
      await tickets.save(ticket)
      await audit(request, "reject", "pairing", ticket.id, "success")
      return { ticket: publicTicket(ticket) }
    },
  )

  app.post(
    "/api/player/pair/claim",
    { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } },
    async (request, reply) => {
      const recordClaimFailure = (ticketId: string | null, code: string) =>
        audit(request, "claim", "pairing", ticketId, "failure", { code })
      const parsedInput = pairingClaimSchema.safeParse(request.body)
      if (!parsedInput.success) {
        await recordClaimFailure(null, "VALIDATION_ERROR")
        throw parsedInput.error
      }
      const input = parsedInput.data
      let result
      try {
        result = await app.db.transaction(async (manager) => {
          const repository = manager.getRepository(PairingTicket)
          const ticket = await repository.findOneBy({ id: input.ticketId })
          if (!ticket || ticket.deviceId !== input.deviceId) {
            throw new AppError(
              404,
              "PAIR_NOT_FOUND",
              "Demande de pairing introuvable.",
            )
          }
          if (ticket.expiresAt.getTime() <= Date.now()) {
            ticket.state = "expired"
            await repository.save(ticket)
            return {
              failure: new AppError(
                409,
                "PAIR_EXPIRED",
                "Cette demande a expiré.",
              ),
            } as const
          }
          if (ticket.attemptCount >= maxPinAttempts) {
            ticket.state = "revoked"
            await repository.save(ticket)
            return {
              failure: new AppError(429, "PAIR_LOCKED", "Trop de tentatives."),
            } as const
          }
          const pinValid = safeEqual(
            ticket.pinHash,
            hashOpaque(input.pin, app.config.tokenPepper),
          )
          const nonceValid = safeEqual(
            ticket.nonceHash,
            hashOpaque(input.nonce, app.config.tokenPepper),
          )
          let proofValid = false
          try {
            proofValid = verifyPlayerProof(
              `${ticket.id}.${input.nonce}.${input.deviceId}`,
              ticket.publicKey,
              input.proof,
            )
          } catch {
            proofValid = false
          }
          if (!pinValid || !nonceValid || !proofValid) {
            ticket.attemptCount += 1
            const locked = ticket.attemptCount >= maxPinAttempts
            if (locked) ticket.state = "revoked"
            await repository.save(ticket)
            return {
              failure: locked
                ? new AppError(429, "PAIR_LOCKED", "Trop de tentatives.")
                : new AppError(
                    401,
                    "PAIR_PROOF_INVALID",
                    "Preuve de pairing invalide.",
                  ),
            } as const
          }
          if (
            ticket.state !== "approved" ||
            !ticket.screenId ||
            !ticket.instanceId
          ) {
            throw new AppError(
              409,
              "PAIR_NOT_APPROVED",
              "Cette demande n’est pas approuvée.",
            )
          }
          ticket.state = "claimed"
          ticket.updatedAt = new Date()
          await repository.save(ticket)
          const screenRepository = manager.getRepository(ResourceRecord)
          const screen = await screenRepository.findOneBy({
            id: ticket.screenId,
            kind: "screen",
            instanceId: ticket.instanceId,
          })
          if (!screen) {
            throw new AppError(404, "SCREEN_NOT_FOUND", "Écran introuvable.")
          }
          screen.data = { ...screen.data, status: "offline" }
          screen.updatedAt = new Date()
          await screenRepository.save(screen)
          await manager.getRepository(DeviceToken).update(
            {
              instanceId: ticket.instanceId,
              deviceId: ticket.deviceId,
              screenId: ticket.screenId,
              revokedAt: IsNull(),
            },
            { revokedAt: new Date() },
          )
          const rawToken = randomToken(48)
          const token = await manager.getRepository(DeviceToken).save({
            id: randomUUID(),
            instanceId: ticket.instanceId,
            deviceId: ticket.deviceId,
            screenId: ticket.screenId,
            tokenHash: hashOpaque(rawToken, app.config.tokenPepper),
            revokedAt: null,
            lastSeenAt: null,
            createdAt: new Date(),
          })
          return { ticket, rawToken, token }
        })
      } catch (error) {
        if (error instanceof AppError)
          await recordClaimFailure(input.ticketId, error.code)
        throw error
      }
      if ("failure" in result) {
        if (!result.failure)
          throw new Error("Pairing claim returned an empty failure result.")
        await recordClaimFailure(input.ticketId, result.failure.code)
        throw result.failure
      }
      return reply.code(201).send({
        deviceToken: result.rawToken,
        screenId: result.token.screenId,
      })
    },
  )

  app.post(
    "/api/player/pair/revoke",
    { preHandler: screensWrite },
    async (request) => {
      const instanceId = requireActiveInstance(request)
      const { ticketId } = request.body as { ticketId?: string }
      if (!ticketId)
        throw new AppError(
          400,
          "TICKET_REQUIRED",
          "Identifiant de ticket requis.",
        )
      const ticket = await tickets.findOneBy({ id: ticketId })
      if (!ticket)
        throw new AppError(404, "PAIR_NOT_FOUND", "Demande introuvable.")
      if (ticket.instanceId && ticket.instanceId !== instanceId) {
        throw new AppError(404, "PAIR_NOT_FOUND", "Demande introuvable.")
      }
      ticket.state = "revoked"
      ticket.updatedAt = new Date()
      await tickets.save(ticket)
      if (ticket.screenId)
        await tokens.update({ screenId: ticket.screenId, instanceId }, {
          revokedAt: new Date(),
        })
      await audit(request, "revoke", "pairing", ticket.id, "success")
      return { revoked: true }
    },
  )

  app.get("/api/player/authorize", async (request) => {
    const device = requireDevice(request)
    return { authorized: true, ...device }
  })

  app.post("/api/player/ws-ticket", async (request) => {
    const device = requireDevice(request)
    if (!device.instanceId) {
      throw new AppError(
        401,
        "INSTANCE_CONTEXT_REQUIRED",
        "Aucune instance active n’est associée à ce Player.",
      )
    }
    return app.realtime.createTicket({
      deviceId: device.deviceId,
      screenId: device.screenId,
      instanceId: device.instanceId,
    })
  })

  app.get("/api/player/bootstrap", async (request) => {
    const device = requireDevice(request)
    const playerVersion = request.headers["x-dk-player-version"]
    if (
      playerVersion !== undefined &&
      (!isPlayerVersionSupported(playerVersion) ||
        request.headers["x-dk-player-protocol"] !==
          String(PLAYER_PROTOCOL_VERSION))
    ) {
      throw new AppError(
        426,
        "PLAYER_UPDATE_REQUIRED",
        `Ce serveur nécessite le Player ${MINIMUM_PLAYER_VERSION} ou une version ultérieure.`,
      )
    }
    const screen = await records.findOneBy({
      id: device.screenId,
      kind: "screen",
      instanceId: device.instanceId,
    })
    if (!screen)
      throw new AppError(404, "SCREEN_NOT_FOUND", "Écran introuvable.")
    const layoutId =
      typeof screen.data.layoutId === "string" ? screen.data.layoutId : null
    const draftLayout = layoutId
      ? await records.findOneBy({
          id: layoutId,
          kind: "layout",
          instanceId: device.instanceId,
        })
      : null
    const layout = assignedPlayerLayout(draftLayout)
    const [
      storagePolicy,
      replacementSetting,
      broadcastSetting,
      announcementRecords,
      newsRecords,
      screenRoom,
    ] = await Promise.all([
      records.findOneBy({
        id: instanceResourceId(
          device.instanceId || "default",
          "storage.policy",
        ),
        kind: "setting",
        instanceId: device.instanceId,
      }),
      records.findOneBy({
        id: instanceResourceId(
          device.instanceId || "default",
          "content.replacement",
        ),
        kind: "setting",
        instanceId: device.instanceId,
      }),
      records.findOneBy({
        id: instanceResourceId(
          device.instanceId || "default",
          "instance.broadcast",
        ),
        kind: "setting",
        instanceId: device.instanceId,
      }),
      records.findBy({
        kind: "announcement",
        instanceId: device.instanceId,
      }),
      records.findBy({
        kind: "news",
        instanceId: device.instanceId,
      }),
      typeof screen.data.roomId === "string"
        ? records.findOneBy({
            id: screen.data.roomId,
            kind: "room",
            instanceId: device.instanceId,
          })
        : Promise.resolve(null),
    ])
    const announcementGroupIds = Array.isArray(screenRoom?.data.groupIds)
      ? screenRoom.data.groupIds.filter(
          (groupId): groupId is string => typeof groupId === "string",
        )
      : []
    const contentReplacement = publicContentReplacement(replacementSetting)
    const broadcast = playerBroadcastSettings(broadcastSetting)
    const configuredRetentionDays = storagePolicy?.data.retentionDays
    let offlineRetentionDays: number | undefined
    if (!storagePolicy || configuredRetentionDays === undefined) {
      offlineRetentionDays = DEFAULT_OFFLINE_RETENTION_DAYS
    } else if (
      typeof configuredRetentionDays === "number" &&
      Number.isInteger(configuredRetentionDays) &&
      configuredRetentionDays >= 1 &&
      configuredRetentionDays <= MAX_OFFLINE_RETENTION_DAYS
    ) {
      offlineRetentionDays = configuredRetentionDays
    }
    return {
      screen,
      layout,
      layoutRevision: playerLayoutRevision(layout),
      contentReplacement,
      announcements: currentAnnouncements(
        announcementRecords,
        screen.id,
        new Date(),
        announcementGroupIds,
      ),
      news: currentNews(newsRecords),
      broadcast,
      ...(offlineRetentionDays === undefined ? {} : { offlineRetentionDays }),
      serverTime: new Date().toISOString(),
      contract: {
        protocolVersion: PLAYER_PROTOCOL_VERSION,
        minimumPlayerVersion: MINIMUM_PLAYER_VERSION,
        supportedLayoutSchemaVersions: SUPPORTED_LAYOUT_SCHEMA_VERSIONS,
      },
    }
  })

  app.get("/api/player/context", async (request) => {
    const device = requireDevice(request)
    const [
      rooms,
      meetings,
      groups,
      playlists,
      replacementSetting,
      logoBanner,
      generalSetting,
    ] = await Promise.all([
        records.findBy({ kind: "room", instanceId: device.instanceId }),
        records.findBy({ kind: "meeting", instanceId: device.instanceId }),
        records.findBy({ kind: "group", instanceId: device.instanceId }),
        records.findBy({ kind: "playlist", instanceId: device.instanceId }),
        records.findOneBy({
          id: instanceResourceId(
            device.instanceId || "default",
            "content.replacement",
          ),
          kind: "setting",
          instanceId: device.instanceId,
        }),
        publicLogoBanner(app, device.instanceId || "default"),
        records.findOneBy({
          id: instanceResourceId(
            device.instanceId || "default",
            "instance.general",
          ),
          kind: "setting",
          instanceId: device.instanceId,
        }),
      ])
    const screen = await records.findOneBy({
      id: device.screenId,
      kind: "screen",
      instanceId: device.instanceId,
    })

    const layoutId =
      typeof screen?.data.layoutId === "string" ? screen.data.layoutId : null
    const draftLayout = layoutId
      ? await records.findOneBy({
          id: layoutId,
          kind: "layout",
          instanceId: device.instanceId,
        })
      : null
    const layout = assignedPlayerLayout(draftLayout)
    const widgets = Array.isArray(layout?.data.widgets)
      ? layout.data.widgets.filter(
          (widget): widget is Record<string, unknown> =>
            typeof widget === "object" &&
            widget !== null &&
            widget.hidden !== true,
        )
      : []
    const calendars = widgets
      .filter((widget) => widget.type === "calendar")
      .map((widget) =>
        typeof widget.config === "object" && widget.config !== null
          ? widget.config as Record<string, unknown>
          : {},
      )
    const playlistIds = new Set(
      widgets.flatMap((widget) => {
        const config =
          typeof widget.config === "object" && widget.config !== null
            ? widget.config as Record<string, unknown>
            : {}
        return typeof config.playlistId === "string" ? [config.playlistId] : []
      }),
    )
    const replacementPlaylistId =
      replacementSetting?.data.sourceType === "playlist" &&
      typeof replacementSetting.data.sourceId === "string"
        ? replacementSetting.data.sourceId
        : undefined
    const screenRoom = rooms.find(
      (room) => room.id === screen?.data.roomId,
    )
    const screenGroupIds = Array.isArray(screenRoom?.data.groupIds)
      ? screenRoom.data.groupIds.filter(
          (id): id is string => typeof id === "string",
        )
      : []
    if (replacementPlaylistId) playlistIds.add(replacementPlaylistId)
    const visiblePlaylists = visiblePlayerPlaylists(
      playlists,
      screen?.id ?? device.screenId,
      screenGroupIds,
      playlistIds,
    )
    const selectedIds = (value: unknown) =>
      Array.isArray(value)
        ? value.filter((id): id is string => typeof id === "string")
        : []
    const hasUnfilteredCalendar = calendars.some(
      (config) =>
        selectedIds(config.roomIds).length === 0 &&
        selectedIds(config.groupIds).length === 0 &&
        typeof config.roomId !== "string",
    )
    const roomIds = new Set<string>()
    if (calendars.length > 0 && !hasUnfilteredCalendar) {
      const groupIds = new Set<string>()
      for (const config of calendars) {
        for (const id of selectedIds(config.roomIds)) roomIds.add(id)
        for (const id of selectedIds(config.groupIds)) groupIds.add(id)
        if (typeof config.roomId === "string") roomIds.add(config.roomId)
      }
      for (const room of rooms) {
        const assignedGroups = Array.isArray(room.data.groupIds)
          ? room.data.groupIds
          : []
        if (assignedGroups.some((id) => groupIds.has(String(id)))) {
          roomIds.add(room.id)
        }
      }
    }
    const shouldFilter = calendars.length > 0 && !hasUnfilteredCalendar
    const visibleRooms = shouldFilter
      ? rooms.filter((room) => roomIds.has(room.id))
      : rooms
    const displayableMeetings = meetings.filter(
      (meeting) => meeting.data.displayOnScreens !== false,
    )
    const filteredMeetings = shouldFilter
      ? displayableMeetings.filter(
          (meeting) =>
            typeof meeting.data.roomId === "string" &&
            roomIds.has(meeting.data.roomId),
        )
      : displayableMeetings
    const now = new Date()
    const recurrenceRange = {
      from: new Date(now.getTime() - 24 * 60 * 60_000).toISOString(),
      to: new Date(now.getTime() + 366 * 24 * 60 * 60_000).toISOString(),
    }
    const visibleMeetings = filteredMeetings.flatMap((meeting) =>
      expandMeetingOccurrences(meeting, recurrenceRange),
    )
    const weather = await loadPlayerWeather(
      request,
      layout?.data,
      generalSetting?.data.weatherLocation ?? screen?.data.weather,
    )
    const visibleGroupIds = new Set<string>()
    for (const room of visibleRooms) {
      if (Array.isArray(room.data.groupIds)) {
        for (const id of room.data.groupIds) {
          if (typeof id === "string") visibleGroupIds.add(id)
        }
      }
    }
    const calendarRevision = playerCalendarRevision([
      ...rooms,
      ...meetings,
      ...groups,
    ])
    return {
      rooms: visibleRooms,
      meetings: visibleMeetings,
      groups: shouldFilter
        ? groups.filter((group) => visibleGroupIds.has(group.id))
        : groups,
      playlists: visiblePlaylists,
      logoBanner,
      weather,
      calendarRevision,
      serverTime: new Date().toISOString(),
    }
  })

  app.post(
    "/api/player/diagnostics",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const device = requireDevice(request)
      const input = z
        .object({
          entries: z
            .array(
              z.object({
                source: z.enum([
                  "cache",
                  "media",
                  "playlist",
                  "sync",
                  "weather",
                ]),
                code: z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/),
                severity: z.enum(["warn", "error"]),
              }),
            )
            .min(1)
            .max(20),
        })
        .parse(request.body)
      const grouped = new Map<string, typeof input.entries>()
      for (const entry of input.entries) {
        const source = `player:${device.screenId}:${entry.source}`
        const current = grouped.get(source) || []
        current.push(entry)
        grouped.set(source, current)
      }
      for (const [source, entries] of grouped) {
        await logs.save(
          entries.map((entry) => ({
            id: randomUUID(),
            instanceId: device.instanceId,
            level: entry.severity,
            source,
            message: `Player diagnostic ${entry.code}`,
            context: { screenId: device.screenId, code: entry.code },
            createdAt: new Date(),
          })),
        )
        const previous = await logs.find({
          where: { source, instanceId: device.instanceId },
          order: { createdAt: "DESC" },
          skip: 100,
        })
        if (previous.length) await logs.remove(previous)
      }
      return reply.code(202).send({ accepted: input.entries.length })
    },
  )

  app.post(
    "/api/player/renew-challenge",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const device = requireDevice(request)
      const previousPairing = await tickets.findOne({
        where: {
          deviceId: device.deviceId,
          screenId: device.screenId,
          instanceId: device.instanceId,
          state: "claimed",
        },
        order: { updatedAt: "DESC" },
      })
      if (
        !previousPairing ||
        !previousPairing.deviceFingerprint ||
        previousPairing.deviceFingerprint !==
          sha256(previousPairing.publicKey.trim())
      ) {
        throw new AppError(
          409,
          "DEVICE_KEY_UNAVAILABLE",
          "La clé persistante du Player est indisponible. Un nouveau pairing est nécessaire.",
        )
      }
      try {
        createPublicKey(previousPairing.publicKey)
      } catch {
        throw new AppError(
          409,
          "DEVICE_KEY_INVALID",
          "La clé persistante du Player est invalide. Un nouveau pairing est nécessaire.",
        )
      }
      const now = new Date()
      const nonce = randomToken(32)
      const challenge = await tickets.save({
        id: randomUUID(),
        instanceId: device.instanceId,
        deviceId: device.deviceId,
        deviceName: previousPairing.deviceName,
        platform: previousPairing.platform,
        publicKey: previousPairing.publicKey,
        pinHash: hashOpaque(randomToken(32), app.config.tokenPepper),
        nonceHash: hashOpaque(nonce, app.config.tokenPepper),
        state: "renewal-challenge",
        attemptCount: 0,
        deviceFingerprint: previousPairing.deviceFingerprint,
        approvedBy: null,
        screenId: device.screenId,
        expiresAt: new Date(now.getTime() + 2 * 60_000),
        createdAt: now,
        updatedAt: now,
      })
      return reply.code(201).send({
        challengeId: challenge.id,
        nonce,
        deviceId: device.deviceId,
        screenId: device.screenId,
        expiresAt: challenge.expiresAt,
      })
    },
  )

  app.post("/api/player/rotate-token", async (request, reply) => {
    const device = requireDevice(request)
    const input = z
      .object({
        challengeId: z.string().uuid(),
        nonce: z.string().min(16).max(256),
        proof: z
          .string()
          .regex(/^[A-Za-z0-9+/]+={0,2}$/)
          .max(4096),
      })
      .parse(request.body)
    const rawToken = randomToken(48)
    const replacement = await app.db.transaction(async (manager) => {
      const tokenRepository = manager.getRepository(DeviceToken)
      const currentToken = await tokenRepository.findOneBy({
        id: device.tokenId,
        instanceId: device.instanceId,
        deviceId: device.deviceId,
        screenId: device.screenId,
        revokedAt: IsNull(),
      })
      if (!currentToken) {
        throw new AppError(
          401,
          "DEVICE_REVOKED",
          "Le Player n’est plus autorisé.",
        )
      }
      const challengeRepository = manager.getRepository(PairingTicket)
      const challenge = await challengeRepository.findOneBy({
        id: input.challengeId,
        instanceId: device.instanceId,
        deviceId: device.deviceId,
        screenId: device.screenId,
        state: "renewal-challenge",
      })
      if (!challenge || challenge.expiresAt.getTime() <= Date.now()) {
        if (challenge) {
          challenge.state = "expired"
          challenge.updatedAt = new Date()
          await challengeRepository.save(challenge)
        }
        throw new AppError(
          409,
          "RENEWAL_CHALLENGE_EXPIRED",
          "Le défi de renouvellement est absent ou expiré. Recommencez le renouvellement.",
        )
      }
      let proofValid = false
      try {
        proofValid =
          safeEqual(
            challenge.nonceHash,
            hashOpaque(input.nonce, app.config.tokenPepper),
          ) &&
          verifyPlayerProof(
            `${challenge.id}.${input.nonce}.${device.deviceId}.${device.screenId}`,
            challenge.publicKey,
            input.proof,
          )
      } catch {
        proofValid = false
      }
      if (!proofValid) {
        throw new AppError(
          401,
          "RENEWAL_PROOF_INVALID",
          "La preuve de possession de la clé du Player est invalide.",
        )
      }
      const screen = await manager.getRepository(ResourceRecord).findOneBy({
        id: device.screenId,
        kind: "screen",
        instanceId: device.instanceId,
      })
      if (!screen) {
        throw new AppError(404, "SCREEN_NOT_FOUND", "Écran introuvable.")
      }
      challenge.state = "claimed"
      challenge.updatedAt = new Date()
      await challengeRepository.save(challenge)
      const revoked = await tokenRepository.update(
        { id: device.tokenId, revokedAt: IsNull() },
        { revokedAt: new Date() },
      )
      if (revoked.affected !== 1) {
        throw new AppError(
          401,
          "DEVICE_REVOKED",
          "Le Player n’est plus autorisé.",
        )
      }
      return tokenRepository.save({
        id: randomUUID(),
        instanceId: device.instanceId,
        deviceId: device.deviceId,
        screenId: device.screenId,
        tokenHash: hashOpaque(rawToken, app.config.tokenPepper),
        revokedAt: null,
        lastSeenAt: null,
        createdAt: new Date(),
      })
    })
    return reply.code(201).send({
      deviceToken: rawToken,
      screenId: replacement.screenId,
      previousTokenRevoked: true,
    })
  })

  app.post("/api/player/heartbeat", async (request) => {
    const device = requireDevice(request)
    const input = heartbeatSchema.parse(request.body)
    if (input.deviceId !== device.deviceId) {
      throw new AppError(403, "DEVICE_MISMATCH", "Identité Player incohérente.")
    }
    const [screen, broadcast] = await Promise.all([
      records.findOneBy({
        id: device.screenId,
        kind: "screen",
        instanceId: device.instanceId,
      }),
      records.findOneBy({
        id: instanceResourceId(
          device.instanceId || "default",
          "instance.broadcast",
        ),
        kind: "setting",
        instanceId: device.instanceId,
      }),
    ])
    if (!screen)
      throw new AppError(404, "SCREEN_NOT_FOUND", "Écran introuvable.")
    const assignedLayoutId =
      typeof screen.data.layoutId === "string" ? screen.data.layoutId : null
    const heartbeatIntervalSeconds = effectiveHeartbeatIntervalSeconds(
      broadcast?.data,
    )
    screen.data = {
      ...screen.data,
      status: input.status,
      metrics: input.metrics,
      playerVersion: input.playerVersion,
      currentLayoutId: input.currentLayoutId,
      heartbeatIntervalSeconds,
      lastHeartbeatAt: new Date().toISOString(),
    }
    screen.updatedAt = new Date()
    await records.save(screen)
    await tokens.update({ id: device.tokenId }, { lastSeenAt: new Date() })
    const pending = await commands.find({
      where: {
        screenId: screen.id,
        state: "pending",
        instanceId: device.instanceId,
      },
      order: { createdAt: "ASC" },
      take: 20,
    })
    const [
      layoutRecord,
      calendarRecords,
      replacement,
      announcementRecords,
      newsRecords,
      logoBanner,
      screenRoom,
      generalSetting,
    ] = await Promise.all([
      assignedLayoutId
        ? records.findOneBy({
            id: assignedLayoutId,
            kind: "layout",
            instanceId: device.instanceId,
          })
        : Promise.resolve(null),
      records.find({
        select: { id: true, kind: true, version: true, updatedAt: true },
        where: {
          kind: In(["meeting", "room", "group"]),
          instanceId: device.instanceId,
        },
      }),
      records.findOneBy({
        id: instanceResourceId(
          device.instanceId || "default",
          "content.replacement",
        ),
        kind: "setting",
        instanceId: device.instanceId,
      }),
      records.findBy({
        kind: "announcement",
        instanceId: device.instanceId,
      }),
      records.findBy({
        kind: "news",
        instanceId: device.instanceId,
      }),
      publicLogoBanner(app, device.instanceId || "default"),
      typeof screen?.data.roomId === "string"
        ? records.findOneBy({
            id: screen.data.roomId,
            kind: "room",
            instanceId: device.instanceId,
          })
        : Promise.resolve(null),
      records.findOneBy({
        id: instanceResourceId(
          device.instanceId || "default",
          "instance.general",
        ),
        kind: "setting",
        instanceId: device.instanceId,
      }),
      ])
    const layout = assignedPlayerLayout(layoutRecord)
    const layoutRevision = playerLayoutRevision(layout)
    const calendarRevision = playerCalendarRevision(calendarRecords)
    const weather = await loadPlayerWeather(
      request,
      layout?.data,
      generalSetting?.data.weatherLocation ?? screen.data.weather,
    )
    const announcementGroupIds = Array.isArray(screenRoom?.data.groupIds)
      ? screenRoom.data.groupIds.filter(
          (groupId): groupId is string => typeof groupId === "string",
        )
      : []
    return {
      accepted: true,
      commands: pending.map(({ id, command, payload }) => ({
        id,
        type: command,
        payload,
      })),
      contentReplacement: publicContentReplacement(replacement),
      announcements: currentAnnouncements(
        announcementRecords,
        screen.id,
        new Date(),
        announcementGroupIds,
      ),
      news: currentNews(newsRecords),
      broadcast: playerBroadcastSettings(broadcast),
      logoBanner,
      weather,
      layoutRevision,
      calendarRevision,
      displaySettings:
        typeof screen.data.displaySettings === "object" &&
        screen.data.displaySettings !== null
          ? screen.data.displaySettings
          : {},
    }
  })

  app.post("/api/player/command-ack", async (request) => {
    const device = requireDevice(request)
    const body = request.body as {
      commandId?: string
      success?: boolean
      result?: Record<string, unknown>
    }
    if (!body.commandId || typeof body.success !== "boolean") {
      throw new AppError(400, "ACK_INVALID", "Accusé de réception invalide.")
    }
    const command = await commands.findOneBy({
      id: body.commandId,
      screenId: device.screenId,
      instanceId: device.instanceId,
    })
    if (!command)
      throw new AppError(404, "COMMAND_NOT_FOUND", "Commande introuvable.")
    command.state = body.success ? "acknowledged" : "failed"
    command.result = body.result || {}
    command.acknowledgedAt = new Date()
    await commands.save(command)
    return { accepted: true }
  })
}
