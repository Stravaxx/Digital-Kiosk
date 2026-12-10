import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const sharedRendererCss = readFileSync(
  new URL("./layout-renderer-shared.css", import.meta.url),
  "utf8",
)
const previewRendererCss = readFileSync(
  new URL("../../../src/components/LayoutRendererPreview.css", import.meta.url),
  "utf8",
)

describe("room calendar layout styles", () => {
  it("keeps the header fixed and independently animates overflowing event groups", () => {
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated\s*\{[^}]*grid-template-rows: auto auto auto minmax\(0, 1fr\) auto;/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated \.layout-calendar__header\s*\{[^}]*align-items: flex-start;/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated \.layout-calendar__card\s*\{[^}]*grid-template-rows: auto minmax\(0, 1fr\) auto;/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated \.layout-calendar__group\s*\{[^}]*flex: 1 1 0;[^}]*overflow: hidden;/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated\s+\.layout-calendar__group-track\.is-animated\s*\{[^}]*ease-in-out infinite alternate;/s,
    )
    expect(sharedRendererCss).toMatch(
      /@media \(max-aspect-ratio: 4\/3\)\s*\{[^}]*\.layout-calendar__group\s*\{[^}]*flex-grow: var\(--room-calendar-group-weight, 1\);/s,
    )
    expect(sharedRendererCss).toContain("@keyframes room-calendar-group-scroll")
  })

  it("keeps time ranges on one line and highlights cancelled rooms", () => {
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated\.is-low-vision \.layout-calendar__hours\s*\{[^}]*flex-direction: row;[^}]*flex-wrap: nowrap;[^}]*white-space: nowrap;/s,
    )
    expect(previewRendererCss).toMatch(
      /\.layout-renderer-preview \.layout-calendar__hours\s*\{[^}]*display: flex;[^}]*flex-wrap: nowrap;[^}]*white-space: nowrap;/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated\s+\.layout-calendar__room-meeting\.is-cancelled\s*\{[^}]*background: rgba\(255, 128, 135, 0\.12\);/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated\.is-low-vision\s+\.layout-calendar__room-meeting\.is-cancelled\s+\.layout-calendar__room\s+strong\s*\{[^}]*color: #ff8087;/s,
    )
    expect(previewRendererCss).toMatch(
      /\.layout-renderer-preview \.layout-calendar__room-meeting\.is-cancelled \.layout-calendar__room strong\s*\{[^}]*color: var\(--calendar-danger\);/s,
    )
  })
})
