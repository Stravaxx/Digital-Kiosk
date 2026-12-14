import { createContext, useContext, type ReactNode } from "react"

export type ApiErrorKind = "network" | "unauthorized" | "forbidden" | "validation" | "conflict" | "not-found" | "rate-limit" | "server"

export class ApiError extends Error {
  constructor(
    public readonly kind: ApiErrorKind,
    message: string,
    public readonly fieldErrors?: Record<string, string>,
    public readonly status?: number,
    public readonly code?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message)
  }
}

export type ApiRecord = Record<string, unknown>

export type ConnectedDevice = {
  id: string
  kind: "browser" | "companion"
  name: string
  platform: string
  deviceType: "phone" | "tablet" | "pc" | "other"
  lastUsedAt: string | null
  expiresAt: string | null
  current: boolean
}

function isApiRecord(value: unknown): value is ApiRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export interface AboutResponse {
  project: {
    name: string
    description: string
    repository: string
  }
  applicationVersion: string
  buildVersion: string
  nodeVersion: string
  packages: {
    application: string
    version: string
    source: string
    packages: Array<{
      name: string
      version: string
      development: boolean
      optional: boolean
    }>
  }
  github: {
    stars: number
    forks: number
    views: {
      total: number
      unique: number
    } | null
    viewsUnavailableReason: string | null
    release: {
      name: string
      tag: string
      publishedAt: string | null
      body: string
      url: string
      downloadLinks?: Array<{ name: string; url: string }>
      assets?: Array<{ name: string; browser_download_url?: string }>
    } | null
    maintainers: Array<{
      name: string
      url: string
      sinceVersion: string
    }>
    repositoryUrl: string
  } | null
  githubUnavailableReason: string | null
}

export interface PageResult<T extends ApiRecord = ApiRecord> {
  items: T[]
  page: number
  pageSize: number
  total: number
  summary?: ApiRecord
}

export interface ContentReplacementPayload {
  message: string
  sourceType: "media" | "playlist"
  sourceId: string
}

export interface RetiredLayoutCleanupSummary {
  layouts: Array<{
    id: string
    name: string
    version: number
    screenNames: string[]
  }>
  screens: Array<{
    id: string
    name: string
    version: number
  }>
  layoutCount: number
  screenCount: number
}

export interface RetiredLayoutCleanupResult {
  removedIds: string[]
  removedCount: number
  unassignedScreenCount: number
}

export interface QueryInput {
  search?: string
  page?: number
  filters?: Record<string, string>
  signal?: AbortSignal
}

type LoginInput = {
  username: string
  password: string
}

type PageResponse = {
  records?: ApiRecord[]
  summary?: ApiRecord
  meta?: {
    total?: number
    limit?: number
    offset?: number
  }
}

