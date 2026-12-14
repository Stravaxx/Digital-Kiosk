import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { translate } from "../../../localization/runtime"
import { normalizeBroadcastSettings } from "./layout-renderer"
import { PlayerContent } from "./player-content"

const now = new Date("2026-10-17T10:00:00.000Z")
const playback = normalizeBroadcastSettings({})
const displaySettings = {
  lowVision: false,
  theme: "dark" as const,
  logoBanner: false,
}

function renderContent({
  layout,
  context = {},
  locale = "fr-FR",
  theme = "dark" as const,
  logoBanner = false,
  lowVision = false,
  announcements = [],
  at = now,
}: {
  layout: unknown
  context?: unknown
  locale?: "fr-FR" | "en-US"
  theme?: "dark" | "light" | "institutional"
  logoBanner?: boolean
  lowVision?: boolean
  announcements?: unknown[]
  at?: Date
}) {
  return renderToStaticMarkup(
    createElement(PlayerContent, {
      announcements,
      context,
      displaySettings: { ...displaySettings, theme, logoBanner, lowVision },
      layout,
      locale,
      news: [],
      now: at,
      playback,
      t: (key: string, params?: Record<string, string | number>) =>
        translate(locale, key, params),
    }),
  )
}

describe("player screen content", () => {
  it("shows the welcome screen when no layout is assigned", () => {
    const html = renderContent({
      layout: null,
      context: {},
    })

    expect(html).toContain('class="player player--layout is-default-welcome"')
    expect(html).toContain('class="player-default-welcome"')
    expect(html).toContain("Ravi de vous accueillir.")
    expect(html).toContain("layout-weather")
    expect(html).toContain('data-display-theme="dark"')
  })

  it("keeps the no-layout welcome screen localized and themed", () => {
    const html = renderContent({
      layout: null,
      locale: "en-US",
      theme: "light",
      context: {},
    })

    expect(html).toContain('data-display-theme="light"')
    expect(html).toContain(translate("en-US", "player.welcomeMessage01"))
    expect(html).not.toContain("Ravi de vous accueillir.")
  })

  it("shows a configured logo strip when enabled without an assigned layout", () => {
    const html = renderContent({
      layout: null,
      logoBanner: true,
      context: {
        logoBanner: {
          enabled: true,
          logos: [
            {
              assetId: "logo-1",
              position: 0,
              previewName: "Atelier Pro",
              previewMark: "A",
            },
          ],
        },
      },
    })

    expect(html).toContain("player-logo-banner")
    expect(html).toContain("Atelier Pro")
  })

  it("keeps the assigned-layout rendering path unchanged", () => {
    const html = renderContent({
      layout: {
        name: "Assigned layout",
        data: {
          format: "landscape",
          resolution: { width: 1920, height: 1080 },
          widgets: [
            {
              id: "welcome-heading",
              name: "Welcome",
              type: "text",
              x: 0,
              y: 0,
              width: 100,
              height: 100,
              zIndex: 0,
              config: { text: "Assigned content" },
            },
          ],
        },
      },
    })

    expect(html).toContain('class="player player--layout"')
    expect(html).toContain("Assigned content")
    expect(html).toContain("layout-stage")
    expect(html).not.toContain("player--welcome")
  })

  it("keeps announcements visible over calendar layouts", () => {
    const html = renderToStaticMarkup(
      createElement(PlayerContent, {
        announcements: [
          {
            id: "notice",
            title: "Notice",
            message: "Announcement chrome",
            priority: "normal",
            startsAt: "2026-10-17T09:00:00.000Z",
            endsAt: "2026-10-17T11:00:00.000Z",
          },
        ],
        context: {},
        displaySettings: { ...displaySettings, logoBanner: true },
        layout: {
          name: "Room schedule",
          data: {
            format: "landscape",
            layoutMode: "flow",
            resolution: { width: 1920, height: 1080 },
            widgets: [
              {
                id: "calendar",
                name: "Calendar",
                type: "calendar",
                x: 0,
                y: 0,
                width: 100,
                height: 100,
                zIndex: 0,
                config: { displayMode: "room-schedule" },
              },
            ],
          },
        },
        locale: "fr-FR",
        news: [
          {
            id: "news",
            title: "News",
            message: "News chrome",
            appearance: "default",
          },
        ],
        now,
        playback,
        t: (key: string) => translate("fr-FR", key),
      }),
    )

    expect(html).toContain("is-calendar-only")
    expect(html).toContain("is-calendar-only has-announcements")
    expect(html).toContain("layout-calendar--room-schedule")
    expect(html).toContain("Announcement chrome")
    expect(html).not.toContain("News chrome")
  })

  it("keeps active announcements visible without an assigned layout", () => {
    const html = renderContent({
      layout: null,
      announcements: [
        {
          id: "notice",
          title: "Important",
          message: "Information urgente",
          priority: "urgent",
          startsAt: "2026-10-17T09:00:00.000Z",
          endsAt: "2026-10-17T11:00:00.000Z",
        },
      ],
    })

    expect(html).toContain("Information urgente")
    expect(html).toContain('class="player-announcements has-urgent"')
  })

  it("reserves a themed announcement row and applies display low-vision mode", () => {
    const html = renderContent({
      layout: null,
      theme: "light",
      lowVision: true,
      announcements: [
        {
          id: "notice",
          title: "Accessible notice",
          message: "Readable announcement text",
          priority: "high",
          startsAt: "2026-10-17T09:00:00.000Z",
          endsAt: "2026-10-17T11:00:00.000Z",
        },
      ],
    })

    expect(html).toContain(
      'class="player player--layout is-default-welcome has-announcements is-low-vision"',
    )
    expect(html).toContain('data-display-theme="light"')
    expect(html.indexOf("player-default-welcome")).toBeLessThan(
      html.indexOf("player-announcements"),
    )
  })

  it("applies low-vision announcement styling from the layout template", () => {
    const html = renderContent({
      layout: {
        name: "Low vision layout",
        data: {
          displayTemplate: "low-vision",
          format: "landscape",
          resolution: { width: 1920, height: 1080 },
          widgets: [],
        },
      },
      announcements: [
        {
          id: "notice",
          title: "Accessible notice",
          message: "Readable announcement text",
          priority: "normal",
          startsAt: "2026-10-17T09:00:00.000Z",
          endsAt: "2026-10-17T11:00:00.000Z",
        },
      ],
    })

    expect(html).toContain("has-announcements is-low-vision")
  })

  it("reserves announcements outside a full-screen media layout", () => {
    const html = renderContent({
      layout: {
        name: "Full-screen media",
        data: {
          format: "landscape",
          layoutMode: "flow",
          screenComposition: "media-only",
          resolution: { width: 1920, height: 1080 },
          widgets: [
            {
              id: "fullscreen-media",
              name: "Media",
              type: "media",
              x: 0,
              y: 0,
              width: 100,
              height: 100,
              zIndex: 0,
              columnSpan: 12,
              locked: true,
              config: {},
            },
          ],
        },
      },
      announcements: [
        {
          id: "notice",
          title: "Notice",
          message: "Media-safe announcement",
          priority: "urgent",
          startsAt: "2026-10-17T09:00:00.000Z",
          endsAt: "2026-10-17T11:00:00.000Z",
        },
      ],
    })

    expect(html).toContain(
      'class="player player--layout is-media-only has-announcements"',
    )
    expect(html.indexOf("layout-display")).toBeLessThan(
      html.indexOf("player-announcements"),
    )
  })
})
