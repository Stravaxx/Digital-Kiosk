import { describe, expect, it } from "vitest"
import {
  applyNativeDiscoveredServers,
  applyNativeDiscoveryResult,
  selectNativeDiscoveredServers,
} from "./native-server-discovery"

describe("native Player server discovery", () => {
  it("retains all unique valid servers for pairing fanout", () => {
    const first = "61b563b5-c768-4b24-8c48-72e49b4231c5"
    const second = "f1b1f95b-6222-4e20-8c77-bc0c5e08f2c1"
    const discovery = selectNativeDiscoveredServers(
      [
        { instanceId: first, url: "http://one.local:4173" },
        { instanceId: first, url: "http://one.local:4173" },
        { instanceId: second, url: "http://two.local:4173" },
        { instanceId: "invalid", url: "http://invalid.local:4173" },
      ],
      false,
    )
    const state = {
      serverUrl: "",
      serverInstanceId: null,
      discovery: "searching" as const,
      token: null,
      ticket: null,
      tickets: [],
      snapshot: null,
    }

    applyNativeDiscoveredServers(state, discovery.servers)

    expect(discovery.servers).toEqual([
      { instanceId: first, serverUrl: "http://one.local:4173" },
      { instanceId: second, serverUrl: "http://two.local:4173" },
    ])
    expect(state.discovery).toBe("ambiguous")
  })

  it("keeps a paired endpoint when it is one of multiple discovered servers", () => {
    const activeId = "61b563b5-c768-4b24-8c48-72e49b4231c5"
    const otherId = "f1b1f95b-6222-4e20-8c77-bc0c5e08f2c1"
    const state = {
      serverUrl: "http://one.local:4173",
      serverInstanceId: activeId,
      discovery: "found" as const,
      token: { ciphertext: [1, 2, 3] },
      ticket: null,
      snapshot: { savedAt: "then" },
    }

    applyNativeDiscoveredServers(state, [
      { instanceId: activeId, serverUrl: "http://one.local:4173" },
      { instanceId: otherId, serverUrl: "http://two.local:4173" },
    ])

    expect(state.serverUrl).toBe("http://one.local:4173")
    expect(state.discovery).toBe("ambiguous")
    expect(state.token).toEqual({ ciphertext: [1, 2, 3] })
  })

  it("uses each server HTTPS endpoint Android can validate", () => {
    const first = "61b563b5-c768-4b24-8c48-72e49b4231c5"
    const second = "f1b1f95b-6222-4e20-8c77-bc0c5e08f2c1"
    const discovery = selectNativeDiscoveredServers(
      [
        {
          instanceId: first,
          url: "http://one.local:4173",
          secureOrigin: "https://one.example",
        },
        { instanceId: second, url: "http://two.local:4173" },
      ],
      true,
    )

    expect(discovery.servers).toEqual([
      { instanceId: first, serverUrl: "https://one.example" },
    ])
    expect(discovery.secureTransportRequired).toBe(true)
  })

  it("clears a lost endpoint and restores the same instance without losing credentials", () => {
    const state = {
      serverUrl: "http://kiosk.local:4173",
      serverInstanceId: "61b563b5-c768-4b24-8c48-72e49b4231c5",
      discovery: "found" as const,
      token: { ciphertext: [1, 2, 3] },
      ticket: { pin: "12345678" },
      snapshot: { savedAt: "then" },
    }

    applyNativeDiscoveryResult(state, "unavailable")
    expect(state.serverUrl).toBe("")
    expect(state.serverInstanceId).toBe("61b563b5-c768-4b24-8c48-72e49b4231c5")
    expect(state.discovery).toBe("unavailable")

    applyNativeDiscoveryResult(state, "found", {
      instanceId: "61b563b5-c768-4b24-8c48-72e49b4231c5",
      serverUrl: "http://kiosk.local:4173",
    })
    expect(state.serverUrl).toBe("http://kiosk.local:4173")
    expect(state.discovery).toBe("found")
    expect(state.token).toEqual({ ciphertext: [1, 2, 3] })
    expect(state.ticket).toEqual({ pin: "12345678" })
    expect(state.snapshot).toEqual({ savedAt: "then" })
  })

  it("requires secure transport on Android without reusing credentials for another instance", () => {
    const state = {
      serverUrl: "https://previous.example.com",
      serverInstanceId: "61b563b5-c768-4b24-8c48-72e49b4231c5",
      discovery: "found" as const,
      token: { ciphertext: [1, 2, 3] },
      ticket: { pin: "12345678" },
      snapshot: { savedAt: "then" },
    }

    applyNativeDiscoveryResult(state, "secureTransportRequired", {
      instanceId: "f1b1f95b-6222-4e20-8c77-bc0c5e08f2c1",
      serverUrl: "",
    })
    expect(state.serverUrl).toBe("")
    expect(state.serverInstanceId).toBe("f1b1f95b-6222-4e20-8c77-bc0c5e08f2c1")
    expect(state.discovery).toBe("secureTransportRequired")
    expect(state.token).toBeNull()
    expect(state.ticket).toBeNull()
    expect(state.snapshot).toBeNull()
  })
})
