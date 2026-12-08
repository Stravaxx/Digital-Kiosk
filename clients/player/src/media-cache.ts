import { logPlayer } from "./logger"

const cacheName = "dk-player-media-v1"
const keyPrefix = "https://dk-player-cache.invalid/assets/"

export interface MediaAssetCache {
  get(assetId: string): Promise<Blob | null>
  put(assetId: string, blob: Blob): Promise<void>
  clear(): Promise<void>
}

const browserMediaAssetCache: MediaAssetCache = {
  async get(assetId) {
    if (typeof caches === "undefined") return null
    const cache = await caches.open(cacheName)
    const response = await cache.match(
      new Request(`${keyPrefix}${encodeURIComponent(assetId)}`),
    )
    return response ? response.blob() : null
  },
  async put(assetId, blob) {
    if (typeof caches === "undefined") return
    const cache = await caches.open(cacheName)
    await cache.put(
      new Request(`${keyPrefix}${encodeURIComponent(assetId)}`),
      new Response(blob, {
        headers: {
          "Content-Type": blob.type || "application/octet-stream",
        },
      }),
    )
  },
  async clear() {
    if (typeof caches !== "undefined") await caches.delete(cacheName)
  },
}

async function cachedMediaAsset(cache: MediaAssetCache, assetId: string) {
  try {
    return await cache.get(assetId)
  } catch (error) {
    logPlayer("warning", "player.media-cache", "Impossible de lire le cache média local.", error)
    return null
  }
}

export function getHttpStatus(error: unknown) {
  if (typeof error !== "object" || error === null || !("status" in error))
    return undefined
  const status = error.status
  return typeof status === "number" ? status : undefined
}

export async function getMediaAssetWithCache(
  assetId: string,
  fetchRemote: () => Promise<Blob>,
  cache: MediaAssetCache = browserMediaAssetCache,
) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const cached = await cachedMediaAsset(cache, assetId)
    if (cached) return cached
  }

  try {
    const blob = await fetchRemote()
    try {
      await cache.put(assetId, blob)
    } catch (error) {
      logPlayer("warning", "player.media-cache", "Impossible d’enregistrer le média dans le cache local.", error)
    }
    return blob
  } catch (error) {
    const status = getHttpStatus(error)
    if (status !== undefined && status < 500) throw error
    const cached = await cachedMediaAsset(cache, assetId)
    if (cached) return cached
    throw error
  }
}

export async function clearMediaAssetCache() {
  try {
    await browserMediaAssetCache.clear()
    return true
  } catch (error) {
    logPlayer("warning", "player.media-cache", "Impossible de vider le cache média local.", error)
    return false
  }
}
