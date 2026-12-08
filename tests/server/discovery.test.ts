import { describe, expect, it } from "vitest"
import {
  canonicalSecureOrigin,
  createServiceAnnouncement,
} from "../../server/discovery"

describe("Central server DNS-SD announcement", () => {
  it("announces the actual HTTP listener and a separate usable HTTPS origin", () => {
    expect(
      createServiceAnnouncement({
        instanceId: "61b563b5-c768-4b24-8c48-72e49b4231c5",
        hostName: "kiosk.local.",
        port: 9000,
        publicOrigin: "https://kiosk.example.com",
      }),
    ).toEqual({
      name: "Digital Kiosk kiosk.local. 61b563b5",
      host: "kiosk.local",
      type: "digital-kiosk",
      port: 9000,
      txt: {
        id: "61b563b5-c768-4b24-8c48-72e49b4231c5",
        protocol: "digital-kiosk-central-v1",
        scheme: "http",
        secureOrigin: "https://kiosk.example.com",
      },
    })
  })

  it("omits HTTPS origins that are local, malformed, or not canonical origins", () => {
    expect(canonicalSecureOrigin("http://kiosk.example.com")).toBeNull()
    expect(canonicalSecureOrigin("https://kiosk.local")).toBeNull()
    expect(canonicalSecureOrigin("https://localhost")).toBeNull()
    expect(canonicalSecureOrigin("https://127.0.0.1")).toBeNull()
    expect(canonicalSecureOrigin("https://kiosk.example.com/api")).toBeNull()
    expect(
      canonicalSecureOrigin("https://user:pass@kiosk.example.com"),
    ).toBeNull()
    expect(canonicalSecureOrigin("not a URL")).toBeNull()
    expect(
      createServiceAnnouncement({
        instanceId: "61b563b5-c768-4b24-8c48-72e49b4231c5",
        hostName: "kiosk",
        port: 8080,
        publicOrigin: "https://127.0.0.1",
      }).txt,
    ).not.toHaveProperty("secureOrigin")
  })
})
