import { isIP } from "node:net"

const SERVICE_PROTOCOL = "digital-kiosk-central-v1"
const UUID_PATTERN =
  /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i

export function assertSecureServerUrl(value) {
  const url = new URL(value)
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  const octets = host.split(".").map(Number)
  const loopback =
    host === "localhost" ||
    host === "::1" ||
    (isIP(host) === 4 && octets[0] === 127)
  const privateIpv4 =
    isIP(host) === 4 &&
    (octets[0] === 10 ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168) ||
      (octets[0] === 169 && octets[1] === 254))
  const privateIpv6 =
    isIP(host) === 6 && (/^f[cd]/i.test(host) || /^fe[89ab]/i.test(host))
  const localHostname = host.endsWith(".local")
  if (
    url.protocol === "https:" ||
    (url.protocol === "http:" &&
      (loopback || privateIpv4 || privateIpv6 || localHostname))
  )
    return
  throw Object.assign(
    new Error("HTTPS is required except for private local network endpoints."),
    { status: 426 },
  )
}

function serviceUrl(service) {
  const instanceId = service?.txt?.id
  const protocol = service?.txt?.protocol
  const scheme = service?.txt?.scheme
  const host = String(service?.host || "").replace(/\.$/, "")
  const port = Number(service?.port)
  const secureOrigin = String(service?.txt?.secureOrigin || "")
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
    const announcedUrl = new URL(`${scheme}://${host}:${port}`)
    const secureUrl = new URL(secureOrigin)
    if (
      announcedUrl.username ||
      announcedUrl.password ||
      announcedUrl.pathname !== "/" ||
      secureUrl.protocol !== "https:" ||
      secureUrl.username ||
      secureUrl.password ||
      secureUrl.pathname !== "/" ||
      secureUrl.search ||
      secureUrl.hash
    ) {
      return null
    }
    return { instanceId, serverUrl: secureUrl.origin }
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
