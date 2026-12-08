import { describe, expect, it, vi } from "vitest"
import {
  flushBufferedPlayerLogs,
  formatPlayerLogLine,
  formatPlayerLogTimestamp,
  getBufferedPlayerLogs,
  logPlayer,
} from "./logger"

describe("Player structured log formatting", () => {
  it("formats local timestamps, abbreviated levels and source locations", () => {
    const timestamp = new Date(2026, 0, 2, 3, 4, 5)

    expect(formatPlayerLogTimestamp(timestamp)).toBe("03:04:05 02/01/2026")
    expect(
      formatPlayerLogLine(
        "warning",
        "player.media-cache",
        "Cache indisponible",
        timestamp,
      ),
    ).toBe(
      "03:04:05 02/01/2026 [WARN] [player.media-cache] Cache indisponible",
    )
    expect(formatPlayerLogTimestamp(Number.NaN)).toBe("00:00:00 00/00/0000")
  })

  it("redacts sensitive message fragments and keeps source text on one line", () => {
    expect(
      formatPlayerLogLine(
        "error",
        "player\nruntime",
        "Request failed?access_token=private Bearer secret-value",
        new Date(1970, 0, 1),
      ),
    ).toBe(
      "00:00:00 01/01/1970 [ERROR] [player runtime] Request failed?access_token=[REDACTED] Bearer [REDACTED]",
    )
    expect(
      formatPlayerLogLine(
        "warning",
        "player.auth",
        "Rejected password: private api_key=secret-value",
        new Date(1970, 0, 1),
      ),
    ).toContain(
      "Rejected password: [REDACTED] api_key=[REDACTED]",
    )
  })

  it("applies the requested severity color to the label in the console", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})

    logPlayer("critical", "player.startup", "Pairing indisponible")

    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("%c[CRITICAL]%c"),
      "color: #7f1d1d;",
      "color: inherit;",
    )
    log.mockRestore()
  })

  it("buffers redacted Player logs and removes only successfully delivered entries", async () => {
    const values = new Map<string, string>()
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      },
    })
    const log = vi.spyOn(console, "info").mockImplementation(() => {})

    logPlayer(
      "info",
      "player.lifecycle",
      "Connected with access_token=private",
    )

    const queued = getBufferedPlayerLogs()
    expect(queued).toHaveLength(1)
    expect(queued[0]).toMatchObject({
      level: "info",
      source: "player.lifecycle",
      message: "Connected with access_token=[REDACTED]",
    })
    const send = vi.fn().mockRejectedValueOnce(new Error("offline"))
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {})
    await flushBufferedPlayerLogs(send)
    expect(getBufferedPlayerLogs()).toHaveLength(1)
    expect(warning).toHaveBeenCalled()

    await flushBufferedPlayerLogs(vi.fn().mockResolvedValue({ accepted: true }))
    expect(getBufferedPlayerLogs()).toEqual([])

    warning.mockRestore()
    log.mockRestore()
    vi.unstubAllGlobals()
  })
})
