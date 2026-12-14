import { describe, expect, it } from "vitest"
import {
  clearPlayerRuntimeSnapshot,
  loadPlayerRuntimeSnapshot,
  savePlayerRuntimeSnapshot,
} from "./runtime-cache"

const cacheKey = "dk-player-runtime-v1"

function storage() {
  const entries = new Map<string, string>()
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
    clear: () => entries.clear(),
    key: (index: number) => [...entries.keys()][index] ?? null,
    get length() {
      return entries.size
    },
  } as Storage
}

describe("Player runtime offline snapshot", () => {
  it("restores the latest runtime and marks it as offline", () => {
    const localStorage = storage()
    savePlayerRuntimeSnapshot(
      {
        bootstrap: { layout: { id: "layout-1" }, offlineRetentionDays: 2 },
        context: { meetings: [{ id: "meeting-1" }] },
      },
      localStorage,
    )

    expect(loadPlayerRuntimeSnapshot(new Date(), localStorage)).toMatchObject({
      bootstrap: { layout: { id: "layout-1" } },
      context: { meetings: [{ id: "meeting-1" }] },
      offline: true,
    })
  })

  it("discards snapshots past the configured retention period", () => {
    const localStorage = storage()
    localStorage.setItem(
      cacheKey,
      JSON.stringify({
        bootstrap: { offlineRetentionDays: 1 },
        context: {},
        savedAt: "2026-12-10T00:00:00.000Z",
      }),
    )

    expect(
      loadPlayerRuntimeSnapshot(new Date("2026-12-12T00:00:00.000Z"), localStorage),
    ).toBeNull()
    expect(localStorage.getItem(cacheKey)).toBeNull()
  })

  it("clears cached runtime when the Player is reset", () => {
    const localStorage = storage()
    savePlayerRuntimeSnapshot({ bootstrap: {}, context: {} }, localStorage)

    expect(clearPlayerRuntimeSnapshot(localStorage)).toBe(true)
    expect(loadPlayerRuntimeSnapshot(new Date(), localStorage)).toBeNull()
  })
})
