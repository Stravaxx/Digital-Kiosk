import { createServer } from "node:http"
import Bonjour from "bonjour-service"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import {
  constants,
  createCipheriv,
  createDecipheriv,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
} from "node:crypto"
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises"
import { networkInterfaces, platform, hostname } from "node:os"
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path"
import {
  assertSecureServerUrl,
  applyDiscoveredServer,
  getPairingTargets,
  initializePairingTickets,
  listDiscoveredServers,
  selectDiscoveredServer,
} from "./server-discovery.mjs"

const port = Number(process.env.PLAYER_BACKEND_PORT || 4175)
const displayPort = Number(process.env.PLAYER_DISPLAY_PORT ?? 4176)
const displayHost = process.env.PLAYER_DISPLAY_HOST || "0.0.0.0"
const allowedOrigins = new Set(
  String(process.env.PLAYER_BACKEND_ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => {
      const origin = new URL(value)
      if (
        !["http:", "https:"].includes(origin.protocol) ||
        origin.origin !== value ||
        origin.username ||
        origin.password
      ) {
        throw new Error(
          "PLAYER_BACKEND_ALLOWED_ORIGINS doit contenir des origines HTTP(S) valides.",
        )
      }
      return origin.origin
    }),
)
const allowedOriginHosts = new Set(
  [...allowedOrigins].map((origin) => new URL(origin).host),
)
const dataDir =
  process.env.PLAYER_DATA_DIR || join(process.cwd(), ".player-data")
const stateFile = join(dataDir, "state.json")
const secretFile = join(dataDir, "secret.key")
const configuredServerUrl = process.env.DIGITAL_KIOSK_SERVER_URL || ""
const includeDiscoveredServers =
  process.env.PLAYER_DISCOVER_ALL_SERVERS === "true"
const pairingRequiredCodes = new Set([
  "DEVICE_AUTH_REQUIRED",
  "DEVICE_KEY_UNAVAILABLE",
])
let state = {
  serverUrl: configuredServerUrl,
  serverInstanceId: null,
  discovery: "searching",
  identity: null,
  token: null,
  ticket: null,
  tickets: [],
  discoveredServers: [],
  snapshot: null,
}

await mkdir(dataDir, { recursive: true, mode: 0o700 })
if (platform() !== "win32") await chmod(dataDir, 0o700)
try {
  state = { ...state, ...JSON.parse(await readFile(stateFile, "utf8")) }
  if (platform() !== "win32") await chmod(stateFile, 0o600)
} catch (error) {
  if (error.code !== "ENOENT") throw error
}
state.tickets = Array.isArray(state.tickets)
  ? state.tickets
  : state.ticket
    ? [
        {
          ...state.ticket,
          serverUrl: state.serverUrl,
          serverInstanceId: state.serverInstanceId,
        },
      ]
    : []
state.discoveredServers = Array.isArray(state.discoveredServers)
  ? state.discoveredServers
  : []
if (configuredServerUrl) {
  if (state.serverUrl && state.serverUrl !== configuredServerUrl) {
    state.token = null
    state.ticket = null
    state.tickets = []
    state.snapshot = null
  }
  state.serverUrl = configuredServerUrl
  state.serverInstanceId = null
  state.discovery = "found"
  state.discoveredServers = [{ instanceId: null, serverUrl: configuredServerUrl }]
} else {
  state.serverUrl ||= ""
  state.discoveredServers = []
}

async function secret() {
  let value
  try {
    value = await readFile(secretFile)
  } catch (error) {
    if (error.code !== "ENOENT") throw error
    value = randomBytes(32)
    await writeFile(secretFile, value, { mode: 0o600 })
  }
  if (platform() !== "win32") await chmod(secretFile, 0o600)
  return value
}

async function encrypt(value) {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", await secret(), iv)
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ])
  return [
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    encrypted.toString("base64"),
  ].join(".")
}

