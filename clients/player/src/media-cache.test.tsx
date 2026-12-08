import { describe, expect, it, vi } from "vitest"
import {
  getMediaAssetWithCache,
  type MediaAssetCache,
} from "./media-cache"

function createCache(initial: Record<string, Blob> = {}) {
  const assets = new Map(Object.entries(initial))
  const cache: MediaAssetCache = {
    get: vi.fn(async (assetId) => assets.get(assetId) ?? null),
    put: vi.fn(async (assetId, blob) => {
      assets.set(assetId, blob)
    }),
    clear: vi.fn(async () => assets.clear()),
  }
  return { cache, assets }
}

describe("Player offline media cache", () => {
  it("stores a downloaded server asset for future offline playback", async () => {
    const blob = new Blob(["image bytes"], { type: "image/png" })
    const { cache, assets } = createCache()

    await expect(
      getMediaAssetWithCache("asset-a", async () => blob, cache),
    ).resolves.toBe(blob)

    expect(assets.get("asset-a")).toBe(blob)
  })

  it("serves a previously downloaded asset when the server is unreachable", async () => {
    const cached = new Blob(["cached image"], { type: "image/png" })
    const { cache } = createCache({ "asset-a": cached })

    await expect(
      getMediaAssetWithCache(
        "asset-a",
        async () => {
          throw new TypeError("Network unavailable")
        },
        cache,
      ),
    ).resolves.toBe(cached)
  })

  it("serves cached media after a temporary server error", async () => {
    const cached = new Blob(["cached image"], { type: "image/png" })
    const { cache } = createCache({ "asset-a": cached })

    await expect(
      getMediaAssetWithCache(
        "asset-a",
        async () => {
          throw Object.assign(new Error("Service unavailable"), {
            status: 503,
          })
        },
        cache,
      ),
    ).resolves.toBe(cached)
  })

  it.each([401, 403, 404])(
    "does not serve stale media after HTTP %i",
    async (status) => {
      const cached = new Blob(["cached image"], { type: "image/png" })
      const { cache } = createCache({ "asset-a": cached })
      const failure = Object.assign(new Error("Request failed"), {
        status,
      })

      await expect(
        getMediaAssetWithCache(
          "asset-a",
          async () => {
            throw failure
          },
          cache,
        ),
      ).rejects.toBe(failure)
      expect(cache.get).not.toHaveBeenCalled()
    },
  )

  it("still plays a freshly downloaded asset if local storage is unavailable", async () => {
    const blob = new Blob(["image bytes"], { type: "image/png" })
    const { cache } = createCache()
    vi.mocked(cache.put).mockRejectedValueOnce(
      new Error("Storage quota exceeded"),
    )
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {})

    await expect(
      getMediaAssetWithCache("asset-a", async () => blob, cache),
    ).resolves.toBe(blob)

    expect(warning).toHaveBeenCalledOnce()
    warning.mockRestore()
  })
})
