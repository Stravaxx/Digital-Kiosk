import { describe, expect, it } from "vitest"
import {
  isBootstrapAuthorized,
  isLoopbackAddress,
} from "../../server/security/bootstrap.js"

describe("administrator bootstrap access", () => {
  it("recognizes local IPv4 and IPv6 peers, including IPv4-mapped IPv6", () => {
    expect(isLoopbackAddress("127.0.0.1")).toBe(true)
    expect(isLoopbackAddress("127.12.34.56")).toBe(true)
    expect(isLoopbackAddress("::1")).toBe(true)
    expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true)
    expect(isLoopbackAddress("192.168.1.10")).toBe(false)
    expect(isLoopbackAddress(undefined)).toBe(false)
  })

  it("requires the configured secret for non-local clients", () => {
    const secret = "one-time-bootstrap-secret-with-32-chars"
    expect(
      isBootstrapAuthorized({
        remoteAddress: "192.168.1.10",
        configuredSecret: undefined,
        providedSecret: secret,
        allowLoopback: true,
      }),
    ).toBe(false)
    expect(
      isBootstrapAuthorized({
        remoteAddress: "192.168.1.10",
        configuredSecret: secret,
        providedSecret: "incorrect-secret",
        allowLoopback: true,
      }),
    ).toBe(false)
    expect(
      isBootstrapAuthorized({
        remoteAddress: "192.168.1.10",
        configuredSecret: secret,
        providedSecret: secret,
        allowLoopback: true,
      }),
    ).toBe(true)
  })

  it("does not treat a loopback proxy as an authorized production client", () => {
    const secret = "one-time-bootstrap-secret-with-32-chars"
    expect(
      isBootstrapAuthorized({
        remoteAddress: "127.0.0.1",
        configuredSecret: secret,
        providedSecret: undefined,
        allowLoopback: false,
      }),
    ).toBe(false)
    expect(
      isBootstrapAuthorized({
        remoteAddress: "127.0.0.1",
        configuredSecret: secret,
        providedSecret: secret,
        allowLoopback: false,
      }),
    ).toBe(true)
  })

  it("allows loopback bootstrap only when the caller explicitly enables it", () => {
    expect(
      isBootstrapAuthorized({
        remoteAddress: "::1",
        configuredSecret: undefined,
        providedSecret: undefined,
        allowLoopback: true,
      }),
    ).toBe(true)
    expect(
      isBootstrapAuthorized({
        remoteAddress: "::1",
        configuredSecret: undefined,
        providedSecret: undefined,
        allowLoopback: false,
      }),
    ).toBe(false)
  })
})