async function decrypt(value) {
  const [iv, tag, encrypted] = value
    .split(".")
    .map((part) => Buffer.from(part, "base64"))
  const decipher = createDecipheriv("aes-256-gcm", await secret(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
    "utf8",
  )
}

async function persist() {
  await writeFile(stateFile, JSON.stringify(state, null, 2), { mode: 0o600 })
  if (platform() !== "win32") await chmod(stateFile, 0o600)
}

async function ensureIdentity() {
  if (state.identity) {
    if (!state.identity.publicKey.includes("BEGIN PUBLIC KEY")) {
      state.identity.publicKey = createPublicKey({
        key: Buffer.from(state.identity.publicKey, "base64"),
        format: "der",
        type: "spki",
      })
        .export({ type: "spki", format: "pem" })
        .toString()
      await persist()
    }
    return state.identity
  }
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  })
  state.identity = {
    deviceId: randomUUID(),
    publicKey,
    privateKey,
  }
  await persist()
  return state.identity
}

async function central(
  path,
  options = {},
  authenticated = false,
  serverUrl = state.serverUrl,
) {
  if (!serverUrl)
    throw Object.assign(new Error("Serveur central non configuré."), {
      status: 409,
    })
  assertSecureServerUrl(serverUrl)
  const token = authenticated && state.token ? await decrypt(state.token) : null
  const response = await fetch(`${serverUrl}${path}`, {
    ...options,
    redirect: "error",
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Device ${token}` } : {}),
      ...options.headers,
    },
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const failure = Object.assign(
      new Error(body?.error?.message || `Erreur serveur ${response.status}`),
      {
        status: response.status,
        body,
        retryAfter: Number(response.headers.get("retry-after")) || undefined,
      },
    )
    if (
      authenticated &&
      pairingRequiredCodes.has(failure.body?.error?.code)
    ) {
      await invalidateCredentials()
    }
    throw failure
  }
  return body?.data ?? body
}

async function startPairing() {
  const identity = await ensureIdentity()
  const targets = getPairingTargets(
    configuredServerUrl,
    state.discoveredServers.length
      ? state.discoveredServers
      : state.serverUrl
        ? [{ instanceId: state.serverInstanceId, serverUrl: state.serverUrl }]
        : [],
    includeDiscoveredServers,
  )
  if (targets.length === 0)
    throw Object.assign(new Error("Aucun serveur Digital Kiosk découvert."), {
      status: 409,
    })

  const tickets = await initializePairingTickets(targets, async (target) => {
    try {
      const ticket = await central(
        "/api/player/pair/init",
        {
          method: "POST",
          body: JSON.stringify({
            deviceId: identity.deviceId,
            deviceName: hostname(),
            platform: process.env.PLAYER_PLATFORM || platform(),
            publicKey: identity.publicKey,
            ...(target.instanceId ? { instanceId: target.instanceId } : {}),
          }),
        },
        false,
        target.serverUrl,
      )
      return {
        ticketId: ticket.ticketId || ticket.ticket,
        pin: ticket.pin,
        nonce: ticket.nonce,
        expiresAt: ticket.expiresAt || ticket.expiration,
        reconnect: ticket.reconnect === true,
      }
    } catch (error) {
      console.error(
        `Player pairing request failed for ${target.serverUrl}:`,
        error,
      )
      throw error
    }
  })
  state.tickets = tickets
  state.ticket = tickets[0]
  await persist()
  return publicStatus()
}

function pairingTickets() {
  if (state.tickets.length > 0) return state.tickets
  return state.ticket
    ? [
        {
          ...state.ticket,
          serverUrl: state.serverUrl,
          serverInstanceId: state.serverInstanceId,
        },
      ]
    : []
}

function isTerminalTicket(ticket) {
  return ["expired", "rejected", "revoked"].includes(ticket.state)
}

async function pollPairing() {
  const tickets = pairingTickets()
  if (tickets.length === 0) return publicStatus()
  let successfulStatusChecks = 0
  let firstError
  for (const ticket of tickets) {
    if (isTerminalTicket(ticket)) continue
    const serverUrl = ticket.serverUrl || state.serverUrl
    try {
      const query = new URLSearchParams({
        ticketId: ticket.ticketId,
        nonce: ticket.nonce,
      })
      const result = await central(
        `/api/player/pair/status?${query}`,
        {},
        false,
        serverUrl,
      )
      successfulStatusChecks += 1
      const status = String(
        result.ticket?.state ?? result.status ?? result.state ?? "",
      )
      if (status === "approved" || result.approved === true) {
        ticket.state = "approved"
        const identity = await ensureIdentity()
        const message = `${ticket.ticketId}.${ticket.nonce}.${identity.deviceId}`
        const proof = sign("sha256", Buffer.from(message), {
          key: identity.privateKey,
          padding: constants.RSA_PKCS1_PSS_PADDING,
          saltLength: 32,
        }).toString("base64")
        const claim = await central(
          "/api/player/pair/claim",
          {
            method: "POST",
            body: JSON.stringify({
              ticketId: ticket.ticketId,
              pin: ticket.pin,
              nonce: ticket.nonce,
              deviceId: identity.deviceId,
              proof,
            }),
          },
          false,
          serverUrl,
        )
        const token = claim.deviceToken || claim.token
        if (!token) throw new Error("Jeton Player absent de la réponse.")
        state.token = await encrypt(token)
        state.serverUrl = serverUrl
        state.serverInstanceId = ticket.serverInstanceId
        state.discovery = "found"
        state.ticket = null
        state.tickets = []
        await persist()
        return publicStatus()
      }
      if (["expired", "rejected", "revoked"].includes(status))
        ticket.state = status
      else if (status === "pending") ticket.state = "pending"
    } catch (error) {
      firstError ??= error
      console.error(`Player pairing status failed for ${serverUrl}:`, error)
    }
  }
  if (successfulStatusChecks === 0 && firstError) throw firstError
  const activeTickets = tickets.filter((ticket) => !isTerminalTicket(ticket))
  if (
    activeTickets.length === 0 &&
    tickets.every((ticket) => ticket.state === "expired")
  )
    return startPairing()
  state.tickets = tickets
  state.ticket = activeTickets[0] ?? tickets[0]
  await persist()
  return publicStatus()
}

function publicStatus() {
  const displayAddress = displayServer?.address()
  const activeDisplayPort =
    displayAddress && typeof displayAddress !== "string"
      ? displayAddress.port
      : displayPort
  const displayUrls =
    displayHost === "0.0.0.0" || displayHost === "::"
      ? Object.values(networkInterfaces())
          .flatMap((addresses) => addresses || [])
          .filter(
            (address) =>
              address.family === "IPv4" &&
              !address.internal &&
              address.address !== "0.0.0.0",
          )
          .map(
            (address) =>
              `http://${address.address}:${activeDisplayPort}/display`,
          )
      : []
  const tickets = pairingTickets()
  const visibleTicket =
    tickets.find((ticket) => !isTerminalTicket(ticket)) ?? tickets[0]
  const hasActiveTicket = tickets.some((ticket) => !isTerminalTicket(ticket))
  const aggregateTicketState = hasActiveTicket
    ? "pending"
    : tickets.some((ticket) => ticket.state === "rejected")
      ? "rejected"
      : tickets.some((ticket) => ticket.state === "revoked")
        ? "revoked"
        : tickets.length > 0
          ? "expired"
          : null
  return {
    configured: Boolean(
      state.serverUrl || state.discoveredServers.length || tickets.length,
    ),
    serverUrl: state.serverUrl,
    discovery: state.discovery,
    paired: Boolean(state.token),
    displayUrls,
    ticket: visibleTicket && {
      ticketId: visibleTicket.ticketId,
      pin: visibleTicket.pin,
      expiresAt: visibleTicket.expiresAt,
      reconnect: visibleTicket.reconnect === true,
      serverCount: tickets.length,
      state: aggregateTicketState,
    },
  }
}

async function readBody(request, maxBytes = 1_000_000) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > maxBytes) {
      throw Object.assign(new Error("La requête est trop volumineuse."), {
        status: 413,
      })
    }
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"))
  } catch {
    throw Object.assign(new Error("Le corps JSON est invalide."), {
      status: 400,
    })
  }
}

