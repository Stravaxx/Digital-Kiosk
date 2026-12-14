import {
  isCapacitorPlayer,
  getCapacitorStatus,
  createCapacitorPairing,
  pollCapacitorPairing,
  resetCapacitorPlayer,
  getCapacitorRuntime,
  getCapacitorMediaAsset,
  rotateCapacitorPlayerToken,
  sendCapacitorHeartbeat,
  uploadCapacitorPlayerLog,
  acknowledgeCapacitorCommand,
  createCapacitorRealtimeTicket,
} from "./capacitor-player-api"
import type { BufferedPlayerLog } from "./logger"
import {
  clearMediaAssetCache,
  getMediaAssetWithCache,
} from "./media-cache"
import { clearPlayerRuntimeSnapshot } from "./runtime-cache"

const backend = import.meta.env.VITE_PLAYER_BACKEND_URL || ""
const pairingRequiredCodes = new Set([
  "DEVICE_AUTH_REQUIRED",
])

function currentPlayerApiRoot() {
  return typeof window !== "undefined" && window.location.pathname === "/display"
    ? "/display-api"
    : `${backend}/player-api`
}

export function isPlayerPairingRequired(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const failure = error as { status?: unknown; code?: unknown }
  return (
    typeof failure.code === "string" &&
    pairingRequiredCodes.has(failure.code)
  )
}

export type PairingTicket = {
  ticketId: string
  pin: string
  expiresAt: string
  localOnly?: boolean
  reconnect?: boolean
  serverCount?: number
  state?: "pending" | "approved" | "claimed" | "rejected" | "revoked" | "expired"
}

type LocalStatus = {
  configured: boolean
  paired: boolean
  discovery: "searching" | "found" | "unavailable" | "ambiguous" | "secureTransportRequired"
  serverUrl?: string
  displayUrls?: string[]
  ticket: PairingTicket | null
}

interface HeartbeatCommand {
  id: string
  type: string
  payload?: Record<string, unknown>
}

interface HeartbeatResponse {
  commands?: HeartbeatCommand[]
  layoutRevision?: string | null
  calendarRevision?: string | null
  displaySettings?: Record<string, unknown>
  contentReplacement?: {
    publishedAt?: string
  } | null
  announcements?: unknown[]
  news?: unknown[]
  broadcast?: Record<string, unknown>
  logoBanner?: Record<string, unknown>
  weather?: unknown[]
}

export interface PlayerRuntime {
  bootstrap: {
    screen?: unknown
    layout?: unknown
    [key: string]: unknown
  }
  context: Record<string, unknown>
  offline: boolean
  savedAt: string
}

