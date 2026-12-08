const SERVICE_PROTOCOL = "digital-kiosk-central-v1"
const UUID_PATTERN =
  /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i

function serviceUrl(service) {
  const instanceId = service?.txt?.id
  const protocol = service?.txt?.protocol
  const scheme = service?.txt?.scheme
  const host = String(service?.host || "").replace(/\.$/, "")
  const port = Number(service?.port)
  if (
    typeof instanceId !== "string" ||
    !UUID_PATTERN.test(instanceId) ||
    protocol !== SERVICE_PROTOCOL ||
    scheme !== "http" ||
    !host ||
    !host.toLowerCase().endsWith(".local") ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    return null
  }
  try {
    const url = new URL(`${scheme}://${host}:${port}`)
    if (url.username || url.password || url.pathname !== "/") return null
    return { instanceId, serverUrl: url.origin }
  } catch {
    return null
  }
}

export function listDiscoveredServers(services) {
  const candidates = new Map()
  for (const service of services || []) {
    const candidate = serviceUrl(service)
    if (candidate && !candidates.has(candidate.instanceId)) {
      candidates.set(candidate.instanceId, candidate)
    }
  }
  return [...candidates.values()]
}

export function getPairingTargets(
  configuredServerUrl,
  discoveredServers,
  includeDiscoveredServers = false,
) {
  const targets = configuredServerUrl
    ? [
        { instanceId: null, serverUrl: configuredServerUrl },
        ...(includeDiscoveredServers ? discoveredServers : []),
      ]
    : discoveredServers
  const unique = new Map()
  for (const target of targets) {
    if (!unique.has(target.serverUrl)) unique.set(target.serverUrl, target)
  }
  return [...unique.values()]
}

export async function initializePairingTickets(targets, initializeTicket) {
  const results = await Promise.all(
    targets.map(async (target) => {
      try {
        const ticket = await initializeTicket(target)
        return {
          ticket: {
            ...ticket,
            serverUrl: target.serverUrl,
            serverInstanceId: target.instanceId,
            state: "pending",
          },
        }
      } catch (error) {
        return { error }
      }
    }),
  )
  const tickets = results.flatMap((result) =>
    result.ticket ? [result.ticket] : [],
  )
  if (tickets.length === 0) {
    throw (
      results.find((result) => "error" in result)?.error ??
      new Error("Aucun serveur Digital Kiosk ne répond.")
    )
  }
  return tickets
}

export function selectDiscoveredServer(services) {
  const candidates = listDiscoveredServers(services)
  if (candidates.length > 1) return { state: "ambiguous", server: null }
  if (candidates.length === 1)
    return { state: "found", server: candidates[0] }
  return { state: "unavailable", server: null }
}

export function applyDiscoveredServer(state, selection, persist) {
  const previousDiscovery = state.discovery
  if (selection.state === "ambiguous") {
    const changed = state.discovery !== "ambiguous" || Boolean(state.serverUrl)
    state.discovery = "ambiguous"
    state.serverUrl = ""
    return changed ? persist() : Promise.resolve()
  }
  if (selection.state === "unavailable") {
    const clearDiscoveredEndpoint =
      Boolean(state.serverInstanceId) && Boolean(state.serverUrl)
    state.discovery = "unavailable"
    if (clearDiscoveredEndpoint) state.serverUrl = ""
    return previousDiscovery !== "unavailable" || clearDiscoveredEndpoint
      ? persist()
      : Promise.resolve()
  }

  const { instanceId, serverUrl } = selection.server
  const changed =
    state.serverUrl !== serverUrl ||
    state.serverInstanceId !== instanceId ||
    previousDiscovery !== "found"
  if (
    (state.serverInstanceId && state.serverInstanceId !== instanceId) ||
    (state.serverUrl && state.serverUrl !== serverUrl)
  ) {
    state.token = null
    state.ticket = null
    state.snapshot = null
  }
  state.serverUrl = serverUrl
  state.serverInstanceId = instanceId
  state.discovery = "found"
  return changed ? persist() : Promise.resolve()
}