function reply(response, status, body, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    ...headers,
  })
  response.end(JSON.stringify(body))
}

async function serveStatic(pathname, response) {
  const dist = resolve(
    process.env.PLAYER_DIST_DIR || join(process.cwd(), "dist"),
  )
  const requested = pathname === "/display" ? "/" : pathname
  let file = resolve(dist, requested === "/" ? "index.html" : `.${requested}`)
  const relativeFile = relative(dist, file)
  if (
    relativeFile === ".." ||
    relativeFile.startsWith(`..${sep}`) ||
    isAbsolute(relativeFile)
  ) {
    reply(response, 403, {
      error: { code: "FORBIDDEN", message: "Chemin interdit." },
    })
    return
  }
  let content
  try {
    content = await readFile(file)
  } catch {
    file = join(dist, "index.html")
    content = await readFile(file)
  }
  const types = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".woff2": "font/woff2",
  }
  response.writeHead(200, {
    "Cache-Control": "no-store",
    "Content-Type": types[extname(file)] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
  })
  response.end(content)
}

async function invalidateCredentials() {
  state.token = null
  state.ticket = null
  state.tickets = []
  state.snapshot = null
  await persist()
}

async function loadAuthorizedSnapshot() {
  await central("/api/player/authorize", {}, true)
  const [bootstrap, context] = await Promise.all([
    central("/api/player/bootstrap", {}, true),
    central("/api/player/context", {}, true),
  ])
  state.snapshot = {
    bootstrap,
    context,
    savedAt: new Date().toISOString(),
  }
  await persist()
  return state.snapshot
}

