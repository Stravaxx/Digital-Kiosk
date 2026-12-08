function invalidServerUrl(): Error & { status: number } {
  return Object.assign(
    new Error("Saisissez une URL HTTP(S) valide et sécurisée."),
    { status: 400 },
  )
}

function isPrivateHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  )
    return true

  const octets = host.split(".").map(Number)
  if (
    octets.length === 4 &&
    octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255)
  ) {
    const [first, second] = octets
    return (
      first === 10 ||
      first === 127 ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 168) ||
      (first === 169 && second === 254)
    )
  }

  return (
    host === "::1" ||
    /^f[cd]/i.test(host) ||
    /^fe[89ab]/i.test(host)
  )
}

export function isLocalPlayerServerUrl(value: string) {
  try {
    const host = new URL(value).hostname.toLowerCase().replace(/^\[|\]$/g, "")
    if (host.endsWith(".local")) return true
    if (host === "localhost" || host.endsWith(".localhost")) return false
    if (host === "::1" || host.startsWith("127.")) return false
    return isPrivateHost(host)
  } catch {
    return false
  }
}

export function normalizePlayerServerUrl(value: string) {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw invalidServerUrl()
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    (url.protocol === "http:" && !isPrivateHost(url.hostname))
  ) {
    throw invalidServerUrl()
  }

  return url.origin
}

export function requireSecurePlayerServerUrl(value: string) {
  if (new URL(value).protocol !== "https:")
    throw Object.assign(
      new Error("HTTPS est obligatoire pour communiquer avec le serveur."),
      { status: 426 },
    )
}
