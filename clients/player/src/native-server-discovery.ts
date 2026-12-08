import { isLocalPlayerServerUrl, normalizePlayerServerUrl } from "./server-url"

export type NativeDiscoveryState = {
  serverUrl: string
  serverInstanceId: string | null
  discovery: "searching" | "found" | "unavailable" | "ambiguous" | "secureTransportRequired"
  token: unknown
  ticket: unknown
  tickets?: unknown[]
  snapshot: unknown
  discoveredServers?: NativeDiscoveredServer[]
}

export type NativeDiscoveredServer = {
  instanceId: string
  serverUrl: string
}

type NativeDiscoveryService = {
  instanceId: string
  url: string
  secureOrigin?: string
}

const uuidPattern =
  /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i

export function selectNativeDiscoveredServers(
  services: NativeDiscoveryService[],
  requireSecureTransport: boolean,
) {
  const candidates = new Map<string, NativeDiscoveredServer>()
  let secureTransportRequired = false
  for (const service of services ?? []) {
    if (!uuidPattern.test(service.instanceId)) continue
    let serverUrl: string
    try {
      serverUrl = normalizePlayerServerUrl(service.url)
    } catch {
      continue
    }
    if (new URL(serverUrl).protocol !== "http:" || !isLocalPlayerServerUrl(serverUrl))
      continue

    if (requireSecureTransport) {
      try {
        const secureUrl = normalizePlayerServerUrl(service.secureOrigin || "")
        if (new URL(secureUrl).protocol !== "https:")
          throw new Error("A valid HTTPS endpoint is required.")
        serverUrl = secureUrl
      } catch {
        secureTransportRequired = true
        continue
      }
    }
    candidates.set(service.instanceId, {
      instanceId: service.instanceId,
      serverUrl,
    })
  }
  return {
    servers: [...candidates.values()],
    secureTransportRequired,
  }
}

export function applyNativeDiscoveredServers(
  state: NativeDiscoveryState,
  servers: NativeDiscoveredServer[],
  secureTransportRequired = false,
) {
  state.discoveredServers = servers
  if (state.token) {
    const activeServer = servers.find(
      (server) => server.instanceId === state.serverInstanceId,
    )
    if (activeServer) {
      state.serverUrl = activeServer.serverUrl
      state.discovery = servers.length > 1 ? "ambiguous" : "found"
      return
    }
    if (servers.length > 1) {
      state.discovery = "ambiguous"
      return
    }
  }
  if (servers.length > 1) {
    state.serverUrl = ""
    state.discovery = "ambiguous"
  } else if (servers.length === 1) {
    applyNativeDiscoveryResult(state, "found", servers[0])
  } else if (secureTransportRequired) {
    state.serverUrl = ""
    state.discovery = "secureTransportRequired"
  } else {
    applyNativeDiscoveryResult(state, "unavailable")
  }
}

export function applyNativeDiscoveryResult(
  state: NativeDiscoveryState,
  discovery: NativeDiscoveryState["discovery"],
  server?: { instanceId: string; serverUrl: string },
) {
  if (discovery === "found" && server) {
    if (
      (state.serverInstanceId &&
        state.serverInstanceId !== server.instanceId) ||
      (state.serverUrl && state.serverUrl !== server.serverUrl)
    ) {
      state.token = null
      state.ticket = null
      if (state.tickets) state.tickets = []
      state.snapshot = null
    }
    state.serverUrl = server.serverUrl
    state.serverInstanceId = server.instanceId
    state.discovery = "found"
    return
  }

  if (discovery === "secureTransportRequired" && server) {
    if (
      state.serverInstanceId &&
      state.serverInstanceId !== server.instanceId
    ) {
      state.token = null
      state.ticket = null
      if (state.tickets) state.tickets = []
      state.snapshot = null
    }
    state.serverUrl = ""
    state.serverInstanceId = server.instanceId
    state.discovery = discovery
    return
  }

  state.serverUrl = ""
  state.discovery = discovery
  state.discoveredServers = []
}
