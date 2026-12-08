import { randomUUID } from "node:crypto"
import { chmod, readFile, writeFile } from "node:fs/promises"
import { isIP } from "node:net"
import { hostname, platform } from "node:os"
import { join } from "node:path"
import Bonjour from "bonjour-service"

const serviceType = "digital-kiosk"
const serviceProtocol = "digital-kiosk-central-v1"

export function canonicalSecureOrigin(publicOrigin: string) {
  try {
    const url = new URL(publicOrigin)
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "")
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      url.origin.length > 240 ||
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") ||
      hostname === "::1" ||
      hostname.startsWith("127.")
    ) {
      return null
    }
    return url.origin
  } catch {
    return null
  }
}

export function createServiceAnnouncement(options: {
  instanceId: string
  hostName: string
  port: number
  publicOrigin: string
}) {
  const secureOrigin = canonicalSecureOrigin(options.publicOrigin)
  return {
    name: `Digital Kiosk ${options.hostName} ${options.instanceId.slice(0, 8)}`,
    host: `${options.hostName.replace(/\.$/, "").replace(/\.local$/i, "")}.local`,
    type: serviceType,
    port: options.port,
    txt: {
      id: options.instanceId,
      protocol: serviceProtocol,
      scheme: "http",
      ...(secureOrigin ? { secureOrigin } : {}),
    },
  }
}

function isLanBindableHost(host: string) {
  if (host === "0.0.0.0" || host === "::") return true
  const normalized = host.toLowerCase().replace(/^\[|\]$/g, "")
  if (normalized === "localhost" || normalized.endsWith(".localhost")) {
    return false
  }
  if (isIP(normalized) === 4) return !normalized.startsWith("127.")
  if (isIP(normalized) === 6) return normalized !== "::1"
  return true
}

async function loadInstanceId(dataDir: string) {
  const identityPath = join(dataDir, "discovery-id")
  try {
    const stored = (await readFile(identityPath, "utf8")).trim()
    if (/^[\da-f-]{36}$/i.test(stored)) return stored
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  }
  const instanceId = randomUUID()
  await writeFile(identityPath, `${instanceId}\n`, { mode: 0o600 })
  if (platform() !== "win32") await chmod(identityPath, 0o600)
  return instanceId
}

export async function startServerAdvertisement(options: {
  host: string
  port: number
  publicOrigin: string
  dataDir: string
  logError?: (error: Error) => void
}) {
  if (!isLanBindableHost(options.host)) return null
  const instanceId = await loadInstanceId(options.dataDir)
  const bonjour = new Bonjour({}, (error: Error) => options.logError?.(error))
  const service = bonjour.publish(
    createServiceAnnouncement({
      instanceId,
      hostName: hostname(),
      port: options.port,
      publicOrigin: options.publicOrigin,
    }),
  )
  service.on("error", (error: Error) => options.logError?.(error))
  let closePromise: Promise<void> | undefined
  return {
    instanceId,
    close() {
      closePromise ??= new Promise<void>((resolve, reject) => {
        try {
          bonjour.unpublishAll(() => resolve())
        } catch (error) {
          reject(error)
        }
      }).finally(() => bonjour.destroy())
      return closePromise
    },
  }
}
