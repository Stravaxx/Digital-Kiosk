import type { FastifyInstance, FastifyRequest } from "fastify"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import type { EntityManager } from "typeorm"
import {
  Asset,
  ResourceRecord,
  type ResourceEntity,
} from "../../db/entities.js"
import { instanceResourceId } from "../../db/instances.js"
import { audit } from "../../security/audit.js"
import {
  requireActiveInstance,
  requirePermission,
} from "../../security/auth.js"
import { AppError } from "../../security/errors.js"
import {
  announcementDataSchema,
  idSchema,
  layoutDataSchema,
  newsDataSchema,
  playlistDataSchema,
  permissionSchema,
  resourceRecordSchema,
} from "../../../packages/contracts/src/index.js"
import { listResources, pageQuery, registerResourceRoutes } from "../shared.js"

const groupDataSchema = z.object({
  description: z.string().trim().max(500).default(""),
  permissions: z.array(permissionSchema).default([]),
})

const contentReplacementSchema = z.object({
  message: z.string().trim().max(2000),
  sourceType: z.enum(["media", "playlist"]),
  sourceId: idSchema,
})

const retiredLayoutCleanupRequestSchema = z
  .object({
    layouts: z
      .array(
        z.object({
          id: idSchema,
          version: z.number().int().min(1),
        }),
      )
      .min(1),
    screens: z.array(
      z.object({
        id: idSchema,
        version: z.number().int().min(1),
      }),
    ),
  })
  .superRefine(({ layouts }, context) => {
    if (new Set(layouts.map((layout) => layout.id)).size !== layouts.length) {
      context.addIssue({
        code: "custom",
        path: ["layouts"],
        message: "Chaque layout ne peut apparaître qu’une seule fois.",
      })
    }
  })
  .superRefine(({ screens }, context) => {
    if (new Set(screens.map((screen) => screen.id)).size !== screens.length) {
      context.addIssue({
        code: "custom",
        path: ["screens"],
        message: "Chaque écran ne peut apparaître qu’une seule fois.",
      })
    }
  })

const retiredCatalogueCompositions = new Set([
  "welcome",
  "calendar-information-media",
  "today-schedule",
  "next-event",
  "news",
  "wayfinding",
  "minimal-wayfinding",
])

type RetiredLayoutSummaryItem = {
  id: string
  name: string
  version: number
  screenNames: string[]
}

