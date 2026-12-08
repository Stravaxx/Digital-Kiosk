import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { PlatformMark } from "../../src/components/PlatformMark"

describe("connected device platform marks", () => {
  it("uses the accessible Apple mark for macOS rather than the Linux path", () => {
    const markup = renderToStaticMarkup(
      <PlatformMark platform="macos" label="Apple macOS" />,
    )
    expect(markup).toContain('aria-label="Apple macOS"')
    expect(markup).toContain('viewBox="0 0 814 1000"')
    expect(markup).not.toContain("12.503 0")
    expect(markup).toContain("fill=\"currentColor\"")
  })

  it("renders Windows, Tux, and Android marks with currentColor and labels", () => {
    const windows = renderToStaticMarkup(
      <PlatformMark platform="windows" label="Windows" />,
    )
    const linux = renderToStaticMarkup(
      <PlatformMark platform="linux" label="Linux" />,
    )
    const android = renderToStaticMarkup(
      <PlatformMark platform="android" label="Android" />,
    )
    expect(windows).toContain("M2 5.1 10.2 4v7H2V5.1Z")
    expect(linux).toContain('viewBox="0 0 24 24"')
    expect(linux).toContain("M12.503 0")
    expect(android).toContain('viewBox="0 0 512 512"')
    for (const markup of [windows, linux, android]) {
      expect(markup).toContain("fill=\"currentColor\"")
      expect(markup).toContain('role="img"')
    }
  })

  it("uses a companion device-type icon when the client type is known", () => {
    const markup = renderToStaticMarkup(
      <PlatformMark
        platform="Android"
        label="Phone"
        companion
        deviceType="phone"
      />,
    )
    expect(markup).toContain('aria-label="Phone"')
    expect(markup).toContain("<svg")
    expect(markup).toContain("lucide-smartphone")
  })
})
