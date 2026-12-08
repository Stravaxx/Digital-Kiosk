import { describe, expect, it } from "vitest"
import {
  autoSaveRetryDelay,
  isAutoSaveRetryable,
} from "../../src/components/canvasAutosave"

describe("canvas autosave retry policy", () => {
  it("uses increasing delays for at most three retries", () => {
    expect([1, 2, 3].map(autoSaveRetryDelay)).toEqual([3000, 8000, 20000])
    expect(autoSaveRetryDelay(0)).toBeNull()
    expect(autoSaveRetryDelay(4)).toBeNull()
  })

  it("retries transient errors but not conflicts or invalid requests", () => {
    expect(isAutoSaveRetryable("network")).toBe(true)
    expect(isAutoSaveRetryable("server")).toBe(true)
    expect(isAutoSaveRetryable("rate-limit")).toBe(true)
    expect(isAutoSaveRetryable("conflict")).toBe(false)
    expect(isAutoSaveRetryable("validation")).toBe(false)
    expect(isAutoSaveRetryable("unauthorized")).toBe(false)
    expect(isAutoSaveRetryable("forbidden")).toBe(false)
    expect(isAutoSaveRetryable("not-found")).toBe(false)
  })
})
