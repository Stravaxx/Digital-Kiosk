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
  at = now,
}: {
  layout: unknown
  context?: unknown
  locale?: "fr-FR" | "en-US"
  theme?: "dark" | "light" | "institutional"
  logoBanner?: boolean
  lowVision?: boolean
  at?: Date
}) {
  return renderToStaticMarkup(
    createElement(PlayerContent, {
      announcements: [],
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
  it("shows live room calendar data when no layout is assigned", () => {
    const html = renderContent({
      layout: null,
      context: {
        screen: {
          name: "Écran principal",
          data: { deviceName: "Player accueil", roomId: "room-1" },
        },
        rooms: [
          {
            id: "room-1",
            name: "Salle Atlas",
            data: { number: "101", location: "1er étage" },
          },
        ],
        meetings: [
          {
            id: "meeting-1",
            name: "Réunion d’équipe",
            data: {
              roomId: "room-1",
              startsAt: "2026-10-17T10:30:00.000Z",
              endsAt: "2026-10-17T11:00:00.000Z",
              status: "scheduled",
            },
          },
        ],
      },
    })

    expect(html).toContain('class="player player--layout is-calendar-only"')
    expect(html).toContain(
      'class="layout-calendar layout-calendar--room-schedule is-dedicated"',
    )
    expect(html).toContain("Salle Atlas")
    expect(html).toContain("Réunion d’équipe")
    expect(html).toContain('data-display-theme="dark"')
    expect(html).not.toContain("Player accueil")
    expect(html).not.toContain("idle-welcome")
  })

  it("groups low-vision Player calendar events while preserving runtime fields", () => {
    const html = renderContent({
      layout: null,
      lowVision: true,
      context: {
        screen: {
          name: "MacBook-Pro-de-Valentin.local",
          data: { deviceName: "Player accueil", roomId: "room-1" },
        },
        rooms: [
          {
            id: "room-1",
            name: "Salle Atlas",
            data: { number: "101", location: "1er étage · Aile A" },
          },
        ],
        meetings: [
          {
            id: "active",
            name: "Réunion en cours",
            data: {
              roomId: "room-1",
              startsAt: "2026-10-17T09:30:00.000Z",
              endsAt: "2026-10-17T10:30:00.000Z",
              status: "scheduled",
            },
          },
          {
            id: "upcoming",
            name: "Réunion à venir",
            data: {
              roomId: "room-1",
              startsAt: "2026-10-17T11:00:00.000Z",
              endsAt: "2026-10-17T11:30:00.000Z",
              status: "scheduled",
            },
          },
        ],
      },
    })

    expect(html).toContain("is-low-vision")
    expect(html).toContain("En cours · 1 événement")
    expect(html).toContain("À venir · 1 rendez-vous")
    expect(html).toContain("Réunion en cours")
    expect(html).toContain("Réunion à venir")
    expect(html).toContain("1er étage · Aile A")
    expect(html).not.toContain("Les rendez-vous d’aujourd’hui")
    expect(html).not.toContain("Digital Kiosk")
    expect(html).not.toContain("Player accueil")
    expect(html).not.toContain("MacBook-Pro-de-Valentin.local")
  })

  it("keeps the automatic calendar localized and themed when there are no events", () => {
    const html = renderContent({
      layout: null,
      locale: "en-US",
      theme: "light",
      context: { meetings: [], rooms: [] },
    })

    expect(html).toContain('data-display-theme="light"')
    expect(html).toContain(translate("en-US", "player.roomCalendarNoUpcomingDay"))
    expect(html).not.toContain("Ravi de vous accueillir.")
    expect(html).not.toContain("Wishing you a wonderful day.")
  })

  it("shows a configured logo strip when enabled for the automatic calendar", () => {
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

    expect(html).toContain("has-logo-banner")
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

  it("uses a calendar-only screen without Player announcement or news chrome", () => {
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
    expect(html).toContain("layout-calendar--room-schedule")
    expect(html).not.toContain("layout-screen-brand")
    expect(html).not.toContain("layout-screen-footer")
    expect(html).not.toContain("Announcement chrome")
    expect(html).not.toContain("News chrome")
    expect(html).not.toContain("player-logo-banner")
  })
})
