import { Capacitor, CapacitorHttp, registerPlugin } from "@capacitor/core"
import type { PairingTicket } from "./player-api"
import {
  applyNativeDiscoveredServers,
  selectNativeDiscoveredServers,
  type NativeDiscoveredServer,
} from "./native-server-discovery"
import { requireSecurePlayerServerUrl } from "./server-url"

type NativeTicket = PairingTicket & {
  nonce: string
  serverUrl: string
  serverInstanceId: string | null
}
type DiscoveredService = {
  instanceId: string
  url: string
  secureOrigin?: string
}
type LanDiscoveryPlugin = {
  discover(): Promise<{ services: DiscoveredService[] }>
}

type Identity = {
  deviceId: string
  publicKey: string
  privateKey: CryptoKey
}

type EncryptedToken = {
  iv: number[]
  ciphertext: number[]
}

type PairClaimResponse = {
  deviceToken?: string
  token?: string
}

type NativeCommand = {
  id: string
  type: string
  payload?: Record<string, unknown>
}

type NativeHeartbeatResponse = {
  commands?: NativeCommand[]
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

type PlayerLogPayload = {
  level: "debug" | "info" | "warn" | "error"
  source: string
  message: string
  context: Record<string, unknown>
}

type NativeState = {
  serverUrl: string
  serverInstanceId: string | null
  discovery: "searching" | "found" | "unavailable" | "ambiguous" | "secureTransportRequired"
  identity: Identity | null
  token: EncryptedToken | null
  ticket: NativeTicket | null
  tickets: NativeTicket[]
  discoveredServers: NativeDiscoveredServer[]
  snapshot: {
    bootstrap: Record<string, unknown>
    context: Record<string, unknown>
    savedAt: string
  } | null
  encryptionKey: CryptoKey | null
}

type LocalStatus = {
  configured: boolean
  paired: boolean
  discovery: NativeState["discovery"]
  serverUrl?: string
  displayUrls?: string[]
  ticket: PairingTicket | null
}

const pairingRequiredCodes = new Set([
  "DEVICE_AUTH_REQUIRED",
])

function isPairingRequired(error: unknown) {
  if (!error || typeof error !== "object") return false
  const failure = error as { status?: unknown; code?: unknown }
  return (
    (typeof failure.code === "string" &&
      pairingRequiredCodes.has(failure.code))
  )
}

const databaseName = "dk-player"
const stateKey = "state"
const encoder = new TextEncoder()
const deploymentServerUrl = import.meta.env.VITE_DIGITAL_KIOSK_SERVER_URL || ""
const lanDiscovery = registerPlugin<LanDiscoveryPlugin>("LanDiscovery")
let statePromise: Promise<NativeState> | undefined
let discoveryPromise: Promise<void> | undefined

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore("data")
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function readState(): Promise<NativeState> {
  const database = await openDatabase()
  try {
    const stored = await new Promise<NativeState | undefined>(
      (resolve, reject) => {
        const request = database
          .transaction("data", "readonly")
          .objectStore("data")
          .get(stateKey)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      },
    )
    return stored
      ? (() => {
          const storedServerUrl = stored.serverUrl || ""
          const configuredUrlChanged =
            Boolean(deploymentServerUrl) &&
            Boolean(storedServerUrl) &&
            storedServerUrl !== deploymentServerUrl
          const storedTickets = stored.tickets?.length
            ? stored.tickets
            : stored.ticket
              ? [
                  {
                    ...stored.ticket,
                    serverUrl: stored.serverUrl,
                    serverInstanceId: stored.serverInstanceId,
                  },
                ]
              : []
          return {
            ...stored,
            serverUrl: deploymentServerUrl || storedServerUrl,
            serverInstanceId: deploymentServerUrl
              ? null
              : (stored.serverInstanceId ?? null),
            tickets: configuredUrlChanged ? [] : storedTickets,
            discoveredServers: deploymentServerUrl
              ? [{ instanceId: "", serverUrl: deploymentServerUrl }]
              : (stored.discoveredServers ?? []),
            discovery: deploymentServerUrl
              ? "found"
              : (stored.discovery ?? "searching"),
            ...(configuredUrlChanged
              ? { token: null, ticket: null, snapshot: null }
              : {}),
          }
        })()
      : {
          serverUrl: deploymentServerUrl,
          serverInstanceId: null,
          discovery: deploymentServerUrl ? "found" : "searching",
          identity: null,
          token: null,
          ticket: null,
          tickets: [],
          discoveredServers: deploymentServerUrl
            ? [{ instanceId: "", serverUrl: deploymentServerUrl }]
            : [],
          snapshot: null,
          encryptionKey: null,
        }
  } finally {
    database.close()
  }
}

async function getState() {
  statePromise ??= readState()
  return statePromise
}

async function persist() {
  const state = await getState()
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction("data", "readwrite")
      transaction.objectStore("data").put(state, stateKey)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    database.close()
  }
}

