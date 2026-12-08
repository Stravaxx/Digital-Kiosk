import { timingSafeEqual } from "node:crypto"
import { isIP } from "node:net"

export function isLoopbackAddress(address: string | undefined) {
  if (!address) return false
  const normalized = address.toLowerCase().replace(/^::ffff:/, "")
  return (
    normalized === "::1" ||
    (isIP(normalized) === 4 && normalized.startsWith("127."))
  )
}

export function isBootstrapAuthorized(input: {
  remoteAddress: string | undefined
  configuredSecret: string | undefined
  providedSecret: string | undefined
  allowLoopback: boolean
}) {
  if (input.allowLoopback && isLoopbackAddress(input.remoteAddress)) return true
  if (!input.configuredSecret || !input.providedSecret) return false

  const expected = Buffer.from(input.configuredSecret)
  const provided = Buffer.from(input.providedSecret)
  return (
    expected.length === provided.length && timingSafeEqual(expected, provided)
  )
}
