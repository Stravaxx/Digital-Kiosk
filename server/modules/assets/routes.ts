import { createReadStream, createWriteStream } from "node:fs"
import { rename, rm, stat } from "node:fs/promises"
import { createHash, randomUUID } from "node:crypto"
import { basename, join } from "node:path"
import { pipeline } from "node:stream/promises"
import type { FastifyInstance, FastifyRequest } from "fastify"
import { fileTypeFromFile } from "file-type"
import { ILike } from "typeorm"
import { Asset, ResourceRecord } from "../../db/entities.js"
import { instanceResourceId } from "../../db/instances.js"
import { audit } from "../../security/audit.js"
import {
  hasPermission,
  requireAnyPermission,
  requireActiveInstance,
  requirePermission,
} from "../../security/auth.js"
import { AppError } from "../../security/errors.js"
import { paginationSchema } from "../../../packages/contracts/src/index.js"
import { DEFAULT_OFFLINE_RETENTION_DAYS } from "../../../packages/contracts/src/player-protocol.js"
import { storageCapacity } from "./storage-capacity.js"

const allowedMimePrefixes = ["image/", "video/", "audio/"]
const allowedExactMimes = new Set(["application/pdf"])

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

async function storageUsage(app: FastifyInstance, instanceId: string) {
  const assets = await app.db.getRepository(Asset).findBy({ instanceId })
  return assets.reduce((total, asset) => total + Number(asset.size), 0)
}

async function effectivePolicy(app: FastifyInstance, instanceId: string) {
  const record = await app.db.getRepository(ResourceRecord).findOneBy({
    id: instanceResourceId(instanceId, "storage.policy"),
    kind: "setting",
    instanceId,
  })
  return {
    maxUploadBytes:
      typeof record?.data.maxUploadBytes === "number"
        ? record.data.maxUploadBytes
        : app.config.maxUploadBytes,
    quotaBytes:
      typeof record?.data.quotaBytes === "number"
        ? record.data.quotaBytes
        : app.config.storageQuotaBytes,
    retentionDays:
      typeof record?.data.retentionDays === "number"
        ? record.data.retentionDays
        : DEFAULT_OFFLINE_RETENTION_DAYS,
  }
}

async function deviceCanReadAsset(
  app: FastifyInstance,
  screenId: string,
  assetId: string,
  instanceId: string,
) {
  const records = app.db.getRepository(ResourceRecord)
  const screen = await records.findOneBy({
    id: screenId,
    kind: "screen",
    instanceId,
  })
  if (!screen) return false
  const layoutId =
    typeof screen?.data.layoutId === "string" ? screen.data.layoutId : null
  if (layoutId) {
    const layout = await records.findOneBy({
      id: layoutId,
      kind: "layout",
      instanceId,
    })
    if (layout) {
      const serialized = JSON.stringify(layout.data)
      if (serialized.includes(assetId)) return true
      const playlists = await records.findBy({ kind: "playlist", instanceId })
      if (
        playlists.some(
          (playlist) =>
            serialized.includes(playlist.id) &&
            JSON.stringify(playlist.data).includes(assetId),
        )
      )
        return true
    }
  }
  const displaySettings = objectRecord(screen.data.displaySettings)
  if (displaySettings?.logoBanner !== true) return false
  const generalSettings = await records.findOneBy({
    id: instanceResourceId(instanceId, "instance.general"),
    kind: "setting",
    instanceId,
  })
  const banner = objectRecord(objectRecord(generalSettings?.data)?.logoBanner)
  if (banner?.enabled !== true || !Array.isArray(banner.logos)) return false
  return banner.logos.some(
    (logo) => objectRecord(logo)?.assetId === assetId,
  )
}

function canReadAssets(request: FastifyRequest) {
  return Boolean(
    request.auth && hasPermission(request.auth.user, "assets:read"),
  )
}

