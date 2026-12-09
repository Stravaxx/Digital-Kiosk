import { createHash } from "node:crypto"
import { constants, createReadStream, existsSync } from "node:fs"
import { copyFile, mkdir, realpath, rm, stat } from "node:fs/promises"
import { basename, dirname, extname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import Database from "better-sqlite3"
import { fileTypeFromFile } from "file-type"
import type { DataSource } from "typeorm"
import { loadConfig } from "../config.js"
import { createDataSource } from "./data-source.js"
import {
  Asset,
  ResourceRecord,
  User,
  type AssetEntity,
  type ResourceEntity,
  type UserEntity,
} from "./entities.js"
import { DEFAULT_INSTANCE_ID } from "./instances.js"

type JsonRecord = Record<string, unknown>
type LegacySnapshot = {
  kv?: Record<string, unknown>
  collections?: Record<string, unknown>
  users?: unknown
  assets?: unknown
}

function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSecrets)
  if (!value || typeof value !== "object") return value
  return Object.fromEntries(
    Object.entries(value as JsonRecord)
      .filter(([key]) => !secretFieldPattern.test(key))
      .map(([key, item]) => [key, redactSecrets(item)]),
  )
}

export type V1ImportStats = {
  imported: Record<string, number>
  skipped: Record<string, number>
}

type ImportOptions = {
  assetsDirectory?: string
  importsDirectory?: string
  maxAssetBytes?: number
  dryRun?: boolean
}

type ImportedAsset = {
  entity: AssetEntity
  path: string
  copied: boolean
}

const secretFieldPattern =
  /password|token|secret|credential|private.?key|nonce|pairing|pin/i