async function clearPairingCredentials(state: NativeState) {
  state.token = null
  state.ticket = null
  state.tickets = []
  state.snapshot = null
  await persist()
}

async function cryptoKey(state: NativeState) {
  if (!state.encryptionKey) {
    state.encryptionKey = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    )
  }
  return state.encryptionKey
}

async function encryptToken(state: NativeState, token: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await cryptoKey(state),
    encoder.encode(token),
  )
  state.token = {
    iv: Array.from(iv),
    ciphertext: Array.from(new Uint8Array(ciphertext)),
  }
}

async function decryptToken(state: NativeState) {
  if (!state.token) return null
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(state.token.iv) },
    await cryptoKey(state),
    new Uint8Array(state.token.ciphertext),
  )
  return new TextDecoder().decode(plaintext)
}

async function ensureIdentity(state: NativeState) {
  if (
    state.identity?.privateKey.algorithm.name === "RSASSA-PKCS1-v1_5" &&
    state.identity.publicKey.startsWith("-----BEGIN PUBLIC KEY-----")
  )
    return state.identity
  if (state.identity) {
    state.identity = null
    state.ticket = null
    state.tickets = []
    await persist()
  }
  const pair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    false,
    ["sign", "verify"],
  )) as CryptoKeyPair
  const publicKey = await crypto.subtle.exportKey("spki", pair.publicKey)
  const publicKeyBase64 = btoa(
    String.fromCharCode(...new Uint8Array(publicKey)),
  ).replace(/.{64}/g, "$&\n")
  state.identity = {
    deviceId: crypto.randomUUID(),
    publicKey: `-----BEGIN PUBLIC KEY-----\n${publicKeyBase64}\n-----END PUBLIC KEY-----`,
    privateKey: pair.privateKey,
  }
  await persist()
  return state.identity
}

function localStatus(state: NativeState): LocalStatus {
  const tickets = state.tickets.length
    ? state.tickets
    : state.ticket
      ? [state.ticket]
      : []
  const isTerminal = (ticket: NativeTicket) =>
    ["expired", "rejected", "revoked"].includes(ticket.state || "")
  const visibleTicket =
    tickets.find((ticket) => !isTerminal(ticket)) ?? tickets[0]
  const hasActiveTicket = tickets.some((ticket) => !isTerminal(ticket))
  return {
    configured: Boolean(
      state.serverUrl || state.discoveredServers.length || tickets.length,
    ),
    paired: Boolean(state.token),
    discovery: state.discovery,
    serverUrl: state.serverUrl,
    ticket: visibleTicket
      ? {
          ticketId: visibleTicket.ticketId,
          pin: visibleTicket.pin,
          expiresAt: visibleTicket.expiresAt,
          serverCount: tickets.length,
          state: hasActiveTicket
            ? "pending"
            : tickets.some((ticket) => ticket.state === "rejected")
              ? "rejected"
              : tickets.some((ticket) => ticket.state === "revoked")
                ? "revoked"
                : "expired",
        }
      : null,
  }
}

function parseBody(body: unknown) {
  if (typeof body !== "string") return body
  try {
    return JSON.parse(body)
  } catch {
    return body
  }
}

