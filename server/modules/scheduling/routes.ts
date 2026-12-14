import { randomUUID } from "node:crypto"
import type { FastifyInstance } from "fastify"
import { ILike } from "typeorm"
import { z } from "zod"
import {
  meetingSchema,
  paginationSchema,
  roomSchema,
} from "../../../packages/contracts/src/index.js"
import { ResourceRecord } from "../../db/entities.js"
import { audit } from "../../security/audit.js"
import {
  requireActiveInstance,
  requirePermission,
} from "../../security/auth.js"
import { AppError } from "../../security/errors.js"
import { expandMeetingOccurrences } from "./recurrence.js"

function dateInTimeZone(value: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value))
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  )
  return `${values.year}-${values.month}-${values.day}`
}

function isTodayInTimeZone(value: string, timeZone: string) {
  return (
    dateInTimeZone(value, timeZone) ===
    dateInTimeZone(new Date().toISOString(), timeZone)
  )
}

function roomRecord(
  input: ReturnType<typeof roomSchema.parse>,
  instanceId: string,
) {
  const now = new Date()
  return {
    id: input.id || randomUUID(),
    instanceId,
    kind: "room",
    name: input.name,
    data: {
      number: input.number,
      location: input.location,
      groupIds: input.groupIds,
    },
    version: 1,
    createdAt: now,
    updatedAt: now,
  }
}

