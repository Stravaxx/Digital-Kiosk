import { describe, expect, it } from "vitest"
import {
  isLocalPlayerServerUrl,
  normalizePlayerServerUrl,
  requireSecurePlayerServerUrl,
} from "./server-url"

describe("Player server URL", () => {
  it("normalizes secure and local server origins", () => {
    expect(normalizePlayerServerUrl(" https://kiosk.example.com/ ")).toBe(
      "https://kiosk.example.com",
    )
    expect(normalizePlayerServerUrl("http://192.168.1.40:4173")).toBe(
      "http://192.168.1.40:4173",
    )
    expect(normalizePlayerServerUrl("http://localhost:4173/")).toBe(
      "http://localhost:4173",
    )
    expect(normalizePlayerServerUrl("http://kiosk.local:4173/")).toBe(
      "http://kiosk.local:4173",
    )
  })

  it("rejects insecure public URLs and URLs containing credentials or paths", () => {
    for (const value of [
      "http://kiosk.example.com",
      "https://user:password@kiosk.example.com",
      "https://kiosk.example.com/admin",
      "https://kiosk.example.com/?token=secret",
      "ftp://kiosk.example.com",
    ]) {
      expect(() => normalizePlayerServerUrl(value)).toThrow()
    }
  })

  it("limits automatic discovery to local-network endpoints", () => {
    expect(isLocalPlayerServerUrl("http://kiosk.local:4173")).toBe(true)
    expect(isLocalPlayerServerUrl("https://192.168.1.40:443")).toBe(true)
    expect(isLocalPlayerServerUrl("https://public.example.com")).toBe(false)
    expect(isLocalPlayerServerUrl("https://127.0.0.1:4173")).toBe(false)
  })

  it("requires HTTPS before connecting to a Player server", () => {
    expect(() =>
      requireSecurePlayerServerUrl("http://192.168.1.40:4173"),
    ).toThrow("HTTPS est obligatoire")
    expect(() =>
      requireSecurePlayerServerUrl("https://kiosk.example.com"),
    ).not.toThrow()
  })
})