type RetiredScreenSummaryItem = {
  id: string
  name: string
  version: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function isRetainedLayout(layout: ResourceEntity) {
  const widgets = Array.isArray(layout.data.widgets)
    ? layout.data.widgets.filter(isRecord)
    : []
  const compositions = widgets.map((widget) =>
    isRecord(widget.config) &&
    typeof widget.config.layoutComposition === "string"
      ? widget.config.layoutComposition
      : null,
  )

  if (compositions.some((composition) => retiredCatalogueCompositions.has(composition ?? ""))) {
    return false
  }
  if (
    compositions.includes("room-calendar") ||
    compositions.includes("dynamic-events")
  ) {
    return true
  }
  if (layout.data.screenComposition === "media-only") {
    const [widget] = widgets
    return (
      widgets.length === 1 &&
      widget?.type === "media" &&
      widget.x === 0 &&
      widget.y === 0 &&
      widget.width === 100 &&
      widget.height === 100
    )
  }
  if (widgets.length !== 1 || widgets[0]?.type !== "calendar") return false
  const config = isRecord(widgets[0].config) ? widgets[0].config : {}
  return (
    config.displayMode === undefined ||
    config.displayMode === "room-schedule" ||
    config.displayMode === "dynamic-events"
  )
}

async function getRetiredLayoutSummary(
  manager: Pick<EntityManager, "getRepository">,
  instanceId: string,
) {
  const [records, screens] = await Promise.all([
    manager.getRepository(ResourceRecord).findBy({
      instanceId,
      kind: "layout",
    }),
    manager.getRepository(ResourceRecord).findBy({
      instanceId,
      kind: "screen",
    }),
  ])
  const retired = records.filter((record) => !isRetainedLayout(record))
  const layouts: RetiredLayoutSummaryItem[] = retired
    .map((layout) => ({
      id: layout.id,
      name: layout.name,
      version: layout.version,
      screenNames: screens
        .filter(
          (screen) =>
            screen.data.layoutId === layout.id ||
            screen.data.currentLayoutId === layout.id,
        )
        .map((screen) => screen.name)
        .sort((left, right) => left.localeCompare(right)),
    }))
    .sort((left, right) => left.name.localeCompare(right.name))
  const retiredIds = new Set(retired.map((layout) => layout.id))
  const assignedScreens: RetiredScreenSummaryItem[] = screens
    .filter(
      (screen) =>
        retiredIds.has(
          typeof screen.data.layoutId === "string" ? screen.data.layoutId : "",
        ) ||
        retiredIds.has(
          typeof screen.data.currentLayoutId === "string"
            ? screen.data.currentLayoutId
            : "",
        ),
    )
    .map(({ id, name, version }) => ({ id, name, version }))
    .sort((left, right) => left.name.localeCompare(right.name))

  return {
    layouts,
    layoutCount: layouts.length,
    screens: assignedScreens,
    screenCount: assignedScreens.length,
  }
}

export async function registerContentRoutes(app: FastifyInstance) {
  registerResourceRoutes(app, {
    path: "/api/layouts",
    kind: "layout",
    permission: "layouts",
    validate: (data) => layoutDataSchema.parse(data),
    beforeDelete: async (manager, layout, instanceId) => {
      const screens = manager.getRepository(ResourceRecord)
      const assignedScreens = await screens.findBy({
        instanceId,
        kind: "screen",
      })
      const now = new Date()
      const detachedScreens = assignedScreens
        .filter((screen) => screen.data.layoutId === layout.id)
        .map((screen) => ({
          ...screen,
          data: {
            ...screen.data,
            layoutId: null,
            currentLayoutId: null,
          },
          version: screen.version + 1,
          updatedAt: now,
        }))
      if (detachedScreens.length) await screens.save(detachedScreens)
    },
  })
  app.get(
    "/api/layouts/cleanup/retired",
    { preHandler: requirePermission("layouts:read") },
    async (request) => {
      const instanceId = requireActiveInstance(request)
      return getRetiredLayoutSummary(app.db, instanceId)
    },
  )
  app.post(
    "/api/layouts/cleanup/retired",
    { preHandler: requirePermission("layouts:write") },
    async (request) => {
      const input = retiredLayoutCleanupRequestSchema.parse(request.body)
      const instanceId = requireActiveInstance(request)
      return app.db.transaction(async (manager) => {
        const summary = await getRetiredLayoutSummary(manager, instanceId)
        const expectedVersions = new Map(
          input.layouts.map((layout) => [layout.id, layout.version]),
        )
        if (
          summary.layouts.length !== expectedVersions.size ||
          summary.layouts.some(
            (layout) => expectedVersions.get(layout.id) !== layout.version,
          )
        ) {
          throw new AppError(
            409,
            "RETIRED_LAYOUTS_CHANGED",
            "Les layouts à nettoyer ont changé depuis l’aperçu. Rechargez la liste avant de confirmer.",
          )
        }
        const expectedScreenVersions = new Map(
          input.screens.map((screen) => [screen.id, screen.version]),
        )
        if (
          summary.screens.length !== expectedScreenVersions.size ||
          summary.screens.some(
            (screen) => expectedScreenVersions.get(screen.id) !== screen.version,
          )
        ) {
          throw new AppError(
            409,
            "RETIRED_LAYOUTS_CHANGED",
            "Les affectations d’écran ont changé depuis l’aperçu. Rechargez la liste avant de confirmer.",
          )
        }

        const retiredIds = new Set(summary.layouts.map((layout) => layout.id))
        const screens = manager.getRepository(ResourceRecord)
        const assignedScreens = await screens.findBy({
          instanceId,
          kind: "screen",
        })
        const now = new Date()
        const detachedScreens = assignedScreens.flatMap((screen) => {
          const layoutIdIsRetired = retiredIds.has(
            typeof screen.data.layoutId === "string"
              ? screen.data.layoutId
              : "",
          )
          const currentLayoutIdIsRetired = retiredIds.has(
            typeof screen.data.currentLayoutId === "string"
              ? screen.data.currentLayoutId
              : "",
          )
          if (!layoutIdIsRetired && !currentLayoutIdIsRetired) return []
          return [
            {
              ...screen,
              data: {
                ...screen.data,
                ...(layoutIdIsRetired ? { layoutId: null } : {}),
                ...(currentLayoutIdIsRetired
                  ? { currentLayoutId: null }
                  : {}),
              },
              version: screen.version + 1,
              updatedAt: now,
            },
          ]
        })
        if (detachedScreens.length) await screens.save(detachedScreens)

        const retiredRecords = await manager
          .getRepository(ResourceRecord)
          .findBy({ instanceId, kind: "layout" })
        const recordsToRemove = retiredRecords.filter(
          (record) => retiredIds.has(record.id),
        )
        const removedIds = recordsToRemove.map((record) => record.id)
        await manager.getRepository(ResourceRecord).remove(recordsToRemove)
        for (const layout of summary.layouts) {
          await audit(
            request,
            "delete",
            "layout",
            layout.id,
            "success",
            {
              reason: "retired-layout-cleanup",
              screenCount: layout.screenNames.length,
            },
            manager,
          )
        }
        return {
          removedIds,
          removedCount: removedIds.length,
          unassignedScreenCount: detachedScreens.length,
        }
      })
    },
  )
  registerResourceRoutes(app, {
    path: "/api/playlists",
    kind: "playlist",
    permission: "playlists",
    validate: async (data, _request, instanceId) => {
      const playlist = playlistDataSchema.parse(data)
      await validateContentTargets(
        playlist.screenIds,
        playlist.groupIds,
        instanceId,
        "PLAYLIST",
      )
      return playlist
    },
  })
  registerResourceRoutes(app, {
    path: "/api/news",
    kind: "news",
    permission: "assets",
    validate: (data) => newsDataSchema.parse(data),
  })
  registerResourceRoutes(app, {
    path: "/api/templates",
    kind: "template",
    permission: "layouts",
    validate: (data) => {
      const { state: _state, ...templateData } = layoutDataSchema.parse(data)
      return templateData
    },
  })
  registerResourceRoutes(app, {
    path: "/api/auth/groups",
    kind: "group",
    permission: "security",
    validate: (data) => groupDataSchema.parse(data),
  })

  const announcements = app.db.getRepository(ResourceRecord)
  const announcementRead = requirePermission("assets:read")
  const announcementWrite = requirePermission("assets:write")

  async function validateContentTargets(
    screenIds: string[],
    groupIds: string[],
    instanceId: string,
    resourceType: "ANNOUNCEMENT" | "PLAYLIST" = "ANNOUNCEMENT",
  ) {
    const [screens, groups] = await Promise.all([
      announcements.findBy({ kind: "screen", instanceId }),
      announcements.findBy({ kind: "group", instanceId }),
    ])
    const screenIdsInInstance = new Set(screens.map((screen) => screen.id))
    const groupIdsInInstance = new Set(groups.map((group) => group.id))
    if (screenIds.some((screenId) => !screenIdsInInstance.has(screenId))) {
      throw new AppError(
        400,
        `${resourceType}_SCREEN_INVALID`,
        "Un ou plusieurs écrans ciblés sont introuvables dans cette instance.",
      )
    }
    if (groupIds.some((groupId) => !groupIdsInInstance.has(groupId))) {
      throw new AppError(
        400,
        `${resourceType}_GROUP_INVALID`,
        "Un ou plusieurs groupes ciblés sont introuvables dans cette instance.",
      )
    }
  }

  async function saveAnnouncement(
    request: FastifyRequest,
    input: unknown,
    pathId?: string,
  ) {
    const parsed = resourceRecordSchema.parse(input)
    if (pathId && parsed.id && parsed.id !== pathId) {
      throw new AppError(
        400,
        "ANNOUNCEMENT_ID_MISMATCH",
        "L’identifiant de l’annonce ne correspond pas à la route.",
      )
    }
    const data = announcementDataSchema.parse(parsed.data)
    const instanceId = requireActiveInstance(request)
    await validateContentTargets(data.screenIds, data.groupIds, instanceId)
    const id = pathId || parsed.id
    const existing = id
      ? await announcements.findOneBy({
          id,
          kind: "announcement",
          instanceId,
        })
      : null
    if (id && !existing) {
      const conflicting = await announcements.findOneBy({ id })
      if (conflicting) {
        throw new AppError(
          409,
          "RESOURCE_ID_CONFLICT",
          "Cet identifiant de ressource est déjà utilisé.",
        )
      }
      if (pathId || parsed.id) {
        throw new AppError(404, "NOT_FOUND", "Annonce introuvable.")
      }
    }
    if (parsed.version !== undefined && parsed.version !== existing?.version) {
      throw new AppError(
        409,
        "RESOURCE_VERSION_CONFLICT",
        "Cette annonce a été modifiée depuis son chargement. Rechargez-la avant de réessayer.",
      )
    }
    const now = new Date()
    const version = (existing?.version || 0) + 1
    const record = await announcements.save({
      id: existing?.id || id || randomUUID(),
      instanceId,
      kind: "announcement",
      name: data.title,
      data,
      version,
      publishedData: data.enabled ? data : null,
      publishedName: data.enabled ? data.title : null,
      publishedVersion: data.enabled ? version : null,
      publishedAt: data.enabled ? now : null,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    })
    app.realtime.publish(instanceId, "announcement")
    await audit(
      request,
      existing ? "update" : "create",
      "announcement",
      record.id,
      "success",
      { version: record.version },
    )
    return { record }
  }

  app.get("/api/announcements", { preHandler: announcementRead }, (request) =>
    listResources(
      app,
      "announcement",
      pageQuery(request),
      requireActiveInstance(request),
    ),
  )

  app.post(
    "/api/announcements",
    { preHandler: announcementWrite },
    async (request, reply) => {
      const result = await saveAnnouncement(request, request.body)
      const status = result.record.version === 1 ? 201 : 200
      return reply.code(status).send(result)
    },
  )

  app.post(
    "/api/announcements/:id",
    { preHandler: announcementWrite },
    async (request) => {
      const { id } = z.object({ id: idSchema }).parse(request.params)
      return saveAnnouncement(request, request.body, id)
    },
  )

  app.delete(
    "/api/announcements/:id",
    { preHandler: announcementWrite },
    async (request) => {
      const { id } = z.object({ id: idSchema }).parse(request.params)
      const instanceId = requireActiveInstance(request)
      const record = await announcements.findOneBy({
        id,
        kind: "announcement",
        instanceId,
      })
      if (!record) throw new AppError(404, "NOT_FOUND", "Annonce introuvable.")
      await announcements.remove(record)
      app.realtime.publish(instanceId, "announcement")
      await audit(request, "delete", "announcement", id, "success")
      return { removed: true }
    },
  )

  app.post(
    "/api/announcements/:id/publish",
    { preHandler: announcementWrite },
    async (request) => {
      const { id } = z.object({ id: idSchema }).parse(request.params)
      const instanceId = requireActiveInstance(request)
      const record = await announcements.findOneBy({
        id,
        kind: "announcement",
        instanceId,
      })
      if (!record) throw new AppError(404, "NOT_FOUND", "Annonce introuvable.")
      const data = announcementDataSchema.parse(record.data)
      await validateContentTargets(data.screenIds, data.groupIds, instanceId)
      const now = new Date()
      record.data = { ...data, enabled: true }
      record.version += 1
      record.publishedData = record.data
      record.publishedName = record.name
      record.publishedVersion = record.version
      record.publishedAt = now
      record.updatedAt = now
      const published = await announcements.save(record)
      app.realtime.publish(instanceId, "announcement")
      await audit(request, "publish", "announcement", id, "success", {
        version: record.version,
        screenCount: data.screenIds.length,
      })
      return { record: published }
    },
  )

  app.post(
    "/api/announcements/:id/unpublish",
    { preHandler: announcementWrite },
    async (request) => {
      const { id } = z.object({ id: idSchema }).parse(request.params)
      const instanceId = requireActiveInstance(request)
      const record = await announcements.findOneBy({
        id,
        kind: "announcement",
        instanceId,
      })
      if (!record) throw new AppError(404, "NOT_FOUND", "Annonce introuvable.")
      const data = announcementDataSchema.parse(record.data)
      record.data = { ...data, enabled: false }
      record.version += 1
      record.publishedData = null
      record.publishedName = null
      record.publishedVersion = null
      record.publishedAt = null
      record.updatedAt = new Date()
      const unpublished = await announcements.save(record)
      app.realtime.publish(instanceId, "announcement")
      await audit(request, "unpublish", "announcement", id, "success")
      return { record: unpublished }
    },
  )

  app.get(
    "/api/content/replacement",
    { preHandler: requirePermission("assets:read") },
    async (request) => {
      const instanceId = requireActiveInstance(request)
      const record = await app.db.getRepository(ResourceRecord).findOneBy({
        id: instanceResourceId(instanceId, "content.replacement"),
        kind: "setting",
        instanceId,
      })
      return {
        record: {
          message:
            typeof record?.data.message === "string" ? record.data.message : "",
          sourceType:
            record?.data.sourceType === "playlist" ? "playlist" : "media",
          sourceId:
            typeof record?.data.sourceId === "string" ? record.data.sourceId : "",
          publishedAt:
            typeof record?.data.publishedAt === "string"
              ? record.data.publishedAt
              : null,
        },
      }
    },
  )

  app.post(
    "/api/content/replacement/publish",
    { preHandler: requirePermission("assets:write") },
    async (request) => {
      const input = contentReplacementSchema.parse(request.body)
      const instanceId = requireActiveInstance(request)
      if (input.sourceType === "media") {
        const asset = await app.db.getRepository(Asset).findOneBy({
          id: input.sourceId,
          instanceId,
        })
        if (!asset) {
          throw new AppError(404, "ASSET_NOT_FOUND", "Média introuvable.")
        }
      } else {
        const playlist = await app.db.getRepository(ResourceRecord).findOneBy({
          id: input.sourceId,
          kind: "playlist",
          instanceId,
        })
        if (!playlist) {
          throw new AppError(
            404,
            "PLAYLIST_NOT_FOUND",
            "Playlist introuvable.",
          )
        }
        if (!playlist.publishedData && playlist.data.state === "draft") {
          throw new AppError(
            409,
            "PLAYLIST_NOT_PUBLISHED",
            "Publiez la playlist avant de l’utiliser dans le contenu de diffusion.",
          )
        }
      }

      const id = instanceResourceId(instanceId, "content.replacement")
      const repository = app.db.getRepository(ResourceRecord)
      const existing = await repository.findOneBy({
        id,
        kind: "setting",
        instanceId,
      })
      app.realtime.publish(instanceId, "content-replacement")
      const now = new Date()
      const record = await repository.save({
        id,
        instanceId,
        kind: "setting",
        name: "Contenu de diffusion",
        data: {
          ...input,
          publishedAt: now.toISOString(),
        },
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      })
      app.realtime.publish(instanceId, "content-replacement")
      await audit(request, "publish", "content-replacement", id, "success", {
        sourceType: input.sourceType,
        sourceId: input.sourceId,
      })
      return {
        record: {
          ...input,
          publishedAt: now.toISOString(),
        },
      }
    },
  )

  app.post(
    "/api/content/replacement/unpublish",
    { preHandler: requirePermission("assets:write") },
    async (request) => {
      const instanceId = requireActiveInstance(request)
      const id = instanceResourceId(instanceId, "content.replacement")
      const result = await app.db.getRepository(ResourceRecord).delete({
        id,
        kind: "setting",
        instanceId,
      })
      await audit(request, "unpublish", "content-replacement", id, "success", {
        existed: (result.affected ?? 0) > 0,
      })
      return { cleared: true }
    },
  )

  app.post(
    "/api/layouts/:id/publish",
    { preHandler: requirePermission("layouts:write") },
    async (request) => {
      const { id } = z.object({ id: idSchema }).parse(request.params)
      const instanceId = requireActiveInstance(request)
      const repository = app.db.getRepository(ResourceRecord)
      const layout = await repository.findOneBy({
        id,
        kind: "layout",
        instanceId,
      })
      if (!layout) {
        throw new AppError(404, "LAYOUT_NOT_FOUND", "Layout introuvable.")
      }

      const publishedData = {
        ...layoutDataSchema.parse(layout.data),
        state: "active" as const,
      }
      const now = new Date()
      const published: ResourceEntity = {
        ...layout,
        publishedData,
        publishedName: layout.name,
        publishedVersion: layout.version,
        publishedAt: now,
        updatedAt: now,
      }
      await repository.update(
        { id, kind: "layout", instanceId },
        {
          publishedData,
          publishedName: layout.name,
          publishedVersion: layout.version,
          publishedAt: now,
          updatedAt: now,
        },
      )
      app.realtime.publish(instanceId, "layout")
      await audit(request, "publish", "layout", id, "success", {
        draftVersion: layout.version,
      })
      return { record: published }
    },
  )

  app.post(
    "/api/playlists/:id/publish",
    { preHandler: requirePermission("playlists:write") },
    async (request) => {
      const { id } = z.object({ id: idSchema }).parse(request.params)
      const instanceId = requireActiveInstance(request)
      const playlist = await announcements.findOneBy({
        id,
        kind: "playlist",
        instanceId,
      })
      if (!playlist) {
        throw new AppError(404, "PLAYLIST_NOT_FOUND", "Playlist introuvable.")
      }
      const publishedData = playlistDataSchema.parse(playlist.data)
      publishedData.state = "published"
      const now = new Date()
      await announcements.update(
        { id, kind: "playlist", instanceId },
        {
          publishedData,
          publishedName: playlist.name,
          publishedVersion: playlist.version,
          publishedAt: now,
          updatedAt: now,
        },
      )
      app.realtime.publish(instanceId, "playlist")
      await audit(request, "publish", "playlist", id, "success", {
        draftVersion: playlist.version,
      })
      return {
        record: {
          ...playlist,
          publishedData,
          publishedName: playlist.name,
          publishedVersion: playlist.version,
          publishedAt: now,
          updatedAt: now,
        },
      }
    },
  )

  app.post(
    "/api/playlists/:id/unpublish",
    { preHandler: requirePermission("playlists:write") },
    async (request) => {
      const { id } = z.object({ id: idSchema }).parse(request.params)
      const instanceId = requireActiveInstance(request)
      const playlist = await announcements.findOneBy({
        id,
        kind: "playlist",
        instanceId,
      })
      if (!playlist) {
        throw new AppError(404, "PLAYLIST_NOT_FOUND", "Playlist introuvable.")
      }
      const now = new Date()
      await announcements.update(
        { id, kind: "playlist", instanceId },
        {
          data: { ...playlist.data, state: "draft" },
          publishedData: null,
          publishedName: null,
          publishedVersion: null,
          publishedAt: null,
          updatedAt: now,
        },
      )
      app.realtime.publish(instanceId, "playlist")
      await audit(request, "unpublish", "playlist", id, "success")
      return {
        record: {
          ...playlist,
          data: { ...playlist.data, state: "draft" },
          publishedData: null,
          publishedName: null,
          publishedVersion: null,
          publishedAt: null,
          updatedAt: now,
        },
      }
    },
  )
}