async function forwardPlayerLog(request) {
  if (!state.token) {
    throw Object.assign(new Error("Player non associé."), { status: 401 })
  }
  const body = await readBody(request, 16_384)
  if (
    !body ||
    typeof body !== "object" ||
    !["debug", "info", "warn", "error"].includes(body.level) ||
    typeof body.source !== "string" ||
    !body.source.trim() ||
    body.source.length > 120 ||
    typeof body.message !== "string" ||
    !body.message.trim() ||
    body.message.length > 2_000 ||
    (body.context !== undefined &&
      (!body.context ||
        typeof body.context !== "object" ||
        Array.isArray(body.context)))
  ) {
    throw Object.assign(new Error("Entrée de journal invalide."), {
      status: 400,
    })
  }
  await central(
    "/api/logs",
    {
      method: "POST",
      body: JSON.stringify({
        level: body.level,
        source: body.source.trim(),
        message: body.message.trim(),
        context: body.context || {},
      }),
    },
    true,
  )
}

async function rotatePlayerToken() {
  try {
    const identity = await ensureIdentity()
    const challenge = await central(
      "/api/player/renew-challenge",
      { method: "POST", body: JSON.stringify({}) },
      true,
    )
    if (
      challenge.deviceId !== identity.deviceId ||
      typeof challenge.challengeId !== "string" ||
      typeof challenge.nonce !== "string" ||
      typeof challenge.screenId !== "string"
    )
      throw new Error("Défi de renouvellement invalide.")
    const message = `${challenge.challengeId}.${challenge.nonce}.${identity.deviceId}.${challenge.screenId}`
    const proof = sign("sha256", Buffer.from(message), {
      key: identity.privateKey,
      padding: constants.RSA_PKCS1_PSS_PADDING,
      saltLength: 32,
    }).toString("base64")
    const rotated = await central(
      "/api/player/rotate-token",
      {
        method: "POST",
        body: JSON.stringify({
          challengeId: challenge.challengeId,
          nonce: challenge.nonce,
          proof,
        }),
      },
      true,
    )
    const token = rotated.deviceToken || rotated.token
    if (!token) throw new Error("Jeton renouvelé absent de la réponse.")
    state.token = await encrypt(token)
    await persist()
    return { renewed: true }
  } catch (error) {
    if (error.status === 401) await invalidateCredentials()
    throw error
  }
}

async function createRealtimeTicket() {
  if (!state.token) {
    throw Object.assign(new Error("Player non associé."), { status: 401 })
  }
  const result = await central(
    "/api/player/ws-ticket",
    { method: "POST", body: "{}" },
    true,
  )
  const socketUrl = new URL(state.serverUrl)
  socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:"
  socketUrl.pathname = "/ws/player-sync"
  socketUrl.search = ""
  return { ...result, webSocketUrl: socketUrl.toString() }
}

async function forwardPlayerHeartbeat(request) {
  const identity = await ensureIdentity()
  const body = await readBody(request)
  const telemetry = body.telemetry || {}
  const [viewportWidth, viewportHeight] = String(telemetry.viewport || "")
    .split("x")
    .map(Number)
  try {
    return await central(
      "/api/player/heartbeat",
      {
        method: "POST",
        body: JSON.stringify({
          deviceId: identity.deviceId,
          status: telemetry.online === false ? "degraded" : "online",
          playerVersion: "2.0.0",
          ...(typeof body.currentLayoutRevision === "string" ||
          body.currentLayoutRevision === null
            ? { currentLayoutRevision: body.currentLayoutRevision }
            : {}),
          ...(typeof body.currentCalendarRevision === "string" ||
          body.currentCalendarRevision === null
            ? { currentCalendarRevision: body.currentCalendarRevision }
            : {}),
          metrics: {
            viewportWidth: Number.isFinite(viewportWidth) ? viewportWidth : 0,
            viewportHeight: Number.isFinite(viewportHeight) ? viewportHeight : 0,
          },
        }),
      },
      true,
    )
  } catch (error) {
    if (error.status === 401) await invalidateCredentials()
    throw error
  }
}