async function request<T>(
  path: string,
  init?: RequestInit,
  apiRoot = `${backend}/player-api`,
): Promise<T> {
  const response = await fetch(`${apiRoot}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  })
  const body = await response.json().catch(() => null)
  if (!response.ok)
    throw Object.assign(
      new Error(
        body?.error?.message || `Erreur Backend Lecteur ${response.status}`,
      ),
      {
        status: response.status,
        code: body?.error?.code,
        retryAfter: Number(response.headers.get("retry-after")) || undefined,
      },
    )
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(
      new Error("Le Backend Lecteur a renvoyé une réponse JSON invalide."),
      { status: 502, code: "PLAYER_RESPONSE_INVALID" },
    )
  }
  return body
}

export const getLocalStatus = () =>
  isCapacitorPlayer() ? getCapacitorStatus() : request<LocalStatus>("/status")
export const createPairing = () =>
  isCapacitorPlayer()
    ? createCapacitorPairing()
    : request<LocalStatus>("/pair/start", {
        method: "POST",
        body: JSON.stringify({}),
      })
export const pairingStatus = () =>
  isCapacitorPlayer()
    ? pollCapacitorPairing()
    : request<LocalStatus>("/pair/status")
export const resetPlayer = async () => {
  const status = await (isCapacitorPlayer()
    ? resetCapacitorPlayer()
    : request<LocalStatus>("/reset", { method: "POST" }))
  await clearMediaAssetCache()
  clearPlayerRuntimeSnapshot()
  return status
}
export const runtime = async () => {
  try {
    return isCapacitorPlayer()
      ? await getCapacitorRuntime()
      : await request<PlayerRuntime>("/runtime")
  } catch (error) {
    if (isPlayerPairingRequired(error)) {
      await clearMediaAssetCache()
      clearPlayerRuntimeSnapshot()
    }
    throw error
  }
}

export const createPlayerRealtimeTicket = async () =>
  typeof window !== "undefined" && window.location.pathname === "/display"
    ? fetch("/display-api/ws-ticket", {
        method: "POST",
        headers: { Accept: "application/json" },
      }).then(async (response) => {
        const body = await response.json().catch(() => null)
        if (!response.ok)
          throw Object.assign(new Error("Ticket temps réel indisponible."), {
            status: response.status,
          })
        return body as {
          ticket: string
          expiresInSeconds: number
          webSocketUrl?: string
        }
      })
    : isCapacitorPlayer()
    ? createCapacitorRealtimeTicket()
    : request<{ ticket: string; expiresInSeconds: number; webSocketUrl?: string }>("/ws-ticket", {
        method: "POST",
        body: JSON.stringify({}),
      }, currentPlayerApiRoot())

export const displayRuntime = async () => {
  const response = await fetch("/display-api/runtime", {
    headers: { Accept: "application/json" },
    cache: "no-store",
  })
  const body = await response.json().catch(() => null)
  if (!response.ok)
    throw Object.assign(
      new Error(body?.error?.message || `Affichage réseau ${response.status}`),
      { status: response.status },
    )
  return body as PlayerRuntime
}
export const rotatePlayerToken = async () => {
  try {
    return isCapacitorPlayer()
      ? await rotateCapacitorPlayerToken()
      : await request<{ renewed: boolean }>("/rotate-token", {
          method: "POST",
          body: JSON.stringify({}),
        }, currentPlayerApiRoot())
  } catch (error) {
    if (isPlayerPairingRequired(error)) {
      await clearMediaAssetCache()
      clearPlayerRuntimeSnapshot()
    }
    throw error
  }
}
export const getMediaAsset = async (assetId: string): Promise<Blob> => {
  if (!/^[\da-f-]{36}$/i.test(assetId))
    throw new Error("Identifiant de média invalide.")
  try {
    return await getMediaAssetWithCache(assetId, async () => {
      if (isCapacitorPlayer()) return getCapacitorMediaAsset(assetId)
      if (window.location.pathname === "/display") {
        const response = await fetch(
          `/display-api/assets/${encodeURIComponent(assetId)}/blob`,
          { cache: "no-store" },
        )
        if (!response.ok)
          throw Object.assign(new Error("Impossible de charger le média."), {
            status: response.status,
          })
        return response.blob()
      }
      const response = await fetch(
        `${backend}/player-api/assets/${encodeURIComponent(assetId)}/blob`,
      )
      if (!response.ok)
        throw Object.assign(new Error("Impossible de charger le média."), {
          status: response.status,
        })
      return response.blob()
    })
  } catch (error) {
    if (isPlayerPairingRequired(error)) {
      await clearMediaAssetCache()
      clearPlayerRuntimeSnapshot()
    }
    throw error
  }
}
export const heartbeat = async (
  layoutRevision: string | null,
  calendarRevision: string | null,
) => {
  try {
    return isCapacitorPlayer()
      ? await sendCapacitorHeartbeat(layoutRevision, calendarRevision)
      : await request<HeartbeatResponse>("/heartbeat", {
          method: "POST",
          body: JSON.stringify({
            currentLayoutRevision: layoutRevision,
            currentCalendarRevision: calendarRevision,
            telemetry: {
              online: navigator.onLine,
              viewport: `${innerWidth}x${innerHeight}`,
            },
          }),
        }, currentPlayerApiRoot())
  } catch (error) {
    if (isPlayerPairingRequired(error)) {
      await clearMediaAssetCache()
      clearPlayerRuntimeSnapshot()
    }
    throw error
  }
}
export const uploadPlayerLog = (entry: BufferedPlayerLog) => {
  const payload = {
    level: entry.level,
    source: entry.source,
    message: entry.message,
    context: {
      client: "player",
      clientTimestamp: entry.createdAt,
    },
  }
  if (isCapacitorPlayer()) return uploadCapacitorPlayerLog(payload)
  const init = {
    method: "POST",
    body: JSON.stringify(payload),
  }
  return request("/logs", init, currentPlayerApiRoot())
}
export const acknowledgeCommand = (
  commandId: string,
  success: boolean,
  message?: string,
) =>
  isCapacitorPlayer()
    ? acknowledgeCapacitorCommand(commandId, success, message)
    : request("/command-ack", {
        method: "POST",
        body: JSON.stringify({
          commandId,
          success,
          ...(message ? { result: { message } } : {}),
        }),
      }, currentPlayerApiRoot())