export async function registerSchedulingRoutes(app: FastifyInstance) {
  const records = app.db.getRepository(ResourceRecord)
  const roomsRead = requirePermission("rooms:read")
  const roomsWrite = requirePermission("rooms:write")
  const meetingsRead = requirePermission("meetings:read")
  const meetingsWrite = requirePermission("meetings:write")

  app.get("/api/rooms", { preHandler: roomsRead }, async (request) => {
    const query = paginationSchema.parse(request.query || {})
    const instanceId = requireActiveInstance(request)
    const where = query.search
      ? {
          instanceId,
          kind: "room",
          name: ILike(`%${query.search.replace(/[%_]/g, "\\$&")}%`),
        }
      : { instanceId, kind: "room" }
    const [items, total] = await records.findAndCount({
      where,
      take: query.limit,
      skip: query.offset,
      order: { name: "ASC" },
    })
    return { records: items, meta: { ...query, total } }
  })

  app.post("/api/rooms", { preHandler: roomsWrite }, async (request, reply) => {
    const input = roomSchema.parse(request.body)
    const instanceId = requireActiveInstance(request)
    const existingById = input.id
      ? await records.findOneBy({ id: input.id })
      : null
    if (
      existingById &&
      (existingById.kind !== "room" || existingById.instanceId !== instanceId)
    ) {
      throw new AppError(
        409,
        "ROOM_ID_CONFLICT",
        "Cet identifiant de salle est déjà utilisé.",
      )
    }
    const rooms = await records.findBy({ kind: "room", instanceId })
    if (
      rooms.some(
        (room) => room.data.number === input.number && room.id !== input.id,
      )
    ) {
      throw new AppError(
        409,
        "ROOM_NUMBER_CONFLICT",
        "Ce numéro de salle est déjà utilisé.",
      )
    }
    const existing = input.id
      ? await records.findOneBy({
          id: input.id,
          kind: "room",
          instanceId,
        })
      : null
    const now = new Date()
    const record = {
      ...roomRecord(input, instanceId),
      id: existing?.id || input.id || randomUUID(),
      version: existing ? existing.version + 1 : 1,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    }
    await records.save(record)
    app.realtime.publish(instanceId, "calendar")
    await audit(
      request,
      existing ? "update" : "create",
      "room",
      record.id,
      "success",
    )
    return reply.code(existing ? 200 : 201).send({ record })
  })

  app.put("/api/rooms/:id", { preHandler: roomsWrite }, async (request) => {
    const { id } = request.params as { id: string }
    const instanceId = requireActiveInstance(request)
    const input = roomSchema.parse({ ...request.body as object, id })
    const existing = await records.findOneBy({ id, kind: "room", instanceId })
    if (!existing)
      throw new AppError(404, "ROOM_NOT_FOUND", "Salle introuvable.")
    const rooms = await records.findBy({ kind: "room", instanceId })
    if (
      rooms.some((room) => room.data.number === input.number && room.id !== id)
    ) {
      throw new AppError(
        409,
        "ROOM_NUMBER_CONFLICT",
        "Ce numéro de salle est déjà utilisé.",
      )
    }
    existing.name = input.name
    existing.data = {
      number: input.number,
      location: input.location,
      groupIds: input.groupIds,
    }
    existing.version += 1
    existing.updatedAt = new Date()
    await records.save(existing)
    app.realtime.publish(instanceId, "calendar")
    await audit(request, "update", "room", id, "success")
    return { record: existing }
  })

  app.delete("/api/rooms/:id", { preHandler: roomsWrite }, async (request) => {
    const { id } = request.params as { id: string }
    const instanceId = requireActiveInstance(request)
    const room = await records.findOneBy({ id, kind: "room", instanceId })
    if (!room) throw new AppError(404, "ROOM_NOT_FOUND", "Salle introuvable.")
    const meetings = await records.findBy({ kind: "meeting", instanceId })
    if (meetings.some((meeting) => meeting.data.roomId === id)) {
      throw new AppError(
        409,
        "ROOM_IN_USE",
        "Cette salle est utilisée par un événement.",
      )
    }
    await records.remove(room)
    app.realtime.publish(instanceId, "calendar")
    await audit(request, "delete", "room", id, "success")
    return { removed: true }
  })

  app.get("/api/meetings", { preHandler: meetingsRead }, async (request) => {
    const query = paginationSchema
      .extend({
        from: z.string().datetime().optional(),
        to: z.string().datetime().optional(),
        roomId: z.string().uuid().optional(),
        status: z.string().max(40).optional(),
      })
      .superRefine((value, context) => {
        if (Boolean(value.from) !== Boolean(value.to)) {
          context.addIssue({
            code: "custom",
            path: ["to"],
            message:
              "Les dates de début et de fin doivent être fournies ensemble.",
          })
        } else if (
          value.from &&
          value.to &&
          Date.parse(value.from) >= Date.parse(value.to)
        ) {
          context.addIssue({
            code: "custom",
            path: ["to"],
            message: "La fin de période doit être postérieure au début.",
          })
        }
      })
      .parse(request.query || {})
    const instanceId = requireActiveInstance(request)
    let items = await records.findBy({ kind: "meeting", instanceId })
    if (query.search)
      items = items.filter((item) =>
        item.name.toLowerCase().includes(query.search!.toLowerCase()),
      )
    if (query.roomId)
      items = items.filter((item) => item.data.roomId === query.roomId)
    if (query.from && query.to) {
      items = items.flatMap((item) =>
        expandMeetingOccurrences(item, { from: query.from!, to: query.to! }),
      )
    }
    if (query.status)
      items = items.filter((item) => item.data.status === query.status)
    items.sort(
      (a, b) =>
        Date.parse(String(a.data.startsAt)) -
        Date.parse(String(b.data.startsAt)),
    )
    const total = items.length
    return {
      records: items.slice(query.offset, query.offset + query.limit),
      meta: { limit: query.limit, offset: query.offset, total },
    }
  })

  app.post(
    "/api/meetings/preview",
    { preHandler: meetingsWrite },
    async (request) => {
      const input = meetingSchema.parse(request.body)
      const record = {
        id: input.id || randomUUID(),
        name: input.title,
        data: {
          ...input,
          status: input.status || "scheduled",
        },
      }
      const from = Date.parse(input.startsAt)
      const to = new Date(from + 5 * 366 * 24 * 60 * 60 * 1000).toISOString()
      return {
        records: expandMeetingOccurrences(record, {
          from: input.startsAt,
          to,
        }).slice(0, 10),
      }
    },
  )

  app.post(
    "/api/meetings/conflicts",
    { preHandler: meetingsWrite },
    async (request) => {
      const input = meetingSchema.parse(request.body)
      if (input.status === "cancelled") return { records: [] }
      const instanceId = requireActiveInstance(request)
      const from = input.startsAt
      const to = new Date(
        Date.parse(from) + 366 * 24 * 60 * 60 * 1000,
      ).toISOString()
      const candidate = {
        id: input.id || "meeting-candidate",
        name: input.title,
        data: {
          ...input,
          status: input.status || "scheduled",
        },
      }
      const proposed = expandMeetingOccurrences(candidate, { from, to })
      const meetings = await records.findBy({ kind: "meeting", instanceId })
      const existing = meetings
        .filter(
          (meeting) =>
            meeting.data.roomId === input.roomId &&
            meeting.id !== input.id &&
            meeting.data.status !== "cancelled",
        )
        .flatMap((meeting) => expandMeetingOccurrences(meeting, { from, to }))
      const conflicts = proposed.flatMap((next) =>
        existing
          .filter(
            (current) =>
              Date.parse(String(next.data.startsAt)) <
                Date.parse(String(current.data.endsAt)) &&
              Date.parse(String(next.data.endsAt)) >
                Date.parse(String(current.data.startsAt)),
          )
          .map((current) => ({
            id: current.id,
            occurrenceId: current.occurrenceId || current.id,
            title: String(current.data.title || current.name),
            startsAt: String(current.data.startsAt),
            endsAt: String(current.data.endsAt),
            proposedTitle: String(next.data.title || next.name),
            proposedStartsAt: String(next.data.startsAt),
            proposedEndsAt: String(next.data.endsAt),
          })),
      )
      conflicts.sort(
        (left, right) =>
          Date.parse(left.startsAt) - Date.parse(right.startsAt),
      )
      return { records: conflicts.slice(0, 50) }
    },
  )

  app.post(
    "/api/meetings/import",
    { preHandler: meetingsWrite },
    async (request, reply) => {
      const input = z
        .object({
          meetings: z.array(meetingSchema).min(1).max(250),
        })
        .parse(request.body)
      const instanceId = requireActiveInstance(request)
      const imported = await app.db.transaction(async (manager) => {
        const repository = manager.getRepository(ResourceRecord)
        const existing = await repository.findBy({
          kind: "meeting",
          instanceId,
        })
        const externalUids = new Set(
          existing
            .map((record) => record.data.externalUid)
            .filter((value): value is string => typeof value === "string"),
        )
        const toCreate = []
        let duplicates = 0
        for (const meeting of input.meetings) {
          if (!meeting.externalUid) {
            throw new AppError(
              400,
              "MEETING_IMPORT_UID_REQUIRED",
              "Chaque événement importé doit avoir un identifiant iCalendar.",
            )
          }
          if (
            !(await repository.exist({
              where: {
                id: meeting.roomId,
                kind: "room",
                instanceId,
              },
            }))
          ) {
            throw new AppError(
              400,
              "ROOM_INVALID",
              "La salle sélectionnée n’existe pas.",
            )
          }
          if (externalUids.has(meeting.externalUid)) {
            duplicates += 1
            continue
          }
          externalUids.add(meeting.externalUid)
          const now = new Date()
          toCreate.push({
            id: randomUUID(),
            instanceId,
            kind: "meeting",
            name: meeting.title,
            data: {
              title: meeting.title,
              roomId: meeting.roomId,
              startsAt: meeting.startsAt,
              endsAt: meeting.endsAt,
              timeZone: meeting.timeZone,
              status: meeting.status || "scheduled",
              organizerNoShow: false,
              displayOnScreens: meeting.displayOnScreens ?? true,
              externalUid: meeting.externalUid,
              ...(meeting.recurrence
                ? { recurrence: meeting.recurrence }
                : {}),
              ...(meeting.occurrenceOverrides
                ? { occurrenceOverrides: meeting.occurrenceOverrides }
                : {}),
            },
            version: 1,
            createdAt: now,
            updatedAt: now,
          })
        }
        if (toCreate.length) await repository.save(toCreate)
        return { imported: toCreate.length, duplicates }
      })
      if (imported.imported) {
        app.realtime.publish(instanceId, "calendar")
        await audit(
          request,
          "import",
          "meeting",
          null,
          "success",
          imported,
        )
      }
      return reply.code(200).send(imported)
    },
  )

  app.post(
    "/api/meetings",
    { preHandler: meetingsWrite },
    async (request, reply) => {
      const input = meetingSchema.parse(request.body)
      const instanceId = requireActiveInstance(request)
      const existingById = input.id
        ? await records.findOneBy({ id: input.id })
        : null
      if (
        existingById &&
        (existingById.kind !== "meeting" ||
          existingById.instanceId !== instanceId)
      ) {
        throw new AppError(
          409,
          "MEETING_ID_CONFLICT",
          "Cet identifiant d’événement est déjà utilisé.",
        )
      }
      if (
        !(await records.exist({
          where: { id: input.roomId, kind: "room", instanceId },
        }))
      ) {
        throw new AppError(
          400,
          "ROOM_INVALID",
          "La salle sélectionnée n’existe pas.",
        )
      }
      if (
        input.layoutId &&
        !(await records.exist({
          where: { id: input.layoutId, kind: "layout", instanceId },
        }))
      ) {
        throw new AppError(
          400,
          "LAYOUT_INVALID",
          "Le layout sélectionné n’existe pas.",
        )
      }
      const existing = input.id
        ? await records.findOneBy({
            id: input.id,
            kind: "meeting",
            instanceId,
          })
        : null
      if (
        input.organizerNoShow === true &&
        !input.recurrence &&
        existing?.data.organizerNoShow !== true &&
        !isTodayInTimeZone(input.startsAt, input.timeZone)
      ) {
        throw new AppError(
          400,
          "NO_SHOW_NOT_TODAY",
          "L’absence de l’organisateur ne peut être marquée que le jour de l’événement.",
        )
      }
      const existingOverrides = Array.isArray(
        existing?.data.occurrenceOverrides,
      )
        ? existing.data.occurrenceOverrides
        : []
      for (const override of input.occurrenceOverrides ?? []) {
        const previouslyMarked = existingOverrides.some(
          (existingOverride) =>
            typeof existingOverride === "object" &&
            existingOverride !== null &&
            "occurrenceStartsAt" in existingOverride &&
            existingOverride.occurrenceStartsAt ===
              override.occurrenceStartsAt &&
            "organizerNoShow" in existingOverride &&
            existingOverride.organizerNoShow === true,
        )
        if (
          override.organizerNoShow === true &&
          !previouslyMarked &&
          dateInTimeZone(override.occurrenceStartsAt, input.timeZone) !==
            dateInTimeZone(new Date().toISOString(), input.timeZone)
        ) {
          throw new AppError(
            400,
            "NO_SHOW_NOT_TODAY",
            "L’absence de l’organisateur ne peut être marquée que le jour de l’événement.",
          )
        }
      }
      const submitted = {
        title: input.title,
        roomId: input.roomId,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        timeZone: input.timeZone,
        status: input.status,
        organizerNoShow: input.recurrence
          ? false
          : (input.organizerNoShow ?? existing?.data.organizerNoShow === true),
        displayOnScreens:
          input.displayOnScreens ?? existing?.data.displayOnScreens !== false,
        ...(input.layoutId ? { layoutId: input.layoutId } : {}),
        ...(input.externalUid || typeof existing?.data.externalUid === "string"
          ? {
              externalUid:
                input.externalUid || String(existing?.data.externalUid),
            }
          : {}),
        ...(input.recurrence ? { recurrence: input.recurrence } : {}),
        ...(input.recurrence
          ? {
              occurrenceOverrides:
                input.occurrenceOverrides ?? existingOverrides,
            }
          : {}),
      }
      const throwVersionConflict = (
        code: string,
        message: string,
        current: {
          id: string
          data: Record<string, unknown>
          name: string
          version: number
        },
      ): never => {
        throw new AppError(409, code, message, undefined, {
          current: {
            id: current.id,
            ...current.data,
            title: current.name,
            version: current.version,
          },
          submitted,
        })
      }
      if (existing && input.expectedVersion === undefined) {
        throwVersionConflict(
          "MEETING_VERSION_REQUIRED",
          "Rechargez l’événement avant de le modifier.",
          existing,
        )
      }
      if (existing && existing.version !== input.expectedVersion) {
        throwVersionConflict(
          "MEETING_VERSION_CONFLICT",
          "Cet événement a été modifié depuis son chargement.",
          existing,
        )
      }
      const now = new Date()
      const data = submitted
      if (existing) {
        const result = await records
          .createQueryBuilder()
          .update(ResourceRecord)
          .set({
            name: input.title,
            data,
            version: existing.version + 1,
            updatedAt: now,
          })
          .where(
            "id = :id AND kind = :kind AND instanceId = :instanceId AND version = :version",
            {
              id: existing.id,
              kind: "meeting",
              instanceId,
              version: input.expectedVersion,
            },
          )
          .execute()
        if (!result.affected) {
          const current = await records.findOneBy({
            id: existing.id,
            kind: "meeting",
            instanceId,
          })
          if (current) {
            throwVersionConflict(
              "MEETING_VERSION_CONFLICT",
              "Cet événement a été modifié depuis son chargement.",
              current,
            )
          }
          throw new AppError(404, "MEETING_NOT_FOUND", "Événement introuvable.")
        }
      } else {
        const record = {
          id: input.id || randomUUID(),
          instanceId,
          kind: "meeting",
          name: input.title,
          data,
          version: 1,
          createdAt: now,
          updatedAt: now,
        }
        await records.save(record)
        app.realtime.publish(instanceId, "calendar")
        await audit(request, "create", "meeting", record.id, "success")
        return reply.code(201).send({ record })
      }
      const record = await records.findOneBy({
        id: existing.id,
        kind: "meeting",
        instanceId,
      })
      if (!record)
        throw new AppError(404, "MEETING_NOT_FOUND", "Événement introuvable.")
      app.realtime.publish(instanceId, "calendar")
      await audit(request, "update", "meeting", record.id, "success")
      return reply.code(200).send({ record })
    },
  )

  app.delete(
    "/api/meetings/:id",
    { preHandler: meetingsWrite },
    async (request) => {
      const { id } = request.params as { id: string }
      const instanceId = requireActiveInstance(request)
      const record = await records.findOneBy({
        id,
        kind: "meeting",
        instanceId,
      })
      if (!record)
        throw new AppError(404, "MEETING_NOT_FOUND", "Événement introuvable.")
      await records.remove(record)
      app.realtime.publish(instanceId, "calendar")
      await audit(request, "delete", "meeting", id, "success")
      return { removed: true }
    },
  )

  app.get(
    "/api/metrics/rooms/usage",
    { preHandler: meetingsRead },
    async (request) => {
      const query = paginationSchema
        .extend({
          from: z.string().datetime().optional(),
          to: z.string().datetime().optional(),
          roomId: z.string().uuid().optional(),
        })
        .superRefine((value, context) => {
          if (Boolean(value.from) !== Boolean(value.to)) {
            context.addIssue({
              code: "custom",
              path: ["to"],
              message:
                "Les dates de début et de fin doivent être fournies ensemble.",
            })
          }
          if (
            value.from &&
            value.to &&
            Date.parse(value.from) >= Date.parse(value.to)
          ) {
            context.addIssue({
              code: "custom",
              path: ["to"],
              message: "La fin de période doit être postérieure au début.",
            })
          }
        })
        .parse(request.query || {})
      const instanceId = requireActiveInstance(request)
      const [rooms, meetings] = await Promise.all([
        records.findBy({ kind: "room", instanceId }),
        records.findBy({ kind: "meeting", instanceId }),
      ])
      const search = query.search?.toLocaleLowerCase()
      const selectedRooms = rooms.filter((room) => {
        if (query.roomId && room.id !== query.roomId) return false
        if (!search) return true
        return [room.name, room.data.number, room.data.location].some((value) =>
          String(value || "")
            .toLocaleLowerCase()
            .includes(search),
        )
      })
      const usage = new Map(
        selectedRooms.map((room) => [
          room.id,
          {
            roomId: room.id,
            roomName: room.name,
            roomNumber: String(room.data.number || ""),
            roomLocation: String(room.data.location || ""),
            eventCount: 0,
            occupancyEventCount: 0,
            durationMinutes: 0,
            events: [] as Array<Record<string, unknown>>,
          },
        ]),
      )
      const meetingsInRange =
        query.from && query.to
          ? meetings.flatMap((meeting) =>
              expandMeetingOccurrences(meeting, {
                from: query.from!,
                to: query.to!,
              }),
            )
          : meetings
      for (const meeting of meetingsInRange) {
        const roomId = String(meeting.data.roomId)
        const current = usage.get(roomId)
        if (!current) continue
        const startsAt = Date.parse(String(meeting.data.startsAt))
        const endsAt = Date.parse(String(meeting.data.endsAt))
        if (
          !Number.isFinite(startsAt) ||
          !Number.isFinite(endsAt) ||
          startsAt >= endsAt
        ) {
          continue
        }
        const clippedStart = Math.max(
          startsAt,
          query.from ? Date.parse(query.from) : startsAt,
        )
        const clippedEnd = Math.min(
          endsAt,
          query.to ? Date.parse(query.to) : endsAt,
        )
        if (clippedStart >= clippedEnd) continue
        current.eventCount += 1
        const status =
          typeof meeting.data.status === "string"
            ? meeting.data.status
            : "scheduled"
        const organizerNoShow = meeting.data.organizerNoShow === true
        const isRecurringSeries = Boolean(meeting.data.recurrence)
        current.events.push({
          id: meeting.id,
          occurrenceId:
            "occurrenceId" in meeting
              ? meeting.occurrenceId || meeting.id
              : meeting.id,
          title: String(meeting.data.title || meeting.name),
          startsAt: String(meeting.data.startsAt),
          endsAt: String(meeting.data.endsAt),
          status,
          organizerNoShow,
          isRecurringSeries,
        })
        if (status !== "cancelled" && !organizerNoShow) {
          current.occupancyEventCount += 1
          current.durationMinutes += (clippedEnd - clippedStart) / 60_000
        }
      }
      const result = [...usage.values()].sort((left, right) =>
        left.roomName.localeCompare(right.roomName),
      )
      for (const room of result) {
        room.events.sort(
          (left, right) =>
            Date.parse(String(left.startsAt)) -
            Date.parse(String(right.startsAt)),
        )
      }
      const summary = result.reduce(
        (total, room) => ({
          roomCount: total.roomCount + 1,
          eventCount: total.eventCount + room.eventCount,
          occupancyEventCount:
            total.occupancyEventCount + room.occupancyEventCount,
          durationMinutes: total.durationMinutes + room.durationMinutes,
        }),
        {
          roomCount: 0,
          eventCount: 0,
          occupancyEventCount: 0,
          durationMinutes: 0,
        },
      )
      return {
        records: result.slice(query.offset, query.offset + query.limit),
        meta: {
          limit: query.limit,
          offset: query.offset,
          total: result.length,
        },
        summary,
      }
    },
  )
}