async function forwardPlayerCommandAck(request) {
  try {
    return await central(
      "/api/player/command-ack",
      { method: "POST", body: JSON.stringify(await readBody(request)) },
      true,
    )
  } catch (error) {
    if (error.status === 401) await invalidateCredentials()
    throw error
  }
}

async function proxyMedia(assetId, response, headers = {}) {
  if (!state.serverUrl || !state.token) {
    reply(response, 401, { error: { message: "Player non associé." } }, headers)
    return
  }
  assertSecureServerUrl(state.serverUrl)
  const token = await decrypt(state.token)
  const upstream = await fetch(
    `${state.serverUrl.replace(/\/+$/, "")}/api/assets/${assetId}/blob`,
    {
      redirect: "error",
      headers: { Accept: "*/*", Authorization: `Device ${token}` },
    },
  )
  if (!upstream.ok) {
    const body = await upstream.json().catch(() => null)
    if (
      upstream.status === 401 ||
      pairingRequiredCodes.has(body?.error?.code)
    ) {
      await invalidateCredentials()
    }
    reply(
      response,
      upstream.status,
      body || { error: { message: "Impossible de charger le média." } },
      headers,
    )
    return
  }
  if (!upstream.body) {
    reply(response, 502, { error: { message: "Réponse média vide." } }, headers)
    return
  }
  response.writeHead(200, {
    ...headers,
    "Cache-Control": "no-store",
    "Content-Type":
      upstream.headers.get("content-type") || "application/octet-stream",
    ...(upstream.headers.get("content-length")
      ? { "Content-Length": upstream.headers.get("content-length") }
      : {}),
    "X-Content-Type-Options": "nosniff",
  })
  await pipeline(Readable.fromWeb(upstream.body), response)
}