function asRecord(value: unknown): JsonRecord {
  if (typeof value === "string") {
    try {
      return asRecord(JSON.parse(value))
    } catch {
      return {}
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonRecord
    : {}
}

function parseValue(value: unknown): unknown {
  if (typeof value !== "string") return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

function rows(value: unknown): JsonRecord[] {
  const parsed = parseValue(value)
  if (!Array.isArray(parsed)) return []
  return parsed.filter(
    (item): item is JsonRecord =>
      Boolean(item) && typeof item === "object" && !Array.isArray(item),
  )
}

function legacyRows(
  snapshot: LegacySnapshot,
  collection: string,
  key: string,
): JsonRecord[] {
  const fromCollection = rows(snapshot.collections?.[collection])
  return fromCollection.length > 0 ? fromCollection : rows(snapshot.kv?.[key])
}

function legacyValue(snapshot: LegacySnapshot, key: string): unknown {
  return parseValue(snapshot.kv?.[key])
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback
}

function number(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function date(value: unknown, fallback: Date): Date {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value)
    if (Number.isFinite(parsed.getTime())) return parsed
  }
  return fallback
}

function stableId(kind: string, legacyId: unknown, fallback: string): string {
  const value = text(legacyId, fallback)
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  ) {
    return value.toLowerCase()
  }
  const bytes = createHash("sha256").update(`${kind}:${value}`).digest()
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.subarray(0, 16).toString("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

function permissionList(value: unknown): string[] {
  const parsed = parseValue(value)
  if (Array.isArray(parsed)) {
    return parsed.filter(
      (item): item is string =>
        typeof item === "string" &&
        /^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/.test(item),
    )
  }
  const matrix = asRecord(parsed)
  const result = new Set<string>()
  for (const [rawDomain, rawGrant] of Object.entries(matrix)) {
    const domain = rawDomain.toLowerCase().replace(/[^a-z0-9-]/g, "-")
    if (!/^[a-z][a-z0-9-]*$/.test(domain)) continue
    const grant = asRecord(rawGrant)
    if (grant.read === true) result.add(`${domain}:read`)
    if (grant.write === true) result.add(`${domain}:write`)
  }
  return [...result]
}

function count(
  stats: V1ImportStats,
  bucket: string,
  outcome: "imported" | "skipped",
) {
  stats[outcome][bucket] = (stats[outcome][bucket] || 0) + 1
}

function resource(
  kind: string,
  record: JsonRecord,
  fallbackName: string,
  data: Record<string, unknown>,
): ResourceEntity {
  const now = new Date()
  const legacyId = text(record.id, `${kind}:${fallbackName}`)
  return {
    id: kind === "setting" ? legacyId : stableId(kind, legacyId, fallbackName),
    instanceId: DEFAULT_INSTANCE_ID,
    kind,
    name: text(record.name || record.title, fallbackName).slice(0, 180),
    data: { ...data, legacyId },
    version: 1,
    createdAt: date(record.createdAt, now),
    updatedAt: date(record.updatedAt, now),
  }
}

function normalizedRoomData(room: JsonRecord): Record<string, unknown> {
  const rawNumber = text(room.number, text(room.roomNumber))
  const rawGroups = Array.isArray(room.groupIds)
    ? room.groupIds
    : Array.isArray(room.groups)
      ? room.groups
      : []
  const groupIds = rawGroups.map((group, index) =>
    typeof group === "string"
      ? stableId("screen-group", group, group)
      : stableId("screen-group", asRecord(group).id, `group-${index}`),
  )
  return {
    number: rawNumber || `legacy-${text(room.id, "room").slice(0, 60)}`,
    location: text(room.location),
    groupIds,
    ...(room.capacity !== undefined
      ? { capacity: number(room.capacity, 1) }
      : {}),
    ...(room.status !== undefined ? { legacyStatus: text(room.status) } : {}),
  }
}

function normalizedLayoutData(layout: JsonRecord) {
  const resolutionText = text(layout.resolution)
  const resolutionMatch = /^(\d{3,5})\s*[x×]\s*(\d{3,5})$/.exec(resolutionText)
  const resolutionRecord = asRecord(layout.resolution)
  const width = Math.max(
    320,
    Math.min(
      16_384,
      Math.round(
        number(
          resolutionRecord.width,
          Number(resolutionMatch?.[1]) || number(layout.width, 1920),
        ),
      ),
    ),
  )
  const height = Math.max(
    240,
    Math.min(
      16_384,
      Math.round(
        number(
          resolutionRecord.height,
          Number(resolutionMatch?.[2]) || number(layout.height, 1080),
        ),
      ),
    ),
  )
  const zones = Array.isArray(layout.zones) ? layout.zones : []
  const widgets = zones.map((rawZone, index) => {
    const zone = asRecord(rawZone)
    const rawPosition = asRecord(zone.position)
    const rawType = text(zone.type, "media")
    const type = ["clock", "text", "calendar", "media", "weather"].includes(
      rawType,
    )
      ? rawType
      : "media"
    const percentage = (value: unknown, fallback: number) => {
      const parsed = number(value, fallback)
      return Math.max(
        0,
        Math.min(100, parsed >= 0 && parsed <= 1 ? parsed * 100 : parsed),
      )
    }
    const config = asRecord(zone.config || zone.settings)
    return {
      id: stableId("widget", zone.id, `widget-${index}`),
      type,
      name: text(zone.name, `Widget ${index + 1}`).slice(0, 180),
      x: percentage(rawPosition.x ?? zone.x, 0),
      y: percentage(rawPosition.y ?? zone.y, 0),
      width: Math.max(5, percentage(rawPosition.width ?? zone.width, 50)),
      height: Math.max(5, percentage(rawPosition.height ?? zone.height, 50)),
      zIndex: index,
      config: type === rawType ? config : { ...config, legacyType: rawType },
    }
  })
  const orientation = text(layout.mode)
  return {
    format:
      orientation === "portrait" ||
      (orientation !== "landscape" && height > width)
        ? "portrait"
        : "landscape",
    resolution: { width, height },
    widgets,
    state: "draft",
    legacyHeaderText: text(layout.headerText),
    legacyFooterText: text(layout.footerText),
    legacyDisplayTemplate: text(layout.displayTemplate),
    legacyFooterLogos: Array.isArray(layout.footerLogos)
      ? layout.footerLogos.filter(
          (item): item is string => typeof item === "string",
        )
      : [],
  }
}

function normalizedPlaylistData(playlist: JsonRecord) {
  const sourceItems = Array.isArray(playlist.items) ? playlist.items : []
  const items = sourceItems.map((rawItem, index) => {
    const item = asRecord(rawItem)
    return {
      id: stableId("playlist-item", item.id, `item-${index}`),
      ...(item.assetId
        ? { assetId: stableId("asset", item.assetId, String(item.assetId)) }
        : {}),
      durationSeconds: Math.max(
        1,
        number(item.durationSeconds ?? item.duration, 10),
      ),
      order: Math.max(
        0,
        Math.round(number(item.order ?? item.priority, index)),
      ),
      legacyKind: text(item.kind, "asset"),
      legacyData: redactSecrets(item),
    }
  })
  return {
    items: items.filter((item) => item.assetId),
    legacyItems: items,
    type: text(playlist.type, "sequential"),
    legacyDescription: text(playlist.description),
  }
}

function normalizedMeetingData(
  event: JsonRecord,
  roomIdByLegacyId: Map<string, string>,
  layoutIdByLegacyId: Map<string, string>,
): Record<string, unknown> | null {
  const startsAt = text(
    event.startsAt,
    text(event.startAt, text(event.startTime, text(event.start))),
  )
  const endsAt = text(
    event.endsAt,
    text(event.endAt, text(event.endTime, text(event.end))),
  )
  const legacyRoomId = text(event.roomId)
  const roomId =
    roomIdByLegacyId.get(legacyRoomId) ||
    (legacyRoomId ? stableId("room", legacyRoomId, legacyRoomId) : "")
  if (!startsAt || !endsAt || !roomId) return null
  if (
    !Number.isFinite(Date.parse(startsAt)) ||
    !Number.isFinite(Date.parse(endsAt)) ||
    Date.parse(endsAt) <= Date.parse(startsAt)
  ) {
    return null
  }
  const rawStatus = text(event.status, "scheduled")
  return {
    title: text(event.title, text(event.name, "Événement importé")),
    roomId,
    startsAt: new Date(startsAt).toISOString(),
    endsAt: new Date(endsAt).toISOString(),
    timeZone: text(event.timeZone, "UTC"),
    status:
      rawStatus === "cancelled" || rawStatus === "canceled"
        ? "cancelled"
        : "scheduled",
    ...(event.layoutId
      ? {
          layoutId:
            layoutIdByLegacyId.get(String(event.layoutId)) ||
            stableId("layout", event.layoutId, String(event.layoutId)),
        }
      : {}),
    legacyDescription: text(event.description),
    legacyFacilitators: Array.isArray(event.facilitators)
      ? event.facilitators.filter(
          (item): item is string => typeof item === "string",
        )
      : [],
    legacyRecurrence: event.recurrence || null,
  }
}

function normalizedScreenData(
  screen: JsonRecord,
  roomIdByLegacyId: Map<string, string>,
  groupIdByLegacyId: Map<string, string>,
) {
  const parsedRoomIds = parseValue(screen.roomIds)
  const roomIds = Array.isArray(parsedRoomIds)
    ? parsedRoomIds.filter((item): item is string => typeof item === "string")
    : screen.roomId
      ? [String(screen.roomId)]
      : []
  const normalizedRoomIds = roomIds.map(
    (id) => roomIdByLegacyId.get(id) || stableId("room", id, id),
  )
  const resolution = text(screen.resolution)
  const match = /^(\d{3,5})\s*[x×]\s*(\d{3,5})$/.exec(resolution)
  const width = Number(match?.[1])
  const height = Number(match?.[2])
  return {
    status: "offline",
    roomId: normalizedRoomIds[0] || null,
    roomIds: normalizedRoomIds,
    groupId: screen.groupId
      ? groupIdByLegacyId.get(String(screen.groupId)) ||
        stableId("screen-group", screen.groupId, String(screen.groupId))
      : null,
    layoutId: screen.layoutId
      ? stableId("layout", screen.layoutId, String(screen.layoutId))
      : null,
    format:
      width > 0 && height > 0 && height > width ? "portrait" : "landscape",
    resolution: width > 0 && height > 0 ? { width, height } : null,
    platform: text(screen.os, text(screen.osInfo)),
    hostName: text(screen.hostname, text(screen.hostName)),
    playerVersion: text(screen.playerVersion),
    lastHeartbeatAt: screen.lastHeartbeat || null,
    legacyDeviceId: text(screen.deviceId),
  }
}

function tableRows(
  database: InstanceType<typeof Database>,
  tableNames: Set<string>,
  tableName: string,
): JsonRecord[] {
  if (!tableNames.has(tableName)) return []
  return database.prepare(`SELECT * FROM "${tableName}"`).all() as JsonRecord[]
}

function mergeRows(
  preferred: JsonRecord[],
  fallback: JsonRecord[],
  identity: (row: JsonRecord) => string,
): JsonRecord[] {
  const merged = new Map<string, JsonRecord>()
  for (const row of [...fallback, ...preferred]) {
    const key = identity(row)
    if (!key) continue
    merged.set(key, { ...merged.get(key), ...row })
  }
  return [...merged.values()]
}

function readV1SqliteSnapshot(path: string): Partial<LegacySnapshot> {
  if (!existsSync(path)) return {}
  const database = new Database(path, { readonly: true, fileMustExist: true })
  try {
    const tableNames = new Set(
      (database
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all() as Array<{ name: string }>).map((table) => table.name),
    )
    const collections: Record<string, JsonRecord[]> = {}
    const setCollection = (
      collection: string,
      preferred: JsonRecord[],
      fallback: JsonRecord[],
      identity: (row: JsonRecord) => string,
    ) => {
      collections[collection] = mergeRows(preferred, fallback, identity)
    }
    const jsonRows = (table: string) => tableRows(database, tableNames, table)
    const playlistItems = jsonRows("PlaylistItem")
    const zoneRows = jsonRows("Zone")
    setCollection("rooms", jsonRows("Room"), [], (row) => text(row.id))
    setCollection("screenGroups", jsonRows("ScreenGroup"), [], (row) =>
      text(row.id),
    )
    setCollection(
      "layouts",
      jsonRows("Layout").map((layout) => ({
        ...layout,
        mode: layout.orientation,
        zones: zoneRows
          .filter((zone) => zone.layoutId === layout.id)
          .map((zone) => ({
            ...zone,
            config: parseValue(zone.config),
            position: {
              x: zone.x,
              y: zone.y,
              width: zone.width,
              height: zone.height,
            },
          })),
      })),
      [],
      (row) => text(row.id),
    )
    setCollection(
      "playlists",
      jsonRows("Playlist").map((playlist) => ({
        ...playlist,
        items: playlistItems
          .filter((item) => item.playlistId === playlist.id)
          .map((item) => ({
            ...item,
            durationSeconds: item.duration,
            order: item.priority,
          })),
      })),
      [],
      (row) => text(row.id),
    )
    setCollection("screens", jsonRows("Screen"), jsonRows("screens"), (row) =>
      text(row.id, text(row.deviceId)),
    )
    setCollection(
      "assets",
      jsonRows("Asset").map((asset) => ({
        ...asset,
        systemPath: asset.path,
        originalFileName: asset.originalFileName || asset.name,
        mime: asset.mimeType,
      })),
      [],
      (row) => text(row.id),
    )
    setCollection("events", jsonRows("LocalCalendarEvent"), [], (row) =>
      text(row.id),
    )
    setCollection("roomSnapshots", jsonRows("RoomSnapshot"), [], (row) =>
      text(row.id),
    )
    setCollection("roomUsage", jsonRows("RoomUsageRecord"), [], (row) =>
      text(row.id),
    )
    setCollection("roomTemplates", jsonRows("RoomTemplate"), [], (row) =>
      text(row.id),
    )
    setCollection("calendarSources", jsonRows("CalendarSource"), [], (row) =>
      text(row.id),
    )
    const systemSettings = jsonRows("SystemSetting")
    const kv: Record<string, unknown> = {}
    for (const setting of systemSettings) {
      const key = text(setting.key)
      if (key) kv[key] = parseValue(setting.value)
    }
    const storagePolicy = jsonRows("StoragePolicy")[0]
    if (storagePolicy) kv["ds.storage.policy"] = storagePolicy
    const alertPolicy = jsonRows("AlertPolicy")[0]
    if (alertPolicy) {
      kv["ds.alerts.policy"] = {
        offlineAfterSeconds: alertPolicy.offlineAfterSecs,
        maxStorageUsagePercent: alertPolicy.maxStorageUsagePercent,
      }
    }
    const users = jsonRows("AdminUser").map((user) => ({
      ...user,
      isAdmin: user.isAdmin,
    }))
    return { collections, kv, users }
  } finally {
    database.close()
  }
}

export function loadV1Snapshot(
  jsonSnapshot: LegacySnapshot,
  sqlitePath?: string,
): LegacySnapshot {
  return sqlitePath
    ? mergeSnapshots(jsonSnapshot, readV1SqliteSnapshot(sqlitePath))
    : jsonSnapshot
}

function mergeSnapshots(
  json: LegacySnapshot,
  sqlite: Partial<LegacySnapshot>,
): LegacySnapshot {
  const collections = { ...sqlite.collections, ...json.collections }
  const collectionNames = new Set([
    ...Object.keys(sqlite.collections || {}),
    ...Object.keys(json.collections || {}),
  ])
  for (const name of collectionNames) {
    collections[name] = mergeRows(
      rows(json.collections?.[name]),
      rows(sqlite.collections?.[name]),
      (row) => text(row.id, text(row.deviceId)),
    )
  }
  const legacyCollections: Record<string, string> = {
    rooms: "ds.rooms",
    screenGroups: "ds.screen-groups",
    layouts: "ds.layouts",
    playlists: "ds.playlists",
    screens: "ds.screens",
    events: "ds.localEvents",
    assets: "ds.assets",
  }
  for (const [collection, key] of Object.entries(legacyCollections)) {
    collections[collection] = mergeRows(
      rows(json.collections?.[collection]),
      mergeRows(
        rows(sqlite.collections?.[collection]),
        rows(sqlite.kv?.[key]),
        (row) => text(row.id, text(row.deviceId)),
      ),
      (row) => text(row.id, text(row.deviceId)),
    )
    collections[collection] = mergeRows(
      rows(collections[collection]),
      rows(json.kv?.[key]),
      (row) => text(row.id, text(row.deviceId)),
    )
  }
  return {
    ...sqlite,
    ...json,
    collections,
    kv: { ...sqlite.kv, ...json.kv },
    users: mergeRows(rows(json.users), rows(sqlite.users), (user) =>
      text(user.username),
    ),
    assets: mergeRows(
      rows(json.assets),
      mergeRows(
        rows(json.collections?.assets),
        rows(sqlite.collections?.assets),
        (asset) => text(asset.id),
      ),
      (asset) => text(asset.id),
    ),
  }
}

function normalizedUsers(snapshot: LegacySnapshot): JsonRecord[] {
  const candidates = [
    ...rows(snapshot.users),
    ...rows(snapshot.kv?.["ds.security.admin-users"]),
  ]
  const account = asRecord(legacyValue(snapshot, "ds.security.admin-account"))
  if (text(account.username)) candidates.push(account)
  const byUsername = new Map<string, JsonRecord>()
  for (const user of candidates) {
    const username = text(user.username)
    if (username)
      byUsername.set(username, { ...byUsername.get(username), ...user })
  }
  return [...byUsername.values()]
}

function normalizedUser(user: JsonRecord, now: Date): UserEntity | null {
  const username = text(user.username)
  const passwordHash = text(user.passwordHash)
  if (!username || !passwordHash) return null
  const requestedRole = text(user.role)
  const role =
    requestedRole === "admin" ||
    requestedRole === "operator" ||
    requestedRole === "viewer"
      ? requestedRole
      : user.isAdmin === true
        ? "admin"
        : "viewer"
  const permissions = permissionList(user.permissions)
  const groups = parseValue(user.groups)
  const groupIds = Array.isArray(user.groupIds)
    ? user.groupIds
        .filter((item): item is string => typeof item === "string")
        .map((id) => stableId("screen-group", id, id))
    : Array.isArray(groups)
      ? groups.map((group, index) => {
          if (typeof group === "string")
            return stableId("screen-group", group, group)
          const record = asRecord(group)
          return stableId("screen-group", record.id, `group-${index}`)
        })
      : []
  return {
    username: username.slice(0, 80),
    displayName: text(user.displayName, username).slice(0, 120),
    passwordHash,
    role,
    locale: "fr",
    permissions,
    groupIds,
    disabled: user.isActive === false || user.disabled === true,
    createdAt: date(user.createdAt, now),
    updatedAt: date(user.updatedAt, now),
  }
}

async function safeCopyAsset(
  asset: JsonRecord,
  sourceDirectory: string,
  destinationDirectory: string,
  maxAssetBytes: number,
): Promise<ImportedAsset | null> {
  const sourceRoot = await realpath(sourceDirectory).catch(() => null)
  if (!sourceRoot) return null
  const sourceName = basename(
    text(asset.systemPath, text(asset.path, text(asset.storedName))).replaceAll(
      "\\",
      "/",
    ),
  )
  if (!sourceName || sourceName === "." || sourceName === "..") return null
  const sourcePath = join(sourceRoot, sourceName)
  const resolvedSource = await realpath(sourcePath).catch(() => null)
  if (!resolvedSource || !resolvedSource.startsWith(`${sourceRoot}${sep}`)) {
    return null
  }
  const info = await stat(resolvedSource).catch(() => null)
  if (!info?.isFile() || info.size > maxAssetBytes) return null

  const originalName = basename(
    text(
      asset.originalFileName,
      text(asset.originalName, text(asset.name, sourceName)),
    ),
  ).slice(0, 255)
  const id = stableId("asset", asset.id, sourceName)
  const extension = extname(originalName)
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, "")
    .slice(0, 12)
  const storedName = `${id}${extension || ".bin"}`
  await mkdir(destinationDirectory, { recursive: true, mode: 0o700 })
  const destinationPath = join(destinationDirectory, storedName)
  let copied = false
  try {
    await copyFile(resolvedSource, destinationPath, constants.COPYFILE_EXCL)
    copied = true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
  }
  try {
    const detected = await fileTypeFromFile(destinationPath)
    const mime = detected?.mime || ""
    if (
      !mime.startsWith("image/") &&
      !mime.startsWith("video/") &&
      !mime.startsWith("audio/") &&
      mime !== "application/pdf"
    ) {
      if (copied) await rm(destinationPath, { force: true })
      return null
    }
    const hash = createHash("sha256")
    for await (const chunk of createReadStream(destinationPath)) {
      hash.update(chunk as Buffer)
    }
    return {
      path: destinationPath,
      copied,
      entity: {
        id,
        originalName,
        storedName,
        mime,
        size: info.size,
        sha256: hash.digest("hex"),
        status: "ready",
        metadata: { legacyId: text(asset.id, sourceName) },
        createdAt: date(asset.uploadedAt || asset.createdAt, new Date()),
        updatedAt: date(asset.updatedAt || asset.uploadedAt, new Date()),
      },
    }
  } catch (error) {
    if (copied) await rm(destinationPath, { force: true })
    throw error
  }
}

export async function importV1Snapshot(
  dataSource: DataSource | null,
  snapshot: LegacySnapshot,
  options: ImportOptions = {},
): Promise<V1ImportStats> {
  const stats: V1ImportStats = { imported: {}, skipped: {} }
  const kv = snapshot.kv || {}
  const rooms = legacyRows(snapshot, "rooms", "ds.rooms")
  const layouts = legacyRows(snapshot, "layouts", "ds.layouts")
  const playlists = legacyRows(snapshot, "playlists", "ds.playlists")
  const screens = legacyRows(snapshot, "screens", "ds.screens")
  const groups = legacyRows(snapshot, "screenGroups", "ds.screen-groups")
  const events = legacyRows(snapshot, "events", "ds.localEvents")
  const roomIdByLegacyId = new Map(
    rooms.map((room, index) => [
      text(room.id, `room-${index}`),
      stableId("room", room.id, `room-${index}`),
    ]),
  )
  const layoutIdByLegacyId = new Map(
    layouts.map((layout, index) => [
      text(layout.id, `layout-${index}`),
      stableId("layout", layout.id, `layout-${index}`),
    ]),
  )
  const groupIdByLegacyId = new Map(
    groups.map((group, index) => [
      text(group.id, `group-${index}`),
      stableId("screen-group", group.id, `group-${index}`),
    ]),
  )
  const users = normalizedUsers(snapshot)
    .map((user) => normalizedUser(user, new Date()))
    .filter((user): user is UserEntity => user !== null)
  for (const raw of normalizedUsers(snapshot)) {
    if (!normalizedUser(raw, new Date())) count(stats, "users", "skipped")
  }

  const records: ResourceEntity[] = []
  const uniqueRoomNumbers = new Set<string>()
  rooms.forEach((room, index) => {
    const data = normalizedRoomData(room)
    const originalNumber = text(data.number)
    if (uniqueRoomNumbers.has(originalNumber)) {
      data.number = `${originalNumber}-${index + 1}`.slice(0, 80)
      data.legacyNumber = originalNumber
    }
    uniqueRoomNumbers.add(text(data.number))
    records.push(resource("room", room, `Salle ${index + 1}`, data))
  })

  groups.forEach((group, index) => {
    records.push(
      resource("screen-group", group, `Groupe ${index + 1}`, {
        description: text(group.description),
        theme: asRecord(group.theme),
      }),
    )
  })

  layouts.forEach((layout, index) => {
    const converted = normalizedLayoutData(layout)
    for (const widget of converted.widgets) {
      const config = asRecord(widget.config)
      if (Array.isArray(config.roomIds)) {
        config.roomIds = config.roomIds.map((id) =>
          typeof id === "string"
            ? roomIdByLegacyId.get(id) || stableId("room", id, id)
            : id,
        )
        widget.config = config
      }
    }
    records.push(resource("layout", layout, `Layout ${index + 1}`, converted))
  })

  playlists.forEach((playlist, index) => {
    records.push(
      resource(
        "playlist",
        playlist,
        `Playlist ${index + 1}`,
        normalizedPlaylistData(playlist),
      ),
    )
  })

  screens.forEach((screen, index) => {
    const data = normalizedScreenData(
      screen,
      roomIdByLegacyId,
      groupIdByLegacyId,
    )
    if (typeof data.layoutId === "string") {
      data.layoutId =
        layoutIdByLegacyId.get(text(screen.layoutId)) || data.layoutId
    }
    records.push(resource("screen", screen, `Écran ${index + 1}`, data))
  })

  for (const [index, event] of events.entries()) {
    const data = normalizedMeetingData(
      event,
      roomIdByLegacyId,
      layoutIdByLegacyId,
    )
    if (!data) {
      count(stats, "meetingsInvalid", "skipped")
      continue
    }
    records.push(
      resource(
        "meeting",
        { ...event, name: text(event.title, text(event.name)) },
        `Événement ${index + 1}`,
        data,
      ),
    )
  }

  const systemSettings = asRecord(legacyValue(snapshot, "ds.system-settings"))
  const safeSettings = redactSecrets(systemSettings) as Record<string, unknown>
  if (Object.keys(systemSettings).length !== Object.keys(safeSettings).length) {
    count(stats, "sensitiveSettings", "skipped")
  }
  const settingRows: ResourceEntity[] = [
    resource(
      "setting",
      { id: "instance.general", name: "Réglages généraux" },
      "Réglages généraux",
      safeSettings,
    ),
  ]

  const storagePolicy = asRecord(legacyValue(snapshot, "ds.storage.policy"))
  if (Object.keys(storagePolicy).length > 0) {
    settingRows.push(
      resource(
        "setting",
        { id: "storage.policy", name: "Politique de stockage" },
        "Politique de stockage",
        {
          ...redactSecrets(storagePolicy) as Record<string, unknown>,
          maxUploadBytes: number(
            storagePolicy.maxAssetBytes,
            512 * 1024 * 1024,
          ),
        },
      ),
    )
  }
  const alertPolicy = asRecord(legacyValue(snapshot, "ds.alerts.policy"))
  if (Object.keys(alertPolicy).length > 0) {
    settingRows.push(
      resource(
        "setting",
        { id: "alerts.config", name: "Configuration des alertes" },
        "Configuration des alertes",
        {
          offlineAfterSeconds: number(alertPolicy.offlineAfterSeconds, 180),
          storageWarningPercent: number(alertPolicy.maxStorageUsagePercent, 85),
        },
      ),
    )
  }
  records.push(...settingRows)
  for (const [collection, kind, fallbackName] of [
    ["roomSnapshots", "room-snapshot", "Snapshot de salle"],
    ["roomUsage", "room-usage", "Usage de salle"],
    ["roomTemplates", "room-template", "Modèle de salle"],
    ["calendarSources", "calendar-source", "Source calendrier"],
  ] as const) {
    legacyRows(snapshot, collection, `ds.${collection}`).forEach(
      (row, index) => {
        const safeRow = redactSecrets(
          Object.fromEntries(
            Object.entries(row).map(([key, value]) => [key, parseValue(value)]),
          ),
        ) as JsonRecord
        if (typeof safeRow.roomId === "string") {
          safeRow.roomId =
            roomIdByLegacyId.get(safeRow.roomId) || safeRow.roomId
        }
        if (collection === "calendarSources") {
          delete safeRow.url
        }
        records.push(
          resource(kind, safeRow, `${fallbackName} ${index + 1}`, safeRow),
        )
      },
    )
  }

  const legacyAssets = rows(snapshot.assets).length
    ? rows(snapshot.assets)
    : legacyRows(snapshot, "assets", "ds.assets")
  if (options.dryRun) {
    for (const bucket of [
      ["users", users.length],
      ["rooms", rooms.length],
      ["screenGroups", groups.length],
      ["layouts", layouts.length],
      ["playlists", playlists.length],
      ["screensOffline", screens.length],
      ["meetings", events.length],
      ["settings", settingRows.length],
      ["assets", legacyAssets.length],
      [
        "roomSnapshots",
        legacyRows(snapshot, "roomSnapshots", "ds.roomSnapshots").length,
      ],
      ["roomUsage", legacyRows(snapshot, "roomUsage", "ds.roomUsage").length],
      [
        "roomTemplates",
        legacyRows(snapshot, "roomTemplates", "ds.roomTemplates").length,
      ],
      [
        "calendarSources",
        legacyRows(snapshot, "calendarSources", "ds.calendarSources").length,
      ],
    ] as const) {
      count(stats, bucket[0], "skipped")
    }
    return stats
  }

  if (!dataSource) {
    throw new Error(
      "La base V2 doit être initialisée pour importer les données.",
    )
  }

  const assetRepo = dataSource.getRepository(Asset)
  const pendingAssets: AssetEntity[] = []
  const copiedPaths: string[] = []
  try {
    if (options.assetsDirectory) {
      if (!options.importsDirectory) {
        throw new Error(
          "Le dossier d’imports V2 est requis pour migrer les médias.",
        )
      }
      for (const asset of legacyAssets) {
        const assetId = stableId("asset", asset.id, text(asset.path, "asset"))
        if (await assetRepo.exist({ where: { id: assetId } })) {
          count(stats, "assets", "skipped")
          continue
        }
        const imported = await safeCopyAsset(
          asset,
          options.assetsDirectory,
          options.importsDirectory,
          options.maxAssetBytes || 512 * 1024 * 1024,
        )
        if (!imported) {
          count(stats, "assetsMissingOrRejected", "skipped")
          continue
        }
        if (imported.copied) copiedPaths.push(imported.path)
        pendingAssets.push(imported.entity)
      }
    }
    await dataSource.transaction(async (manager) => {
      const userRepository = manager.getRepository(User)
      for (const user of users) {
        const exists = await userRepository.exist({
          where: { username: user.username },
        })
        if (exists) {
          count(stats, "users", "skipped")
          continue
        }
        await userRepository.save(user)
        count(stats, "users", "imported")
      }
      const resourceRepository = manager.getRepository(ResourceRecord)
      for (const record of records) {
        if (await resourceRepository.exist({ where: { id: record.id } })) {
          count(stats, record.kind, "skipped")
          continue
        }
        await resourceRepository.save(record)
        count(stats, record.kind, "imported")
      }
      for (const asset of pendingAssets) {
        if (
          await manager.getRepository(Asset).exist({ where: { id: asset.id } })
        ) {
          count(stats, "assets", "skipped")
          continue
        }
        await manager.getRepository(Asset).save(asset)
        count(stats, "assets", "imported")
      }
    })
  } catch (error) {
    await Promise.all(copiedPaths.map((file) => rm(file, { force: true })))
    throw error
  }

  for (const [key, collection] of [
    ["ds.system.logs", "logs"],
    ["ds.player-pairings", "pairingTickets"],
    ["ds.player.identity.external", "playerCredentials"],
  ] as const) {
    if (legacyValue(snapshot, key) !== undefined) {
      const parsed = rows(legacyValue(snapshot, key))
      if (parsed.length > 0) count(stats, collection, "skipped")
    }
  }
  return stats
}

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function isEnabled(name: string): boolean {
  return process.argv.includes(name)
}

function defaultLegacyPath() {
  const cwd = process.cwd()
  const candidates = [
    resolve(cwd, "database/system-db.json"),
    resolve(cwd, "../database/system-db.json"),
  ]
  return candidates.find((path) => existsSync(path))
}

function defaultSqlitePath(sourcePath?: string) {
  if (sourcePath) return resolve(dirname(sourcePath), "digital-signage.sqlite")
  const cwd = process.cwd()
  return [
    resolve(cwd, "database/digital-signage.sqlite"),
    resolve(cwd, "../database/digital-signage.sqlite"),
  ].find((path) => existsSync(path))
}

async function runCli() {
  const explicitJsonSource = argument("--source")
  const explicitSqliteSource = argument("--sqlite-source")
  const sourcePath = explicitJsonSource
    ? resolve(explicitJsonSource)
    : explicitSqliteSource
      ? undefined
      : defaultLegacyPath()
  const sqliteSource = explicitSqliteSource
    ? resolve(explicitSqliteSource)
    : defaultSqlitePath(sourcePath)
  if (!sourcePath && !sqliteSource) {
    throw new Error(
      "Aucune source V1 trouvée. Fournissez --source ou --sqlite-source.",
    )
  }
  if (explicitSqliteSource && !existsSync(sqliteSource!)) {
    throw new Error(`Base SQLite V1 introuvable : ${sqliteSource}`)
  }
  const jsonSnapshot = sourcePath
    ? (JSON.parse(
        await (await import("node:fs/promises")).readFile(sourcePath, "utf8"),
      ) as LegacySnapshot)
    : {}
  const snapshot = loadV1Snapshot(jsonSnapshot, sqliteSource)
  const dryRun = isEnabled("--dry-run")
  const sourceDirectoryBase =
    sourcePath || sqliteSource
      ? dirname(sourcePath || sqliteSource!)
      : process.cwd()
  const sourceDirectory = resolve(
    argument("--assets-dir") ||
      resolve(sourceDirectoryBase, "../storage/assets"),
  )
  let dataSource: DataSource | null = null
  let importsDirectory: string | undefined
  let maxAssetBytes = 512 * 1024 * 1024
  if (!dryRun) {
    const config = loadConfig()
    importsDirectory = config.importsDir
    maxAssetBytes = config.maxUploadBytes
    dataSource = createDataSource({
      ...config,
      db: { ...config.db, synchronize: false },
    })
    await dataSource.initialize()
  }
  try {
    if (dataSource) await dataSource.runMigrations({ transaction: "all" })
    const stats = await importV1Snapshot(
      dataSource,
      snapshot,
      dryRun
        ? { dryRun: true }
        : {
            assetsDirectory: sourceDirectory,
            importsDirectory,
            maxAssetBytes,
          },
    )
    process.stdout.write(
      JSON.stringify(
        {
          direction: "V1.x -> V2.x",
          source: basename(sourcePath || sqliteSource!),
          dryRun,
          imported: stats.imported,
          skipped: stats.skipped,
          legacyPasswordHashUpgrade: "on-first-successful-login",
        },
        null,
        2,
      ) + "\n",
    )
  } finally {
    await dataSource?.destroy()
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await runCli()
}
