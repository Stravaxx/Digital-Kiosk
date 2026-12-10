import { afterEach, describe, expect, it, vi } from "vitest"
import {
  acknowledgeCommand,
  getLocalStatus,
  heartbeat,
  isPlayerPairingRequired,
  rotatePlayerToken,
  uploadPlayerLog,
} from "./player-api"

describe("Player API response validation", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("rejects a successful HTML fallback instead of returning null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("<!doctype html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        }),
      ),
    )

    await expect(getLocalStatus()).rejects.toMatchObject({
      status: 502,
      code: "PLAYER_RESPONSE_INVALID",
    })
  })

  it("recognizes server responses that require a fresh pairing", () => {
    expect(
      isPlayerPairingRequired({
        status: 401,
        code: "DEVICE_AUTH_REQUIRED",
      }),
    ).toBe(true)
    expect(isPlayerPairingRequired({ status: 401 })).toBe(false)
    expect(
      isPlayerPairingRequired({
        status: 409,
        code: "DEVICE_KEY_UNAVAILABLE",
      }),
    ).toBe(false)
    expect(
      isPlayerPairingRequired({
        status: 503,
        code: "SERVICE_UNAVAILABLE",
      }),
    ).toBe(false)
  })

  it("uploads network display logs through the display API", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ accepted: true }), { status: 201 }),
    )
    vi.stubGlobal("fetch", fetchMock)
    vi.stubGlobal("window", { location: { pathname: "/display" } })

    await uploadPlayerLog({
      id: "log-1",
      level: "error",
      source: "player.sync",
      message: "Synchronization failed",
      createdAt: "2026-12-01T12:00:00.000Z",
    })

    expect(fetchMock).toHaveBeenCalledWith(
      "/display-api/logs",
      expect.objectContaining({ method: "POST" }),
    )
  })

  it("uses display endpoints for heartbeats and remote command handling", async () => {
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Response(JSON.stringify({ accepted: true, renewed: true }), {
        status: 200,
        }),
    )
    vi.stubGlobal("fetch", fetchMock)
    vi.stubGlobal("window", { location: { pathname: "/display" } })
    vi.stubGlobal("navigator", { onLine: true })
    vi.stubGlobal("innerWidth", 1920)
    vi.stubGlobal("innerHeight", 1080)

    await heartbeat("layout:1", "calendar:1")
    await rotatePlayerToken()
    await acknowledgeCommand("command-1", true)

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/display-api/heartbeat",
      "/display-api/rotate-token",
      "/display-api/command-ack",
    ])
  })
})
