import { randomUUID } from "node:crypto"
import type { FastifyInstance, FastifyRequest } from "fastify"
import { ILike, type EntityManager } from "typeorm"
import {
  paginationSchema,
  resourceRecordSchema,
} from "../../packages/contracts/src/index.js"
import { ResourceRecord, type ResourceEntity } from "../db/entities.js"
import { audit } from "../security/audit.js"
import { AppError } from "../security/errors.js"
import { requireActiveInstance, requirePermission } from "../security/auth.js"

export function pageQuery(request: FastifyRequest) {
  return paginationSchema.parse(request.query || {})
}

type ListQuery = {
  limit: number
  offset: number
  search?: string
}

export async function listResources(
  app: FastifyInstance,
  kind: string,
  query: ListQuery,
  instanceId: string,
) {
  const repository = app.db.getRepository(ResourceRecord)
  const where = query.search
    ? {
        instanceId,
        kind,
        name: ILike(`%${query.search.replace(/[%_]/g, "\\$&")}%`),
      }
    : { instanceId, kind }
  const [records, total] = await repository.findAndCount({
    where,
    order: { updatedAt: "DESC" },
    take: query.limit,
    skip: query.offset,
  })
  return { records, meta: { limit: query.limit, offset: query.offset, total } }
}

export function registerResourceRoutes(
  app: FastifyInstance,
  options: {
    path: string
    kind: string
    permission: string
    validate?: (
      data: Record<string, unknown>,
      request: FastifyRequest,
      instanceId: string,
    ) => Record<string, unknown> | Promise<Record<string, unknown>>
    beforeDelete?: (
      manager: EntityManager,
      record: ResourceEntity,
      instanceId: string,
    ) => Promise<void>
  },
) {
  const repository = app.db.getRepository(ResourceRecord)
  const read = requirePermission(`${options.permission}:read`)
  const write = requirePermission(`${options.permission}:write`)

  app.get(options.path, { preHandler: read }, async (request) => {
    return listResources(
      app,
      options.kind,
      pageQuery(request),
      requireActiveInstance(request),
    )
  })

  app.get(`${options.path}/:id`, { preHandler: read }, async (request) => {
    const { id } = request.params as { id: string }
    const instanceId = requireActiveInstance(request)
    const record = await repository.findOneBy({
      id,
      kind: options.kind,
      instanceId,
    })
    if (!record) throw new AppError(404, "NOT_FOUND", "Ressource introuvable.")
    return { record }
  })

  app.post(options.path, { preHandler: write }, async (request, reply) => {
    const parsed = resourceRecordSchema.parse(request.body)
    const instanceId = requireActiveInstance(request)
    const now = new Date()
    const existingById = parsed.id
      ? await repository.findOneBy({ id: parsed.id })
      : null
    if (
      existingById &&
      (existingById.kind !== options.kind ||
        existingById.instanceId !== instanceId)
    ) {
      throw new AppError(
        409,
        "RESOURCE_ID_CONFLICT",
        "Cet identifiant de ressource est déjà utilisé.",
      )
    }
    const existing = parsed.id
      ? await repository.findOneBy({
          id: parsed.id,
          kind: options.kind,
          instanceId,
        })
      : null
    const versionedLayoutUpdate =
      options.kind === "layout" && parsed.version !== undefined
    if (
      versionedLayoutUpdate &&
      (!existing || existing.version !== parsed.version)
    ) {
      throw new AppError(
        409,
        "RESOURCE_VERSION_CONFLICT",
        "Ce layout a été modifié depuis son chargement. Rechargez-le ou enregistrez vos modifications sous une nouvelle copie.",
      )
    }
    const validatedData = options.validate
      ? await options.validate(parsed.data, request, instanceId)
      : parsed.data
    const data =
      options.kind === "layout"
        ? { ...validatedData, state: "draft" }
        : validatedData
    const legacyPublishedLayout =
      options.kind === "layout" &&
      existing?.data.state === "active" &&
      !existing.publishedData
        ? existing.data
        : null
    const legacyPublishedPlaylist =
      options.kind === "playlist" &&
      existing &&
      !existing.publishedData &&
      existing.data.state !== "draft"
        ? existing.data
        : null
    const record: ResourceEntity = {
      id: existing?.id || parsed.id || randomUUID(),
      instanceId,
      kind: options.kind,
      name: parsed.name,
      data,
      version: existing ? existing.version + 1 : 1,
      publishedData:
        existing?.publishedData ??
        legacyPublishedLayout ??
        legacyPublishedPlaylist,
      publishedName:
        existing?.publishedName ??
        (legacyPublishedLayout || legacyPublishedPlaylist
          ? existing?.name ?? null
          : null),
      publishedVersion:
        existing?.publishedVersion ??
        (legacyPublishedLayout || legacyPublishedPlaylist
          ? existing?.version ?? null
          : null),
      publishedAt:
        existing?.publishedAt ??
        (legacyPublishedLayout || legacyPublishedPlaylist
          ? existing?.updatedAt ?? null
          : null),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    }
    if (versionedLayoutUpdate && parsed.version !== undefined) {
      const result = await repository
        .createQueryBuilder()
        .update()
        .set({
          name: record.name,
          data: () => ":layoutData",
          version: record.version,
          publishedData: () => ":publishedData",
          publishedName: record.publishedName,
          publishedVersion: record.publishedVersion,
          publishedAt: record.publishedAt,
          updatedAt: record.updatedAt,
        })
        .where(
          "id = :id AND instanceId = :instanceId AND kind = :kind AND version = :expectedVersion",
          {
            id: record.id,
            instanceId,
            kind: options.kind,
            expectedVersion: parsed.version,
            layoutData: JSON.stringify(record.data),
            publishedData:
              record.publishedData === null
                ? null
                : JSON.stringify(record.publishedData),
          },
        )
        .execute()
      if (result.affected !== 1) {
        throw new AppError(
          409,
          "RESOURCE_VERSION_CONFLICT",
          "Ce layout a été modifié depuis son chargement. Rechargez-le ou enregistrez vos modifications sous une nouvelle copie.",
        )
      }
    } else {
      await repository.save(record)
    }
    app.realtime.publish(instanceId, options.kind)
    await audit(
      request,
      existing ? "update" : "create",
      options.kind,
      record.id,
      "success",
      { version: record.version },
    )
    return reply.code(existing ? 200 : 201).send({ record })
  })

  app.delete(`${options.path}/:id`, { preHandler: write }, async (request) => {
    const { id } = request.params as { id: string }
    const instanceId = requireActiveInstance(request)
    await app.db.transaction(async (manager) => {
      const transactionRepository = manager.getRepository(ResourceRecord)
      const record = await transactionRepository.findOneBy({
        id,
        kind: options.kind,
        instanceId,
      })
      if (!record) {
        throw new AppError(404, "NOT_FOUND", "Ressource introuvable.")
      }
      await options.beforeDelete?.(manager, record, instanceId)
      await transactionRepository.remove(record)
    })
    app.realtime.publish(instanceId, options.kind)
    await audit(request, "delete", options.kind, id, "success")
    return { removed: true }
  })
}