async function central<T>(
  path: string,
  options: {
    method?: string
    body?: Record<string, unknown>
    headers?: Record<string, string>
  } = {},
  authenticated = false,
  serverUrl?: string,
): Promise<T> {
  const state = await getState()
  const targetServerUrl = serverUrl || state.serverUrl
  if (!targetServerUrl)
    throw Object.assign(new Error("Serveur central non configuré."), {
      status: 409,
    })
  requireSecurePlayerServerUrl(targetServerUrl)
  const token = authenticated ? await decryptToken(state) : null
  let response
  try {
    response = await CapacitorHttp.request({
      url: `${targetServerUrl}${path}`,
      method: options.method ?? "GET",
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Device ${token}` } : {}),
        ...options.headers,
      },
      ...(options.body ? { data: options.body } : {}),
      connectTimeout: 10_000,
      readTimeout: 10_000,
    })
  } catch (error) {
    if (!deploymentServerUrl && !serverUrl) await getCapacitorStatus()
    throw error
  }
  const body = parseBody(response.data) as {
    data?: T
    error?: { code?: string; message?: string }
  } | T
  if (response.status < 200 || response.status >= 300) {
    const retryAfter = Number(
      Object.entries(response.headers ?? {}).find(
        ([key]) => key.toLowerCase() === "retry-after",
      )?.[1],
    )
    const failure = Object.assign(
      new Error(
        (body as { error?: { message?: string } })?.error?.message ??
          `Erreur serveur ${response.status}`,
      ),
      {
        status: response.status,
        code: (body as { error?: { code?: string } })?.error?.code,
        retryAfter: retryAfter || undefined,
      },
    )
    if (authenticated && isPairingRequired(failure))
      await clearPairingCredentials(state)
    throw failure
  }
  return ((body as { data?: T })?.data ?? body) as T
}

async function startPairing() {
  const state = await getState()
  const identity = await ensureIdentity(state)
  const targets = deploymentServerUrl
    ? [{ instanceId: null, serverUrl: state.serverUrl }]
    : state.discoveredServers.length
      ? state.discoveredServers
      : state.serverUrl
        ? [{ instanceId: state.serverInstanceId, serverUrl: state.serverUrl }]
        : []
  if (targets.length === 0)
    throw Object.assign(new Error("Aucun serveur Digital Kiosk découvert."), {
      status: 409,
    })

  const results = await Promise.all(
    targets.map(async (target) => {
      try {
        const ticket = await central<NativeTicket>(
          "/api/player/pair/init",
          {
            method: "POST",
            body: {
              deviceId: identity.deviceId,
              deviceName: `DK Player (${Capacitor.getPlatform()})`,
              platform: Capacitor.getPlatform(),
              publicKey: identity.publicKey,
              ...(target.instanceId ? { instanceId: target.instanceId } : {}),
            },
          },
          false,
          target.serverUrl,
        )
        return {
          ticket: {
            ...ticket,
            serverUrl: target.serverUrl,
            serverInstanceId: target.instanceId,
            ticketId: ticket.ticketId,
            nonce: ticket.nonce,
            expiresAt: ticket.expiresAt,
            reconnect: ticket.reconnect === true,
            state: "pending" as const,
          },
        }
      } catch (error) {
        console.error(
          `Player pairing request failed for ${target.serverUrl}:`,
          error,
        )
        return { error }
      }
    }),
  )
  const tickets = results.flatMap((result) =>
    result.ticket ? [result.ticket] : [],
  )
  if (tickets.length === 0)
    throw results.find((result) => "error" in result)?.error ??
      new Error("Aucun serveur Digital Kiosk ne répond.")
  state.tickets = tickets
  state.ticket = tickets[0]
  await persist()
  return localStatus(state)
}

async function pollPairing() {
  const state = await getState()
  const tickets = state.tickets.length
    ? state.tickets
    : state.ticket
      ? [state.ticket]
      : []
  if (tickets.length === 0) return localStatus(state)
  let successfulStatusChecks = 0
  let firstError: unknown
  for (const ticket of tickets) {
    if (["expired", "rejected", "revoked"].includes(ticket.state || ""))
      continue
    const serverUrl = ticket.serverUrl || state.serverUrl
    try {
      const query = new URLSearchParams({
        ticketId: ticket.ticketId,
        nonce: ticket.nonce,
      })
      const result = await central<{
        ticket?: { state?: string }
        status?: string
        state?: string
        approved?: boolean
      }>(`/api/player/pair/status?${query}`, {}, false, serverUrl)
      successfulStatusChecks += 1
      const status = String(
        result.ticket?.state ?? result.status ?? result.state ?? "",
      )
      if (status === "approved" || result.approved) {
        ticket.state = "approved"
        const identity = await ensureIdentity(state)
        const message = `${ticket.ticketId}.${ticket.nonce}.${identity.deviceId}`
        const proof = btoa(
          String.fromCharCode(
            ...new Uint8Array(
              await crypto.subtle.sign(
                { name: "RSASSA-PKCS1-v1_5" },
                identity.privateKey,
                encoder.encode(message),
              ),
            ),
          ),
        )
        const claim = await central<PairClaimResponse>(
          "/api/player/pair/claim",
          {
            method: "POST",
            body: {
              ticketId: ticket.ticketId,
              pin: ticket.pin,
              nonce: ticket.nonce,
              deviceId: identity.deviceId,
              proof,
            },
          },
          false,
          serverUrl,
        )
        const token = claim.deviceToken ?? claim.token
        if (!token) throw new Error("Jeton Player absent de la réponse.")
        await encryptToken(state, token)
        state.serverUrl = serverUrl
        state.serverInstanceId = ticket.serverInstanceId ?? null
        state.discovery = "found"
        state.ticket = null
        state.tickets = []
        await persist()
        return localStatus(state)
      }
      if (status === "expired") ticket.state = "expired"
      else if (status === "rejected") ticket.state = "rejected"
      else if (status === "revoked") ticket.state = "revoked"
      else if (status === "pending") ticket.state = "pending"
    } catch (error) {
      firstError ??= error
      console.error(`Player pairing status failed for ${serverUrl}:`, error)
    }
  }
  if (successfulStatusChecks === 0 && firstError) throw firstError
  const activeTickets = tickets.filter(
    (ticket) => !["expired", "rejected", "revoked"].includes(ticket.state || ""),
  )
  if (
    activeTickets.length === 0 &&
    tickets.every((ticket) => ticket.state === "expired")
  )
    return startPairing()
  state.tickets = tickets
  state.ticket = activeTickets[0] ?? tickets[0]
  await persist()
  return localStatus(state)
}

export const isCapacitorPlayer = () => Capacitor.isNativePlatform()

async function discoverLanServer(state: NativeState) {
  try {
    const { services } = await lanDiscovery.discover()
    const discovery = selectNativeDiscoveredServers(services ?? [])
    applyNativeDiscoveredServers(
      state,
      discovery.servers,
      discovery.secureTransportRequired,
    )
    const requestedServers = new Set(
      state.tickets.map(
        (ticket) => `${ticket.serverInstanceId ?? ""}\0${ticket.serverUrl}`,
      ),
    )
    if (
      !state.token &&
      state.tickets.length > 0 &&
      discovery.servers.some(
        (server) =>
          !requestedServers.has(`${server.instanceId}\0${server.serverUrl}`),
      )
    ) {
      await startPairing()
    }
    await persist()
  } catch {
    applyNativeDiscoveredServers(state, [])
    await persist()
  }
}

export async function getCapacitorStatus() {
  const state = await getState()
  if (!deploymentServerUrl) {
    discoveryPromise ??= discoverLanServer(state).finally(() => {
      discoveryPromise = undefined
    })
    await discoveryPromise
  }
  return localStatus(state)
}

export async function uploadCapacitorPlayerLog(payload: PlayerLogPayload) {
  const state = await getState()
  try {
    return await central("/api/logs", { method: "POST", body: payload }, true)
  } catch (error) {
    if ((error as { status?: number }).status === 401) {
      state.token = null
      state.ticket = null
      state.tickets = []
      state.snapshot = null
      await persist()
    }
    throw error
  }
}

export async function createCapacitorPairing() {
  return startPairing()
}

export async function pollCapacitorPairing() {
  return pollPairing()
}

export async function resetCapacitorPlayer() {
  const state = await getState()
  state.token = null
  state.ticket = null
  state.tickets = []
  state.snapshot = null
  await persist()
  return localStatus(state)
}

export async function rotateCapacitorPlayerToken() {
  const state = await getState()
  const identity = await ensureIdentity(state)
  if (!state.token)
    throw Object.assign(new Error("Player non associé."), { status: 401 })
  try {
    const challenge = await central<{
      challengeId: string
      nonce: string
      deviceId: string
      screenId: string
    }>("/api/player/renew-challenge", { method: "POST", body: {} }, true)
    if (
      challenge.deviceId !== identity.deviceId ||
      !challenge.challengeId ||
      !challenge.nonce ||
      !challenge.screenId
    )
      throw new Error("Défi de renouvellement invalide.")
    const message = `${challenge.challengeId}.${challenge.nonce}.${identity.deviceId}.${challenge.screenId}`
    const signature = await crypto.subtle.sign(
      { name: "RSASSA-PKCS1-v1_5" },
      identity.privateKey,
      encoder.encode(message),
    )
    const proof = btoa(String.fromCharCode(...new Uint8Array(signature)))
    const result = await central<{ deviceToken?: string; token?: string }>(
      "/api/player/rotate-token",
      {
        method: "POST",
        body: {
          challengeId: challenge.challengeId,
          nonce: challenge.nonce,
          proof,
        },
      },
      true,
    )
    const token = result.deviceToken ?? result.token
    if (!token) throw new Error("Jeton renouvelé absent de la réponse.")
    await encryptToken(state, token)
    await persist()
    return { renewed: true }
  } catch (error) {
    if ((error as { status?: number }).status === 401) {
      state.token = null
      state.ticket = null
      state.tickets = []
      state.snapshot = null
      await persist()
    }
    throw error
  }
}

export async function createCapacitorRealtimeTicket(): Promise<{
  ticket: string
  expiresInSeconds: number
  webSocketUrl: string
}> {
  const state = await getState()
  const result = await central<{ ticket: string; expiresInSeconds: number }>(
    "/api/player/ws-ticket",
    { method: "POST", body: {} },
    true,
  )
  const httpUrl = new URL(state.serverUrl)
  httpUrl.protocol = httpUrl.protocol === "https:" ? "wss:" : "ws:"
  httpUrl.pathname = "/ws/player-sync"
  httpUrl.search = ""
  return { ...result, webSocketUrl: httpUrl.toString() }
}

export async function getCapacitorRuntime() {
  const state = await getState()
  try {
    await central("/api/player/authorize", {}, true)
    const [bootstrap, context] = await Promise.all([
      central<Record<string, unknown>>(
        "/api/player/bootstrap",
        {
          headers: {
            "X-DK-Player-Version": "2.0.0",
            "X-DK-Player-Protocol": "1",
          },
        },
        true,
      ),
      central<Record<string, unknown>>("/api/player/context", {}, true),
    ])
    state.snapshot = { bootstrap, context, savedAt: new Date().toISOString() }
    await persist()
    return { ...state.snapshot, offline: false }
  } catch (error) {
    if ((error as { status?: number }).status === 401) {
      state.token = null
      state.ticket = null
      state.tickets = []
      state.snapshot = null
      await persist()
      throw error
    }
    if (
      state.snapshot &&
      Date.now() - Date.parse(state.snapshot.savedAt) < 7 * 86_400_000
    )
      return { ...state.snapshot, offline: true }
    throw error
  }
}

export async function getCapacitorMediaAsset(assetId: string): Promise<Blob> {
  const state = await getState()
  if (!state.serverUrl) {
    throw Object.assign(new Error("Player non associé."), { status: 401 })
  }
  requireSecurePlayerServerUrl(state.serverUrl)
  const token = await decryptToken(state)
  if (!token) {
    throw Object.assign(new Error("Player non associé."), { status: 401 })
  }
  const response = await CapacitorHttp.request({
    url: `${state.serverUrl}/api/assets/${encodeURIComponent(assetId)}/blob`,
    method: "GET",
    headers: {
      Accept: "*/*",
      Authorization: `Device ${token}`,
    },
    responseType: "blob",
    connectTimeout: 10_000,
    readTimeout: 30_000,
  })
  if (response.status < 200 || response.status >= 300) {
    if (response.status === 401) {
      state.token = null
      state.ticket = null
      state.tickets = []
      state.snapshot = null
      await persist()
    }
    throw Object.assign(new Error("Impossible de charger le média."), {
      status: response.status,
    })
  }
  const contentType = Object.entries(response.headers ?? {}).find(
    ([key]) => key.toLowerCase() === "content-type",
  )?.[1]
  if (response.data instanceof Blob) return response.data
  if (response.data instanceof ArrayBuffer)
    return new Blob([response.data], { type: contentType })
  throw new Error("Réponse de média invalide.")
}

export async function sendCapacitorHeartbeat(
  currentLayoutRevision: string | null,
  currentCalendarRevision: string | null,
) {
  const state = await getState()
  try {
    const identity = await ensureIdentity(state)
    return await central<NativeHeartbeatResponse>(
      "/api/player/heartbeat",
      {
        method: "POST",
        body: {
          deviceId: identity.deviceId,
          status: navigator.onLine ? "online" : "degraded",
          playerVersion: "2.0.0",
          currentLayoutRevision,
          currentCalendarRevision,
          metrics: {
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
          },
        },
      },
      true,
    )
  } catch (error) {
    if ((error as { status?: number }).status === 401) {
      state.token = null
      state.snapshot = null
      await persist()
    }
    throw error
  }
}

export async function acknowledgeCapacitorCommand(
  commandId: string,
  success: boolean,
  message?: string,
) {
  return central(
    "/api/player/command-ack",
    {
      method: "POST",
      body: {
        commandId,
        success,
        ...(message ? { result: { message } } : {}),
      },
    },
    true,
  )
}