export async function registerAssetRoutes(app: FastifyInstance) {
  const assets = app.db.getRepository(Asset)

  app.get(
    "/api/assets",
    { preHandler: requirePermission("assets:read") },
    async (request) => {
      const query = paginationSchema.parse(request.query || {})
      const instanceId = requireActiveInstance(request)
      const where = query.search
        ? {
            instanceId,
            originalName: ILike(`%${query.search.replace(/[%_]/g, "\\$&")}%`),
          }
        : { instanceId }
      const [records, total] = await assets.findAndCount({
        where,
        order: { createdAt: "DESC" },
        take: query.limit,
        skip: query.offset,
      })
      return {
        records,
        meta: { limit: query.limit, offset: query.offset, total },
      }
    },
  )

  app.post(
    "/api/assets",
    {
      preHandler: requirePermission("assets:write"),
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const instanceId = requireActiveInstance(request)
      const policy = await effectivePolicy(app, instanceId)
      const currentUsage = await storageUsage(app, instanceId)
      const uploaded = []
      for await (const part of request.parts({
        limits: { fileSize: policy.maxUploadBytes, files: 20, fields: 20 },
      })) {
        if (part.type !== "file" || part.fieldname !== "files") continue
        const id = randomUUID()
        const storedName = `${id}.bin`
        const temporaryPath = join(
          app.config.importsDir,
          `.${storedName}.upload`,
        )
        const finalPath = join(app.config.importsDir, storedName)
        const hash = createHash("sha256")
        let size = 0
        part.file.on("data", (chunk: Buffer) => {
          size += chunk.length
          hash.update(chunk)
        })
        try {
          await pipeline(
            part.file,
            createWriteStream(temporaryPath, { flags: "wx", mode: 0o600 }),
          )
          if (part.file.truncated)
            throw new AppError(
              413,
              "FILE_TOO_LARGE",
              "Le fichier dépasse la limite autorisée.",
            )
          if (size > policy.maxUploadBytes) {
            throw new AppError(
              413,
              "FILE_TOO_LARGE",
              "Le fichier dépasse la limite autorisée.",
            )
          }
          if (
            currentUsage +
              uploaded.reduce((sum, item) => sum + item.size, 0) +
              size >
            policy.quotaBytes
          ) {
            throw new AppError(
              409,
              "STORAGE_QUOTA",
              "Le quota de stockage est dépassé.",
            )
          }
          const detected = await fileTypeFromFile(temporaryPath)
          const mime = detected?.mime || ""
          if (
            !allowedMimePrefixes.some((prefix) => mime.startsWith(prefix)) &&
            !allowedExactMimes.has(mime)
          ) {
            throw new AppError(
              400,
              "FILE_TYPE_REJECTED",
              "Ce type de fichier n’est pas autorisé.",
            )
          }
          await rename(temporaryPath, finalPath)
          const now = new Date()
          const asset = await assets.save({
            id,
            instanceId,
            originalName: basename(part.filename || "media").slice(0, 255),
            storedName,
            mime,
            size,
            sha256: hash.digest("hex"),
            status: "ready",
            metadata: {},
            createdAt: now,
            updatedAt: now,
          })
          uploaded.push(asset)
          await audit(request, "upload", "asset", id, "success", { mime, size })
        } catch (error) {
          await rm(temporaryPath, { force: true })
          await rm(finalPath, { force: true })
          throw error
        }
      }
      if (uploaded.length === 0) {
        throw new AppError(
          400,
          "FILES_REQUIRED",
          "Aucun fichier n’a été envoyé dans le champ files.",
        )
      }
      return reply.code(201).send({ records: uploaded })
    },
  )

  app.post(
    "/api/assets/import",
    {
      preHandler: requirePermission("assets:write"),
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    },
    async () => {
      throw new AppError(
        410,
        "IMPORT_TRANSFORM_UNAVAILABLE",
        "L’import avec transformation n’est pas disponible. Utilisez l’upload standard de fichiers.",
      )
    },
  )

  app.get("/api/assets/:id/blob", async (request, reply) => {
    const { id } = request.params as { id: string }
    const instanceId = request.auth
      ? requireActiveInstance(request)
      : request.deviceAuth?.instanceId
    if (!instanceId)
      throw new AppError(404, "ASSET_NOT_FOUND", "Média introuvable.")
    const asset = await assets.findOneBy({ id, instanceId })
    if (!asset) throw new AppError(404, "ASSET_NOT_FOUND", "Média introuvable.")
    const allowed =
      canReadAssets(request) ||
      (request.deviceAuth &&
        (await deviceCanReadAsset(
          app,
          request.deviceAuth.screenId,
          id,
          instanceId,
        )))
    if (!allowed)
      throw new AppError(403, "ASSET_FORBIDDEN", "Accès au média refusé.")
    const path = join(app.config.importsDir, asset.storedName)
    const details = await stat(path).catch(() => null)
    if (!details?.isFile())
      throw new AppError(404, "ASSET_FILE_MISSING", "Fichier média absent.")
    reply.header("Content-Type", asset.mime)
    reply.header("Content-Length", details.size)
    reply.header(
      "Content-Disposition",
      `inline; filename*=UTF-8''${encodeURIComponent(asset.originalName)}`,
    )
    reply.header("X-Content-Type-Options", "nosniff")
    reply.header(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'",
    )
    reply.header("X-Frame-Options", "SAMEORIGIN")
    return reply.send(createReadStream(path))
  })

  app.delete(
    "/api/assets/:id",
    { preHandler: requirePermission("assets:write") },
    async (request) => {
      const { id } = request.params as { id: string }
      const instanceId = requireActiveInstance(request)
      const asset = await assets.findOneBy({ id, instanceId })
      if (!asset)
        throw new AppError(404, "ASSET_NOT_FOUND", "Média introuvable.")
      const references = await app.db
        .getRepository(ResourceRecord)
        .findBy({ instanceId })
      if (
        references.some(
          (record) =>
            ["layout", "playlist", "template"].includes(record.kind) &&
            JSON.stringify(record.data).includes(id),
        )
      ) {
        throw new AppError(
          409,
          "ASSET_IN_USE",
          "Ce média est référencé par un contenu.",
        )
      }
      await rm(join(app.config.importsDir, asset.storedName), { force: true })
      await assets.remove(asset)
      await audit(request, "delete", "asset", id, "success")
      return { removed: true }
    },
  )

  app.get(
    "/api/storage/stats",
    {
      preHandler: requireAnyPermission(["operations:read", "assets:write"]),
    },
    async (request) => {
      const instanceId = requireActiveInstance(request)
      const usedBytes = await storageUsage(app, instanceId)
      const policy = await effectivePolicy(app, instanceId)
      return {
        usedBytes,
        quotaBytes: policy.quotaBytes,
        maxUploadBytes: policy.maxUploadBytes,
        ...(await storageCapacity(
          app.config.importsDir,
          usedBytes,
        )),
        categories: await assets
          .createQueryBuilder("asset")
          .where("asset.instanceId = :instanceId", { instanceId })
          .select("asset.mime", "mime")
          .addSelect("SUM(asset.size)", "bytes")
          .addSelect("COUNT(asset.id)", "count")
          .groupBy("asset.mime")
          .getRawMany(),
      }
    },
  )

  app.get(
    "/api/storage/policy",
    { preHandler: requirePermission("operations:read") },
    async (request) => ({
      ...(await effectivePolicy(app, requireActiveInstance(request))),
      storage: "local",
    }),
  )
}
