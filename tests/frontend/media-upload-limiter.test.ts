import { describe, expect, it } from "vitest"
import { createMediaUploadLimiter } from "../../src/components/mediaUploadLimiter"

describe("media upload limiter", () => {
  it("limits simultaneous uploads across batches and releases slots in order", async () => {
    const limiter = createMediaUploadLimiter(2)
    let active = 0
    let peak = 0
    const starts: number[] = []

    await Promise.all(
      Array.from({ length: 7 }, async (_, index) => {
        const release = await limiter.acquire()
        active += 1
        peak = Math.max(peak, active)
        starts.push(index)
        await new Promise((resolve) => setTimeout(resolve, 2))
        active -= 1
        release()
      }),
    )

    expect(peak).toBe(2)
    expect(starts).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it("rejects a non-positive or fractional concurrency limit", () => {
    expect(() => createMediaUploadLimiter(0)).toThrow(RangeError)
    expect(() => createMediaUploadLimiter(1.5)).toThrow(RangeError)
  })
})
