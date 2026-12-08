import { afterEach, describe, expect, it, vi } from "vitest"
import { createOfflinePairingTicket, pairingQrPayload } from "./offline-pairing"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("offline Player pairing", () => {
  it("creates a local-only PIN and QR payload while the server is unavailable", () => {
    const ticket = createOfflinePairingTicket()
    const payload = new URL(pairingQrPayload(ticket))

    expect(ticket.ticketId).toMatch(
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
    )
    expect(ticket.pin).toMatch(/^\d{8}$/)
    expect(ticket.localOnly).toBe(true)
    expect(ticket.expiresAt).toBe("")
    expect(payload.protocol).toBe("digital-kiosk:")
    expect(payload.searchParams.get("ticketId")).toBe(ticket.ticketId)
    expect(payload.searchParams.get("pin")).toBe(ticket.pin)
  })

  it("generates an HTTP-compatible ticket when randomUUID is unavailable", () => {
    vi.stubGlobal("crypto", {
      getRandomValues: (array: Uint8Array | Uint32Array) => array.fill(0),
    })

    const ticket = createOfflinePairingTicket()

    expect(ticket.ticketId).toBe("00000000-0000-4000-8000-000000000000")
    expect(ticket.pin).toBe("00000000")
  })
})
