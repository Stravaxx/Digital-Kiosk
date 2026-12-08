function resolvePlayerRequestOrigin(headers, allowedOrigins) {
  if (typeof headers.origin === "string") return headers.origin
  if (
    headers["sec-fetch-site"] !== "same-origin" ||
    typeof headers.host !== "string"
  ) {
    return undefined
  }

  const origin = `http://${headers.host.toLowerCase()}`
  return allowedOrigins.has(origin) ? origin : undefined
}

module.exports = { resolvePlayerRequestOrigin }
