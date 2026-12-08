const monitoringPaths = {
  fleet: "/api/monitoring/fleet",
  connectedClients: "/api/monitoring/connected-clients",
  systemUsage: "/api/monitoring/system-usage",
}

function validateLocalAdminUrl(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error("L’adresse de supervision doit être une URL locale valide.")
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    !["127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password
  ) {
    throw new Error("La supervision par jeton est limitée au serveur local.")
  }
  return url.origin
}

async function fetchDesktopMonitoring(adminUrl, token) {
  if (!token) throw new Error("Le jeton de supervision local est indisponible.")
  const origin = validateLocalAdminUrl(adminUrl)
  const results = await Promise.all(
    Object.entries(monitoringPaths).map(async ([key, pathname]) => {
      const response = await fetch(new URL(pathname, origin), {
        headers: { Authorization: `DesktopMonitor ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      })
      let body = null
      try {
        body = await response.json()
      } catch {
        body = null
      }
      return [key, { status: response.status, body }]
    }),
  )
  return Object.fromEntries(results)
}

module.exports = { fetchDesktopMonitoring, validateLocalAdminUrl }