const server = createServer(async (request, response) => {
  const requestPath = new URL(request.url || "/", "http://127.0.0.1").pathname
  const isPlayerApi =
    requestPath === "/player-api" || requestPath.startsWith("/player-api/")
  const origin = request.headers.origin
  const isAllowedOrigin =
    typeof origin === "string" && allowedOrigins.has(origin)
  const isAllowedSameOriginRequest =
    origin === undefined &&
    request.headers["sec-fetch-site"] === "same-origin" &&
    typeof request.headers.host === "string" &&
    allowedOriginHosts.has(request.headers.host.toLowerCase())
  const corsHeaders = isAllowedOrigin
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        Vary: "Origin",
      }
    : {}
  const sendReply = (status, body, headers = {}) =>
    reply(response, status, body, { ...corsHeaders, ...headers })
  if (isPlayerApi && !isAllowedOrigin && !isAllowedSameOriginRequest)
    return sendReply(403, {
      error: {
        code: "ORIGIN_DENIED",
        message: "Origine du Player non autorisée.",
      },
    })
  if (isPlayerApi && request.method === "OPTIONS") return sendReply(204, {})
  try {
    if (request.url === "/player-api/status" && request.method === "GET")
      return sendReply(200, publicStatus())
    if (request.url === "/player-api/pair/start" && request.method === "POST")
      return sendReply(200, await startPairing())
    if (request.url === "/player-api/pair/status" && request.method === "GET")
      return sendReply(200, await pollPairing())
    if (request.url === "/player-api/reset" && request.method === "POST") {
      state.token = null
      state.ticket = null
      state.tickets = []
      state.snapshot = null
      await persist()
      return sendReply(200, publicStatus())
    }
    if (request.url === "/player-api/logs" && request.method === "POST") {
      await forwardPlayerLog(request)
      return sendReply(201, { accepted: true })
    }
    if (request.url === "/player-api/runtime" && request.method === "GET") {
      try {
        return sendReply(200, {
          ...(await loadAuthorizedSnapshot()),
          offline: false,
        })
      } catch (error) {
        if (error.status === 401) {
          await invalidateCredentials()
          throw error
        }
        if (
          state.snapshot &&
          Date.now() - Date.parse(state.snapshot.savedAt) < 7 * 86400000
        )
          return sendReply(200, { ...state.snapshot, offline: true })
        throw error
      }
    }
    const mediaMatch = request.url?.match(
      /^\/player-api\/assets\/([\da-f-]{36})\/blob$/i,
    )
    if (mediaMatch && request.method === "GET") {
      return await proxyMedia(mediaMatch[1], response, corsHeaders)
    }
    if (
      request.url === "/player-api/rotate-token" &&
      request.method === "POST"
    ) {
      return sendReply(200, await rotatePlayerToken())
    }
    if (request.url === "/player-api/heartbeat" && request.method === "POST") {
      return sendReply(200, await forwardPlayerHeartbeat(request))
    }
    if (request.url === "/player-api/ws-ticket" && request.method === "POST") {
      return sendReply(200, await createRealtimeTicket())
    }
    if (
      request.url === "/player-api/command-ack" &&
      request.method === "POST"
    ) {
      return sendReply(200, await forwardPlayerCommandAck(request))
    }
    if (request.method === "GET")
      return await serveStatic(
        new URL(request.url, "http://localhost").pathname,
        response,
      )
    return sendReply(404, {
      error: { code: "NOT_FOUND", message: "Route Lecteur inconnue." },
    })
  } catch (error) {
    const failure = error && typeof error === "object" ? error : {}
    const errorBody =
      failure.body && typeof failure.body === "object" ? failure.body : null
    const status =
      Number.isInteger(failure.status) && failure.status >= 400
        ? failure.status
        : 500
    const retryAfter = Number(failure.retryAfter)
    return sendReply(
      status,
      {
        error: {
          code: errorBody?.error?.code || "PLAYER_BACKEND_ERROR",
          message:
            error instanceof Error
              ? error.message
              : "Erreur interne du Backend Lecteur.",
        },
      },
      retryAfter > 0 ? { "Retry-After": String(retryAfter) } : {},
    )
  }
})

const displayServer = createServer(async (request, response) => {
  const pathname = new URL(request.url || "/", "http://localhost").pathname
  try {
    if (request.method === "GET" && pathname === "/") {
      response.writeHead(302, {
        "Cache-Control": "no-store",
        Location: "/display",
      })
      response.end()
      return
    }
    if (request.method === "GET" && pathname === "/display-api/runtime") {
      if (!state.token)
        return reply(response, 401, {
          error: {
            code: "DEVICE_AUTH_REQUIRED",
            message: "Player non associé.",
          },
        })
      try {
        const snapshot = await loadAuthorizedSnapshot()
        return reply(response, 200, { ...snapshot, offline: false })
      } catch (error) {
        if (error.status === 401) {
          await invalidateCredentials()
          throw error
        }
        if (
          state.snapshot &&
          Date.now() - Date.parse(state.snapshot.savedAt) < 7 * 86400000
        ) {
          return reply(response, 200, { ...state.snapshot, offline: true })
        }
        throw error
      }
    }
    if (
      request.method === "POST" &&
      pathname === "/display-api/rotate-token"
    )
      return reply(response, 200, await rotatePlayerToken())
    if (
      request.method === "POST" &&
      pathname === "/display-api/heartbeat"
    )
      return reply(response, 200, await forwardPlayerHeartbeat(request))
    if (
      request.method === "POST" &&
      pathname === "/display-api/ws-ticket"
    )
      return reply(response, 200, await createRealtimeTicket())
    if (
      request.method === "POST" &&
      pathname === "/display-api/command-ack"
    )
      return reply(response, 200, await forwardPlayerCommandAck(request))
    if (request.method === "POST" && pathname === "/display-api/logs") {
      await forwardPlayerLog(request)
      return reply(response, 201, { accepted: true })
    }
    const mediaMatch = pathname.match(
      /^\/display-api\/assets\/([\da-f-]{36})\/blob$/i,
    )
    if (request.method === "GET" && mediaMatch)
      return await proxyMedia(mediaMatch[1], response)
    if (request.method === "GET") return await serveStatic(pathname, response)
    return reply(response, 405, {
      error: { code: "METHOD_NOT_ALLOWED", message: "Méthode non autorisée." },
    })
  } catch (error) {
    const failure = error && typeof error === "object" ? error : {}
    const status =
      Number.isInteger(failure.status) && failure.status >= 400
        ? failure.status
        : 503
    return reply(response, status, {
      error: {
        code: failure.body?.error?.code || "DISPLAY_UNAVAILABLE",
        message:
          error instanceof Error
            ? error.message
            : "Affichage réseau temporairement indisponible.",
      },
    })
  }
})