export interface AdminApi {
  capabilities(input?: { signal?: AbortSignal }): Promise<ApiRecord>
  fleet(input?: { signal?: AbortSignal }): Promise<ApiRecord>
  systemUsage(input?: { signal?: AbortSignal }): Promise<ApiRecord>
  sla(input?: { signal?: AbortSignal }): Promise<ApiRecord>
  connectedClients(input?: { signal?: AbortSignal }): Promise<ApiRecord>
  storageStats(input?: { signal?: AbortSignal }): Promise<ApiRecord>
  storagePolicy(input?: { signal?: AbortSignal }): Promise<ApiRecord>
  health(input?: { signal?: AbortSignal }): Promise<ApiRecord>
  about(signal?: AbortSignal): Promise<AboutResponse>
  readiness(input?: { signal?: AbortSignal }): Promise<ApiRecord>
  authStatus(signal?: AbortSignal): Promise<{
    initialized: boolean
    instanceName?: string | null
  }>
  session(input?: { signal?: AbortSignal }): Promise<ApiRecord>
  instances(input?: { signal?: AbortSignal }): Promise<ApiRecord[]>
  createInstance(name: string): Promise<ApiRecord>
  activateInstance(instanceId: string): Promise<void>
  transferScreen(id: string, targetInstanceId: string): Promise<ApiRecord>
  updateProfile(payload: {
    displayName?: string
    locale?: "fr" | "en"
    currentPassword?: string
    password?: string
  }): Promise<ApiRecord>
  mobileSessions(input?: { signal?: AbortSignal }): Promise<ConnectedDevice[]>
  revokeMobileSession(id: string): Promise<void>
  browserSessions(input?: { signal?: AbortSignal }): Promise<ConnectedDevice[]>
  revokeBrowserSession(id: string): Promise<{ current: boolean }>
  mobileConnectRequests(input?: { signal?: AbortSignal }): Promise<ApiRecord[]>
  decideMobileConnect(requestId: string, approved: boolean): Promise<ApiRecord>
  createPasswordReset(username: string): Promise<ApiRecord>
  completePasswordReset(payload: {
    token: string
    password: string
  }): Promise<ApiRecord>
  getSettings(signal?: AbortSignal): Promise<ApiRecord>
  getSystemSetting(key: string, signal?: AbortSignal): Promise<ApiRecord>
  saveSystemSetting(key: string, value: ApiRecord): Promise<ApiRecord>
  getAlertConfig(signal?: AbortSignal): Promise<ApiRecord>
  getRolePermissions(signal?: AbortSignal): Promise<ApiRecord>
  saveAlertConfig(value: ApiRecord): Promise<ApiRecord>
  saveStoragePolicy(value: ApiRecord): Promise<ApiRecord>
  getSmtpConfig(signal?: AbortSignal): Promise<ApiRecord>
  saveSmtpConfig(value: ApiRecord): Promise<ApiRecord>
  testSmtpConfig(recipient: string): Promise<ApiRecord>
  getReportSubscription(signal?: AbortSignal): Promise<ApiRecord>
  saveReportSubscription(value: ApiRecord): Promise<ApiRecord>
  reportHistory(signal?: AbortSignal): Promise<ApiRecord>
  retryReport(id: string): Promise<ApiRecord>
  updateStatus(signal?: AbortSignal): Promise<ApiRecord>
  updateState(signal?: AbortSignal): Promise<ApiRecord>
  checkForUpdates(): Promise<ApiRecord>
  applyUpdate(payload?: ApiRecord): Promise<ApiRecord>
  rollbackUpdate(): Promise<ApiRecord>
  clearStorageCache(): Promise<ApiRecord>
  bootstrap(payload: {
    displayName: string
    username: string
    password: string
    instanceName: string
    locale?: "fr" | "en"
    timeZone?: string
    bootstrapSecret?: string
  }): Promise<ApiRecord>
  login(payload: LoginInput): Promise<ApiRecord>
  logout(): Promise<ApiRecord>
  query(domain: string, input?: QueryInput): Promise<PageResult>
  detail(domain: string, id: string, signal?: AbortSignal): Promise<ApiRecord>
  create(
    domain: string,
    payload: ApiRecord,
    signal?: AbortSignal,
  ): Promise<ApiRecord>
  previewMeetings(payload: ApiRecord): Promise<{ records: ApiRecord[] }>
  findMeetingConflicts(payload: ApiRecord): Promise<{ records: ApiRecord[] }>
  importMeetings(
    meetings: ApiRecord[],
  ): Promise<{ imported: number; duplicates: number }>
  update(
    domain: string,
    id: string,
    payload: ApiRecord,
    signal?: AbortSignal,
  ): Promise<ApiRecord>
  remove(domain: string, id: string, signal?: AbortSignal): Promise<void>
  command(
    domain: string,
    command: string,
    payload?: ApiRecord,
    signal?: AbortSignal,
  ): Promise<ApiRecord>
  pairingRequests(signal?: AbortSignal): Promise<ApiRecord[]>
  lookupPairingPin(pin: string): Promise<ApiRecord>
  approvePairing(payload: {
    ticketId: string
    screenName: string
    roomId?: string
  }): Promise<ApiRecord>
  rejectPairing(ticketId: string): Promise<ApiRecord>
  uploadAssets(files: File[]): Promise<ApiRecord[]>
  uploadAssetWithProgress(
    file: File,
    signal: AbortSignal,
    onProgress: (loaded: number, total: number) => void,
  ): Promise<ApiRecord>
  getContentReplacement(signal?: AbortSignal): Promise<ApiRecord>
  publishContentReplacement(
    payload: ContentReplacementPayload,
  ): Promise<ApiRecord>
  unpublishContentReplacement(): Promise<void>
  publishAnnouncement(id: string): Promise<ApiRecord>
  unpublishAnnouncement(id: string): Promise<ApiRecord>
  publishLayout(id: string): Promise<ApiRecord>
  retiredLayoutCleanupSummary(
    signal?: AbortSignal,
  ): Promise<RetiredLayoutCleanupSummary>
  cleanupRetiredLayouts(
    layouts: Array<{ id: string; version: number }>,
    screens: Array<{ id: string; version: number }>,
  ): Promise<RetiredLayoutCleanupResult>
}