const host = process.env.PLAYER_BACKEND_HOST || "127.0.0.1"

let discoveryClient
let discoveryBrowser
let discoveryTimer
let discoveryRefresh = Promise.resolve()
const explicitlyConfiguredServer = Boolean(configuredServerUrl)

function refreshDiscoveredServer() {
  if (!discoveryBrowser) return
  const services = discoveryBrowser.services
  const discoveredServers = listDiscoveredServers(services)
  const servers = getPairingTargets(
    configuredServerUrl,
    discoveredServers,
    includeDiscoveredServers,
  )
  let selection = selectDiscoveredServer(services)
  if (servers.length > 1) {
    selection = { state: "ambiguous", server: null }
  } else if (servers.length === 1) {
    selection = { state: "found", server: servers[0] }
  } else {
    selection = { state: "unavailable", server: null }
  }
  if (explicitlyConfiguredServer && !includeDiscoveredServers) {
    state.discovery = "found"
    return
  }
  discoveryRefresh = discoveryRefresh
    .then(async () => {
      state.discoveredServers = servers
      const requestedServers = new Set(
        state.tickets.map(
          (ticket) => `${ticket.serverInstanceId ?? ""}\0${ticket.serverUrl}`,
        ),
      )
      if (
        !state.token &&
        state.tickets.length > 0 &&
        servers.some(
          (server) =>
            !requestedServers.has(
              `${server.instanceId}\0${server.serverUrl}`,
            ),
        )
      ) {
        await startPairing()
      }
      const activeServer =
        state.token && state.serverInstanceId
          ? servers.find(
              (candidate) =>
                candidate.instanceId === state.serverInstanceId,
            )
          : state.token && configuredServerUrl
            ? servers.find(
                (candidate) =>
                  candidate.serverUrl === configuredServerUrl,
              )
          : null
      if (activeServer) {
        state.serverUrl = activeServer.serverUrl
        state.discovery = selection.state
        await persist()
        return
      }
      await applyDiscoveredServer(state, selection, persist)
    })
    .catch((error) =>
      console.error("Player DNS-SD discovery update failed:", error),
    )
}

try {
  discoveryClient = new Bonjour({}, (error) => {
    console.error("Player DNS-SD discovery unavailable:", error.message)
  })
  discoveryBrowser = discoveryClient.find({ type: "digital-kiosk" })
  discoveryBrowser.on("up", refreshDiscoveredServer)
  discoveryBrowser.on("down", refreshDiscoveredServer)
  refreshDiscoveredServer()
  discoveryTimer = setInterval(() => {
    discoveryBrowser.update()
    refreshDiscoveredServer()
  }, 5_000)
  discoveryTimer.unref()
} catch (error) {
  state.discovery = "unavailable"
  console.error("Player DNS-SD discovery unavailable:", error)
}

displayServer.listen(displayPort, displayHost, () => {
  const address = displayServer.address()
  if (!address || typeof address === "string") {
    throw new Error("Impossible de déterminer le port de l’affichage réseau.")
  }
  console.log(`PLAYER_DISPLAY_READY:${address.port}`)
})
server.listen(port, host, () => {
  const address = server.address()
  if (!address || typeof address === "string") {
    throw new Error("Impossible de déterminer le port du Backend Lecteur.")
  }
  console.log(`PLAYER_BACKEND_READY:${address.port}`)
  console.log("Backend Lecteur prêt.")
})

async function shutdown() {
  clearInterval(discoveryTimer)
  discoveryBrowser?.stop()
  discoveryClient?.destroy()
  for (const listener of [server, displayServer]) {
    if (listener.listening) {
      await new Promise((resolve) => listener.close(resolve))
    }
  }
}

process.once("SIGINT", () => void shutdown())
process.once("SIGTERM", () => void shutdown())