let csrfToken: string | null = null

const domainPaths: Record<string, string> = {
  room: "rooms",
  rooms: "rooms",
  event: "meetings",
  meetings: "meetings",
  media: "assets",
  assets: "assets",
  playlist: "playlists",
  playlists: "playlists",
  announcements: "announcements",
  news: "news",
  layout: "layouts",
  layouts: "layouts",
  template: "templates",
  templates: "templates",
  screens: "screens",
  alerts: "alerts",
  logs: "logs",
  groups: "auth/groups",
  roles: "auth/roles",
  users: "auth/users",
  operations: "ops/sla",
  activity: "activity",
  "room-usage": "metrics/rooms/usage",
  storage: "storage/stats",
  settings: "settings",
  updates: "system/update/status",
  about: "about",
}

function errorKind(status: number): ApiErrorKind {
  if (status === 400) return "validation"
  if (status === 401) return "unauthorized"
  if (status === 403) return "forbidden"
  if (status === 404) return "not-found"
  if (status === 409) return "conflict"
  if (status === 429) return "rate-limit"
  return "server"
}

async function request<T>(
  path: string,
  options: RequestInit & {
    timeoutMs?: number
    acceptedStatuses?: number[]
  } = {},
): Promise<T> {
  const { timeoutMs, acceptedStatuses, ...requestOptions } = options
  const controller = new AbortController()
  const timeout = window.setTimeout(
    () => controller.abort(),
    timeoutMs || 20_000,
  )
  const externalSignal = options.signal
  const abort = () => controller.abort()
  externalSignal?.addEventListener("abort", abort, { once: true })
  try {
    let csrfRetryUsed = false
    while (true) {
      const headers = new Headers(options.headers)
      if (options.body && !(options.body instanceof FormData)) {
        headers.set("Content-Type", "application/json")
      }
      if (
        csrfToken &&
        options.method &&
        !["GET", "HEAD"].includes(options.method.toUpperCase())
      ) {
        headers.set("X-CSRF-Token", csrfToken)
      }
      const response = await fetch(`/api/${path.replace(/^\/+/, "")}`, {
        ...requestOptions,
        credentials: "include",
        headers,
        signal: controller.signal,
      })
      const contentType = response.headers.get("content-type") || ""
      const body = contentType.includes("application/json")
        ? await response.json()
        : await response.text()
      if (!response.ok && !acceptedStatuses?.includes(response.status)) {
        const apiError =
          body && typeof body === "object" && "error" in body
            ? body.error as {
                code?: string
                message?: string
                fieldErrors?: Record<string, string>
                details?: Record<string, unknown>
              }
            : null
        if (response.status === 401) csrfToken = null
        const error = new ApiError(
          errorKind(response.status),
          apiError?.message || `La requête a échoué (${response.status}).`,
          apiError?.fieldErrors,
          response.status,
          apiError?.code,
          apiError?.details,
        )
        const isUnsafeMethod =
          Boolean(options.method) &&
          !["GET", "HEAD"].includes(options.method!.toUpperCase())
        if (
          !csrfRetryUsed &&
          isUnsafeMethod &&
          response.status === 403 &&
          apiError?.code === "CSRF_INVALID"
        ) {
          csrfRetryUsed = true
          try {
            const csrfResponse = await fetch("/api/auth/csrf", {
              method: "GET",
              credentials: "include",
              headers: { Accept: "application/json" },
              signal: controller.signal,
            })
            const csrfBody = await csrfResponse.json().catch(() => null)
            if (
              csrfResponse.ok &&
              csrfBody &&
              typeof csrfBody.csrfToken === "string" &&
              csrfBody.csrfToken
            ) {
              csrfToken = csrfBody.csrfToken
              continue
            }
          } catch {
            throw error
          }
        }
        throw error
      }
      return body as T
    }
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError("network", "La requête a été interrompue ou a expiré.")
    }
    throw new ApiError("network", "Impossible de joindre l’API Digital Kiosk.")
  } finally {
    window.clearTimeout(timeout)
    externalSignal?.removeEventListener("abort", abort)
  }
}

function pathFor(domain: string) {
  return domainPaths[domain] || domain
}

export const httpAdminApi: AdminApi = {
  capabilities: ({ signal } = {}) => request("settings", { signal }),
  fleet: ({ signal } = {}) => request("monitoring/fleet", { signal }),
  systemUsage: ({ signal } = {}) =>
    request("monitoring/system-usage", { signal }),
  sla: ({ signal } = {}) => request("ops/sla", { signal }),
  connectedClients: ({ signal } = {}) =>
    request("monitoring/connected-clients", { signal }),
  storageStats: ({ signal } = {}) => request("storage/stats", { signal }),
  storagePolicy: ({ signal } = {}) => request("storage/policy", { signal }),
  health: ({ signal } = {}) => request("health", { signal }),
  about: (signal) => request("about", { signal }),
  readiness: ({ signal } = {}) =>
    request("readiness", { signal, acceptedStatuses: [503] }),
  authStatus: (signal) => request("auth/status", { signal }),
  async session({ signal } = {}) {
    const session = await request<ApiRecord>("auth/session", { signal })
    const response = await request<{ csrfToken: string }>("auth/csrf", {
      signal,
    })
    csrfToken = response.csrfToken
    return session
  },
  async instances({ signal } = {}) {
    const response = await request<{ records: ApiRecord[] }>("auth/instances", {
      signal,
    })
    if (!Array.isArray(response.records)) {
      throw new ApiError(
        "server",
        "Le serveur a renvoyé des instances invalides.",
      )
    }
    return response.records
  },
  async createInstance(name) {
    const response = await request<{ instance?: ApiRecord }>("auth/instances", {
      method: "POST",
      body: JSON.stringify({ name }),
    })
    if (!response.instance || typeof response.instance.id !== "string") {
      throw new ApiError(
        "server",
        "Le serveur n’a pas confirmé la création de l’instance.",
      )
    }
    return response.instance
  },
  async activateInstance(instanceId) {
    const response = await request<{ csrfToken?: string }>(
      `auth/instances/${encodeURIComponent(instanceId)}/activate`,
      { method: "POST" },
    )
    if (typeof response.csrfToken !== "string") {
      throw new ApiError(
        "server",
        "Le serveur n’a pas confirmé le changement d’instance.",
      )
    }
    csrfToken = response.csrfToken
  },
  async transferScreen(id, targetInstanceId) {
    const response = await request<{ record: ApiRecord }>(
      `screens/${encodeURIComponent(id)}/transfer`,
      {
        method: "POST",
        body: JSON.stringify({ targetInstanceId }),
      },
    )
    return response.record
  },
  updateProfile: (payload) =>
    request("auth/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  async mobileSessions({ signal } = {}): Promise<ConnectedDevice[]> {
    const response: unknown = await request(
      "mobile/connect/sessions",
      { signal },
    )
    if (!isApiRecord(response) || !Array.isArray(response.records)) {
      throw new ApiError(
        "server",
        "Le serveur a renvoyé une liste de sessions invalide.",
      )
    }
    return response.records.map((record) => {
      if (!isApiRecord(record) || typeof record.id !== "string") {
        throw new ApiError(
          "server",
          "Le serveur a renvoyé une session mobile invalide.",
        )
      }
      return {
        id: record.id,
        kind: "companion" as const,
        name: typeof record.name === "string" ? record.name : "",
        platform: typeof record.platform === "string" ? record.platform : "",
        deviceType:
          record.deviceType === "phone" ||
          record.deviceType === "tablet" ||
          record.deviceType === "pc" ||
          record.deviceType === "other"
            ? record.deviceType
            : "other",
        lastUsedAt:
          typeof record.lastUsedAt === "string" ? record.lastUsedAt : null,
        expiresAt:
          typeof record.expiresAt === "string" ? record.expiresAt : null,
        current: false,
      }
    })
  },
  async revokeMobileSession(id) {
    await request(`mobile/connect/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    })
  },
  async browserSessions({ signal } = {}): Promise<ConnectedDevice[]> {
    const response: unknown = await request("auth/sessions", { signal })
    if (!isApiRecord(response) || !Array.isArray(response.records)) {
      throw new ApiError(
        "server",
        "Le serveur a renvoyé une liste de sessions navigateur invalide.",
      )
    }
    return response.records.map((record) => {
      if (!isApiRecord(record) || typeof record.id !== "string") {
        throw new ApiError(
          "server",
          "Le serveur a renvoyé une session navigateur invalide.",
        )
      }
      return {
        id: record.id,
        kind: "browser" as const,
        name: typeof record.name === "string" ? record.name : "",
        platform: typeof record.platform === "string" ? record.platform : "",
        deviceType: "other" as const,
        lastUsedAt:
          typeof record.lastUsedAt === "string" ? record.lastUsedAt : null,
        expiresAt:
          typeof record.expiresAt === "string" ? record.expiresAt : null,
        current: record.current === true,
      }
    })
  },
  async revokeBrowserSession(id) {
    const response = await request<{ current?: unknown }>(
      `auth/sessions/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    )
    return { current: response.current === true }
  },
  async mobileConnectRequests({ signal } = {}) {
    const response = await request<{ records: ApiRecord[] }>(
      "mobile/connect/requests",
      { signal },
    )
    if (!Array.isArray(response.records)) {
      throw new ApiError(
        "server",
        "Le serveur a renvoyé une liste de demandes mobiles invalide.",
      )
    }
    return response.records
  },
  decideMobileConnect: (requestId, approved) =>
    request("mobile/connect/approve", {
      method: "POST",
      body: JSON.stringify({ requestId, approved }),
    }),
  createPasswordReset: (username) =>
    request(`auth/users/${encodeURIComponent(username)}/password-reset`, {
      method: "POST",
    }),
  completePasswordReset: (payload) =>
    request("auth/password-reset/complete", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getSettings: (signal) => request("settings", { signal }),
  getSystemSetting: (key, signal) =>
    request(`system/kv/${encodeURIComponent(key)}`, { signal }),
  saveSystemSetting: (key, value) =>
    request(`system/kv/${encodeURIComponent(key)}`, {
      method: "PUT",
      body: JSON.stringify(value),
    }),
  getAlertConfig: (signal) => request("alerts/config", { signal }),
  getRolePermissions: (signal) => request("auth/permissions", { signal }),
  saveAlertConfig: (value) =>
    request("alerts/config", { method: "PUT", body: JSON.stringify(value) }),
  saveStoragePolicy: (value) =>
    request("storage/policy", { method: "PUT", body: JSON.stringify(value) }),
  getSmtpConfig: (signal) => request("ops/reports/smtp", { signal }),
  saveSmtpConfig: (value) =>
    request("ops/reports/smtp", { method: "PUT", body: JSON.stringify(value) }),
  testSmtpConfig: (recipient) =>
    request("ops/reports/smtp/test", {
      method: "POST",
      body: JSON.stringify({ recipient }),
    }),
  getReportSubscription: (signal) =>
    request("ops/reports/subscription", { signal }),
  saveReportSubscription: (value) =>
    request("ops/reports/subscription", {
      method: "PUT",
      body: JSON.stringify(value),
    }),
  reportHistory: (signal) =>
    request("ops/reports/history?limit=20", { signal }),
  retryReport: (id) =>
    request(`ops/reports/${encodeURIComponent(id)}/retry`, {
      method: "POST",
    }),
  updateStatus: (signal) => request("system/update/status", { signal }),
  updateState: (signal) => request("system/update/state", { signal }),
  checkForUpdates: () =>
    request("system/update/check", { method: "POST", body: "{}" }),
  applyUpdate: (payload = {}) =>
    request("system/update/apply", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  rollbackUpdate: () =>
    request("system/update/rollback", { method: "POST", body: "{}" }),
  clearStorageCache: () => request("storage/clear-cache", { method: "POST" }),
  async bootstrap(payload) {
    const { bootstrapSecret, ...account } = payload
    return request("auth/bootstrap", {
      method: "POST",
      ...(bootstrapSecret
        ? { headers: { "X-DK-Bootstrap-Secret": bootstrapSecret } }
        : {}),
      body: JSON.stringify(account),
    })
  },
  async login(payload) {
    const response = await request<ApiRecord & { csrfToken?: string }>(
      "auth/login",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    )
    csrfToken =
      typeof response.csrfToken === "string" ? response.csrfToken : null
    return response
  },
  async logout() {
    const response = await request<ApiRecord>("auth/logout", {
      method: "POST",
    })
    csrfToken = null
    return response
  },
  async query(domain, input = {}) {
    const params = new URLSearchParams()
    if (input.search) params.set("search", input.search)
    const page = input.page || 1
    const pageSize = 50
    params.set("limit", String(pageSize))
    params.set("offset", String((page - 1) * pageSize))
    for (const [key, value] of Object.entries(input.filters || {}))
      params.set(key, value)
    const response = await request<PageResponse>(
      `${pathFor(domain)}?${params}`,
      {
        signal: input.signal,
      },
    )
    return {
      items: response.records || [],
      page,
      pageSize: response.meta?.limit || pageSize,
      total: response.meta?.total || 0,
      ...(response.summary ? { summary: response.summary } : {}),
    }
  },
  async detail(domain, id, signal) {
    const response = await request<{
      record?: ApiRecord
      pendingCommands?: number
    }>(`${pathFor(domain)}/${encodeURIComponent(id)}`, { signal })
    return response.record
      ? {
          ...response.record,
          ...(response.pendingCommands !== undefined
            ? { pendingCommands: response.pendingCommands }
            : {}),
        }
      : response
  },
  create: (domain, payload, signal) =>
    request(pathFor(domain), {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
    }),
  previewMeetings: (payload) =>
    request("meetings/preview", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  findMeetingConflicts: (payload) =>
    request("meetings/conflicts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  importMeetings: (meetings) =>
    request("meetings/import", {
      method: "POST",
      body: JSON.stringify({ meetings }),
    }),
  update: (domain, id, payload, signal) =>
    request(`${pathFor(domain)}/${encodeURIComponent(id)}`, {
      method:
        domain === "room" ||
        domain === "rooms" ||
        domain === "users" ||
        domain === "screens" ||
        domain === "roles"
          ? "PUT"
          : "POST",
      body: JSON.stringify(payload),
      signal,
    }),
  async remove(domain, id, signal) {
    await request(`${pathFor(domain)}/${encodeURIComponent(id)}`, {
      method: "DELETE",
      signal,
    })
  },
  command: (domain, command, payload = {}, signal) =>
    request(`${pathFor(domain)}/${command}`, {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
    }),
  async pairingRequests(signal) {
    const response = await request<{ records?: ApiRecord[] }>(
      "player/pair/requests",
      { signal },
    )
    return response.records || []
  },
  async lookupPairingPin(pin) {
    const response = await request<{ ticket?: ApiRecord }>(
      "player/pair/lookup",
      {
        method: "POST",
        body: JSON.stringify({ pin }),
      },
    )
    if (!response.ticket) {
      throw new ApiError("server", "Le serveur n’a pas retourné de ticket.")
    }
    return response.ticket
  },
  approvePairing: (payload) =>
    request("player/pair/approve", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  rejectPairing: (ticketId) =>
    request("player/pair/reject", {
      method: "POST",
      body: JSON.stringify({ ticketId }),
    }),
  async uploadAssets(files) {
    const body = new FormData()
    for (const file of files) body.append("files", file)
    const response = await request<{ records?: ApiRecord[] }>("assets", {
      method: "POST",
      body,
      timeoutMs: 5 * 60_000,
    })
    return response.records || []
  },
  async uploadAssetWithProgress(file, signal, onProgress) {
    const send = (csrfRetryUsed: boolean): Promise<ApiRecord> =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        const body = new FormData()
        body.append("files", file)
        const cleanup = () => signal.removeEventListener("abort", abort)
        const abort = () => xhr.abort()
        const rejectFromResponse = (status: number, payload: unknown) => {
          const error =
            payload && typeof payload === "object" && "error" in payload
              ? payload.error as {
                  code?: string
                  message?: string
                  fieldErrors?: Record<string, string>
                  details?: Record<string, unknown>
                }
              : null
          const apiError = new ApiError(
            errorKind(status),
            error?.message || `La requête a échoué (${status}).`,
            error?.fieldErrors,
            status,
            error?.code,
            error?.details,
          )
          if (
            !csrfRetryUsed &&
            status === 403 &&
            error?.code === "CSRF_INVALID"
          ) {
            void fetch("/api/auth/csrf", {
              credentials: "include",
              headers: { Accept: "application/json" },
              signal,
            })
              .then(async (response) => {
                const csrfResponse = await response.json().catch(() => null)
                if (
                  !response.ok ||
                  typeof csrfResponse?.csrfToken !== "string" ||
                  !csrfResponse.csrfToken
                ) {
                  throw apiError
                }
                csrfToken = csrfResponse.csrfToken
                send(true).then(resolve, reject)
              })
              .catch(reject)
            return
          }
          reject(apiError)
        }
        xhr.open("POST", "/api/assets")
        xhr.withCredentials = true
        xhr.timeout = 5 * 60_000
        if (csrfToken) xhr.setRequestHeader("X-CSRF-Token", csrfToken)
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) onProgress(event.loaded, event.total)
        }
        xhr.onload = () => {
          cleanup()
          let payload: unknown
          try {
            payload = JSON.parse(xhr.responseText)
          } catch {
            reject(
              new ApiError(
                "server",
                "Le serveur a renvoyé une réponse invalide.",
              ),
            )
            return
          }
          if (xhr.status < 200 || xhr.status >= 300) {
            rejectFromResponse(xhr.status, payload)
            return
          }
          const records =
            payload && typeof payload === "object" && "records" in payload
              ? payload.records
              : null
          const asset = Array.isArray(records) ? records[0] : null
          if (!isApiRecord(asset) || typeof asset.id !== "string") {
            reject(
              new ApiError(
                "server",
                "Le serveur n’a pas confirmé le transfert du fichier.",
              ),
            )
            return
          }
          resolve(asset)
        }
        xhr.onerror = () => {
          cleanup()
          reject(
            new ApiError(
              "network",
              "Impossible de joindre l’API Digital Kiosk.",
            ),
          )
        }
        xhr.ontimeout = () => {
          cleanup()
          reject(
            new ApiError(
              "network",
              "Le transfert a dépassé le délai autorisé.",
            ),
          )
        }
        xhr.onabort = () => {
          cleanup()
          reject(new ApiError("network", "Le transfert a été annulé."))
        }
        if (signal.aborted) {
          cleanup()
          reject(new ApiError("network", "Le transfert a été annulé."))
          return
        }
        signal.addEventListener("abort", abort, { once: true })
        xhr.send(body)
      })
    return send(false)
  },
  async getContentReplacement(signal) {
    const response = await request<{ record?: ApiRecord }>(
      "content/replacement",
      { signal },
    )
    if (!response.record || typeof response.record !== "object") {
      throw new ApiError(
        "server",
        "Le serveur a renvoyé un contenu de diffusion invalide.",
      )
    }
    return response.record
  },
  async publishContentReplacement(payload) {
    const response = await request<{ record?: ApiRecord }>(
      "content/replacement/publish",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    )
    if (!response.record || typeof response.record !== "object") {
      throw new ApiError(
        "server",
        "Le serveur n’a pas confirmé la publication du contenu.",
      )
    }
    return response.record
  },
  async unpublishContentReplacement() {
    const response = await request<{ cleared?: boolean }>(
      "content/replacement/unpublish",
      {
        method: "POST",
        body: "{}",
      },
    )
    if (response.cleared !== true) {
      throw new ApiError(
        "server",
        "Le serveur n’a pas confirmé le retrait du contenu diffusé.",
      )
    }
  },
  async publishAnnouncement(id) {
    const response = await request<{ record?: ApiRecord }>(
      `announcements/${encodeURIComponent(id)}/publish`,
      { method: "POST", body: "{}" },
    )
    if (!response.record || typeof response.record !== "object") {
      throw new ApiError(
        "server",
        "Le serveur n’a pas confirmé la publication de l’annonce.",
      )
    }
    return response.record
  },
  async unpublishAnnouncement(id) {
    const response = await request<{ record?: ApiRecord }>(
      `announcements/${encodeURIComponent(id)}/unpublish`,
      { method: "POST", body: "{}" },
    )
    if (!response.record || typeof response.record !== "object") {
      throw new ApiError(
        "server",
        "Le serveur n’a pas confirmé le retrait de l’annonce.",
      )
    }
    return response.record
  },
  async publishLayout(id) {
    const response = await request<{ record?: ApiRecord }>(
      `layouts/${encodeURIComponent(id)}/publish`,
      {
        method: "POST",
        body: "{}",
      },
    )
    if (!response.record || typeof response.record !== "object") {
      throw new ApiError(
        "server",
        "Le serveur n’a pas confirmé la publication du layout.",
      )
    }
    return response.record
  },
  retiredLayoutCleanupSummary: (signal) =>
    request<RetiredLayoutCleanupSummary>("layouts/cleanup/retired", {
      signal,
    }),
  cleanupRetiredLayouts: (layouts, screens) =>
    request<RetiredLayoutCleanupResult>("layouts/cleanup/retired", {
      method: "POST",
      body: JSON.stringify({ layouts, screens }),
    }),
}

const ApiContext = createContext<AdminApi>(httpAdminApi)

export function ApiProvider({
  api = httpAdminApi,
  children,
}: {
  api?: AdminApi
  children: ReactNode
}) {
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>
}

export function useAdminApi() {
  return useContext(ApiContext)
}
