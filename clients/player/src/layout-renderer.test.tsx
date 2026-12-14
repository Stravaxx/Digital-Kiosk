import { createElement } from "react"
import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { translate } from "../../../localization/runtime"
import {
  AnnouncementRegion,
  contentReplacementLayout,
  effectiveDisplayTheme,
  groupRoomScheduleMeetings,
  getNextDynamicEventIndex,
  getCalendarScrollDistance,
  getLogoBannerTickerState,
  getLayoutWidgets,
  observeLogoBannerTicker,
  isCalendarOnlyLayout,
  isMediaOnlyLayout,
  LayoutRenderer,
  NewsRegion,
  normalizeBroadcastSettings,
  normalizeScreenDisplaySettings,
  selectActiveAnnouncements,
  selectActiveNews,
  selectDynamicEventMeetings,
  selectInProgressDynamicEventMeetings,
  selectRoomScheduleMeetings,
} from "./layout-renderer"

const now = new Date("2026-10-17T10:00:00.000Z")
const playerCss = readFileSync(new URL("./index.css", import.meta.url), "utf8")
const sharedRendererCss = readFileSync(
  new URL("./layout-renderer-shared.css", import.meta.url),
  "utf8",
)
const previewRendererCss = readFileSync(
  new URL("../../../src/components/LayoutRendererPreview.css", import.meta.url),
  "utf8",
)
const playerRendererSource = readFileSync(
  new URL("./layout-renderer.tsx", import.meta.url),
  "utf8",
)

function renderAtViewport(width: number, height: number, render: () => string) {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { innerWidth: width, innerHeight: height } as Window,
  })
  try {
    return render()
  } finally {
    if (previousWindow) {
      Object.defineProperty(globalThis, "window", previousWindow)
    } else {
      Reflect.deleteProperty(globalThis, "window")
    }
  }
}

function widget(
  id: string,
  type: string,
  config: Record<string, unknown> = {},
  placement = { x: 0, y: 0, width: 100, height: 100 },
) {
  return {
    id,
    name: `${type} de test`,
    type,
    ...placement,
    zIndex: 0,
    config,
  }
}

function markup(
  widgets: unknown[],
  context: unknown = {},
  locale: "fr-FR" | "en-US" = "fr-FR",
  layoutMode: "freeform" | "flow" = "freeform",
  previewMode = false,
) {
  return renderToStaticMarkup(
    createElement(LayoutRenderer, {
      layout: {
        name: "Layout configuré",
        data: {
          format: "landscape",
          layoutMode,
          resolution: { width: 1920, height: 1080 },
          widgets,
        },
      },
      context,
      previewMode,
      now,
      locale,
      t: (key, params) => translate(locale, key, params),
    }),
  )
}

describe("player layout renderer", () => {
  it("renders server-supplied weather without Player-side location or API requests", () => {
    const html = markup(
      [
        widget("weather-id", "weather", {
          latitude: 48.86,
          longitude: 2.35,
        }),
      ],
      {
        weather: [
          {
            latitude: 48.86,
            longitude: 2.35,
            stale: false,
            current: { temperature_2m: 12.5, weather_code: 2 },
          },
        ],
      },
    )

    expect(html).toContain("13°C")
    expect(playerRendererSource).not.toContain(
      "https://api.open-meteo.com/v1/forecast",
    )
    expect(playerRendererSource).not.toContain("navigator.geolocation")
  })

  it("selects active and upcoming events, then advances to the next eventful day", () => {
    const meeting = (
      id: string,
      startsAt: string,
      endsAt: string,
      cancelled = false,
    ) => ({
      id,
      title: id,
      description: "",
      room: "Salle Atlas",
      roomNumber: "",
      place: "",
      startsAt: new Date(startsAt),
      endsAt: new Date(endsAt),
      cancelled,
    })
    const schedule = [
      meeting("ended", "2026-10-17T08:00:00Z", "2026-10-17T09:00:00Z"),
      meeting("active", "2026-10-17T09:30:00Z", "2026-10-17T10:30:00Z"),
      meeting(
        "cancelled-upcoming",
        "2026-10-17T10:15:00Z",
        "2026-10-17T11:00:00Z",
        true,
      ),
      meeting(
        "cancelled-ended",
        "2026-10-17T08:00:00Z",
        "2026-10-17T09:00:00Z",
        true,
      ),
      meeting("upcoming", "2026-10-17T11:00:00Z", "2026-10-17T11:30:00Z"),
      meeting("tomorrow", "2026-10-18T09:00:00Z", "2026-10-18T10:00:00Z"),
    ]

    const currentDay = selectRoomScheduleMeetings(
      schedule,
      new Date("2026-10-17T10:00:00Z"),
      "UTC",
    )
    expect(currentDay.meetings.map(({ id }) => id)).toEqual([
      "active",
      "cancelled-upcoming",
      "upcoming",
    ])

    const afterToday = selectRoomScheduleMeetings(
      schedule,
      new Date("2026-10-17T12:00:00Z"),
      "UTC",
    )
    expect(afterToday.dateKey).toBe("2026-10-18")
    expect(afterToday.meetings.map(({ id }) => id)).toEqual(["tomorrow"])

    const skipsEmptyTomorrow = selectRoomScheduleMeetings(
      [
        schedule[0]!,
        meeting("next-week", "2026-10-19T09:00:00Z", "2026-10-19T10:00:00Z"),
      ],
      new Date("2026-10-17T12:00:00Z"),
      "UTC",
    )
    expect(skipsEmptyTomorrow.dateKey).toBe("2026-10-19")
    expect(skipsEmptyTomorrow.meetings.map(({ id }) => id)).toEqual([
      "next-week",
    ])

    const noFutureEvents = selectRoomScheduleMeetings(
      [schedule[0]!],
      new Date("2026-10-17T12:00:00Z"),
      "UTC",
    )
    expect(noFutureEvents).toEqual({ dateKey: null, meetings: [] })
  })

  it("pins started and upcoming room meetings in separate groups without moving canceled rows", () => {
    const meeting = (
      id: string,
      startsAt: string,
      endsAt: string,
      cancelled = false,
    ) => ({
      id,
      title: id,
      description: "",
      room: "Salle Atlas",
      roomNumber: "101",
      place: "1er étage",
      startsAt: new Date(startsAt),
      endsAt: new Date(endsAt),
      cancelled,
    })
    const meetings = [
      meeting("started", "2026-10-17T09:30:00Z", "2026-10-17T10:30:00Z"),
      meeting("upcoming", "2026-10-17T10:30:00Z", "2026-10-17T11:00:00Z"),
      meeting(
        "cancelled-in-progress",
        "2026-10-17T09:00:00Z",
        "2026-10-17T10:45:00Z",
        true,
      ),
      meeting(
        "cancelled-upcoming",
        "2026-10-17T11:00:00Z",
        "2026-10-17T11:30:00Z",
        true,
      ),
      meeting("completed", "2026-10-17T08:00:00Z", "2026-10-17T09:00:00Z"),
    ]
    const selected = selectRoomScheduleMeetings(meetings, now, "UTC").meetings
    const groups = groupRoomScheduleMeetings(selected, now)

    expect(groups.started.map(({ id }) => id)).toEqual(["started"])
    expect(groups.upcoming.map(({ id }) => id)).toEqual([
      "upcoming",
      "cancelled-in-progress",
      "cancelled-upcoming",
    ])
    expect(
      [...groups.started, ...groups.upcoming].map(({ id }) => id),
    ).not.toContain("completed")

    const renderCalendar = (
      format: "landscape" | "portrait",
      lowVision: boolean,
      schedule = meetings,
      maxEvents = 20,
    ) =>
      renderToStaticMarkup(
        createElement(LayoutRenderer, {
          layout: {
            name: "Calendrier des salles",
            data: {
              format,
              layoutMode: "flow",
              resolution:
                format === "portrait"
                  ? { width: 1080, height: 1920 }
                  : { width: 1920, height: 1080 },
              widgets: [
                widget("calendar", "calendar", {
                  displayMode: "room-schedule",
                  layoutComposition: "room-calendar",
                  maxEvents,
                }),
              ],
            },
          },
          context: {
            rooms: [
              {
                id: "room-a",
                name: "Salle Atlas",
                data: { number: "101" },
              },
            ],
            meetings: schedule.map((item) => ({
              id: item.id,
              name: item.title,
              data: {
                roomId: "room-a",
                startsAt: item.startsAt.toISOString(),
                endsAt: item.endsAt.toISOString(),
                status: item.cancelled ? "cancelled" : "scheduled",
              },
            })),
          },
          now,
          previewMode: true,
          displaySettings: {
            lowVision,
            theme: "dark",
            logoBanner: false,
          },
          locale: "fr-FR",
          t: (key, params) => translate("fr-FR", key, params),
        }),
      )

    const landscape = renderCalendar("landscape", false)
    const startedGroup = landscape.indexOf('data-room-schedule-group="started"')
    const upcomingGroup = landscape.indexOf(
      'data-room-schedule-group="upcoming"',
    )
    expect(landscape).toContain('data-room-schedule-pinned="true"')
    expect(landscape).not.toContain("layout-calendar__track")
    expect(landscape).not.toContain('class="layout-calendar__schedule"')
    expect(startedGroup).toBeGreaterThanOrEqual(0)
    expect(startedGroup).toBeLessThan(upcomingGroup)
    expect(landscape).not.toContain("completed")
    const upcomingGroupMarkup = landscape.slice(
      upcomingGroup,
      landscape.indexOf("</section>", upcomingGroup),
    )
    expect(upcomingGroupMarkup).toContain("cancelled-in-progress")
    expect(upcomingGroupMarkup).toContain("Annulé")
    expect(upcomingGroupMarkup).toContain("is-cancelled")

    const longSchedule = [
      ...meetings,
      ...Array.from({ length: 12 }, (_, index) =>
        meeting(
          `long-${index}`,
          `2026-10-17T13:${String(index).padStart(2, "0")}:00Z`,
          "2026-10-17T14:00:00Z",
        ),
      ),
    ]
    const longLandscape = renderCalendar("landscape", false, longSchedule)
    expect(
      longLandscape.match(/<article class="layout-calendar__room-meeting/g),
    ).toHaveLength(16)
    const limitedLandscape = renderCalendar(
      "landscape",
      false,
      meetings,
      1,
    )
    expect(
      limitedLandscape.match(/<article class="layout-calendar__room-meeting/g),
    ).toHaveLength(1)
    expect(longLandscape).not.toContain('class="layout-calendar__schedule"')
    expect(longLandscape).not.toContain("layout-calendar__track")
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated\s+\.layout-calendar__group\s*\{[^}]*flex:\s*1 1 0;[^}]*overflow:\s*hidden;/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated \.layout-calendar__pinned-groups\s*\{[^}]*min-height:\s*0;[^}]*overflow:\s*hidden;/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated \.layout-calendar__pinned-groups\s+\.layout-calendar__room-meeting\s*\{[^}]*flex:\s*0 0 auto;/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated\s*\{[^}]*grid-template-rows:\s*auto auto auto minmax\(0, 1fr\) auto;[^}]*overflow:\s*visible;/s,
    )
    expect(sharedRendererCss).toMatch(
      /\[data-flow-role="calendar"\]\s*\{[^}]*overflow:\s*visible;/s,
    )

    const portraitLowVision = renderCalendar("portrait", true)
    expect(portraitLowVision).toContain('data-format="portrait"')
    expect(portraitLowVision).toContain(
      "layout-calendar--room-schedule is-dedicated is-low-vision",
    )
    expect(portraitLowVision).toContain('data-room-schedule-pinned="true"')
    expect(portraitLowVision).not.toContain("layout-calendar__track")
    expect(portraitLowVision).not.toContain('class="layout-calendar__schedule"')
    expect(sharedRendererCss).toContain(
      ".layout-calendar--room-schedule.is-dedicated.is-low-vision\n  .layout-calendar__group h3",
    )
    expect(sharedRendererCss).toContain(
      ".layout-renderer-preview\n  .layout-stage.is-low-vision\n  .layout-widget\n  .layout-calendar--room-schedule.is-dedicated.is-low-vision",
    )
    expect(sharedRendererCss).toContain("color: #ff9299;")
    expect(sharedRendererCss).toContain(
      '.layout-renderer-preview[data-format="portrait"] .layout-calendar--room-schedule.is-dedicated',
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated \.layout-calendar__pinned-groups\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*overflow:\s*hidden;/s,
    )
  })

  it("recognizes a single calendar as a dedicated display layout", () => {
    const calendarLayout = {
      data: {
        widgets: [widget("calendar", "calendar")],
      },
    }

    expect(isCalendarOnlyLayout(calendarLayout)).toBe(true)
    expect(isCalendarOnlyLayout({ data: { widgets: [] } })).toBe(false)
  })

  it("selects news within its display window and normalizes its appearance", () => {
    const news = selectActiveNews(
      [
        {
          id: "valid",
          title: "Actualité",
          message: "Information à afficher.",
          contentHtml: "<p>Information à afficher.</p>",
          startsAt: "2026-10-17T09:00:00.000Z",
          endsAt: "2026-10-17T11:00:00.000Z",
          appearance: "warning",
        },
        {
          id: "upcoming",
          title: "À venir",
          message: "Pas encore diffusée.",
          startsAt: "2026-10-17T10:01:00.000Z",
          endsAt: "2026-10-17T11:00:00.000Z",
        },
        {
          id: "expired",
          title: "Expirée",
          message: "Plus diffusée.",
          startsAt: "2026-10-17T09:00:00.000Z",
          endsAt: "2026-10-17T10:00:00.000Z",
        },
      ],
      now,
    )

    expect(news).toEqual([
      {
        id: "valid",
        title: "Actualité",
        message: "Information à afficher.",
        contentHtml: "<p>Information à afficher.</p>",
        appearance: "warning",
        startsAt: "2026-10-17T09:00:00.000Z",
        endsAt: "2026-10-17T11:00:00.000Z",
      },
    ])
  })

  it("renders multiple rich news cards with their selected appearance", () => {
    const html = renderToStaticMarkup(
      createElement(NewsRegion, {
        news: selectActiveNews(
          [
            {
              id: "news-1",
              title: "Actualité du jour",
              message: "Le lieu est ouvert.",
              contentHtml: "<p>Le lieu est <strong>ouvert</strong>.</p>",
              appearance: "alert",
            },
            {
              id: "news-2",
              title: "Information",
              message: "Markdown",
            },
          ],
          now,
        ),
        t: (key) => translate("fr-FR", key),
      }),
    )

    expect(html).toContain('aria-label="Actualités du lieu"')
    expect(html).toContain("<h2>Actualité du jour</h2>")
    expect(html).toContain("player-news__item--alert")
    expect(html).toContain("Le lieu est <strong>ouvert</strong>.")
    expect(html).toContain("<h2>Information</h2>")
    expect(playerCss).toContain("grid-auto-rows: minmax(104px, auto)")
  })

  it("filters announcements to the current window and orders by priority", () => {
    const announcements = [
      {
        id: "normal",
        title: "Information",
        message: "Information de service",
        priority: "normal",
        startsAt: "2026-10-17T09:00:00+00:00",
        endsAt: "2026-10-17T11:00:00+00:00",
      },
      {
        id: "urgent",
        title: "Urgent",
        message: "Évacuation",
        priority: "urgent",
        startsAt: "2026-10-17T09:30:00+00:00",
        endsAt: "2026-10-17T10:30:00+00:00",
      },
      {
        id: "upcoming",
        title: "À venir",
        message: "Plus tard",
        priority: "urgent",
        startsAt: "2026-10-17T10:01:00+00:00",
        endsAt: "2026-10-17T11:00:00+00:00",
      },
      {
        id: "expired",
        title: "Expirée",
        message: "Ancienne",
        priority: "high",
        startsAt: "2026-10-17T08:00:00+00:00",
        endsAt: "2026-10-17T10:00:00+00:00",
      },
    ]

    expect(
      selectActiveAnnouncements(announcements, now).map(({ id }) => id),
    ).toEqual(["urgent", "normal"])
  })

  it("renders urgent announcements in the dedicated accessible priority region", () => {
    const html = renderToStaticMarkup(
      createElement(AnnouncementRegion, {
        announcements: [
          {
            id: "urgent",
            title: "Évacuation",
            message: "Veuillez quitter le bâtiment.",
            priority: "urgent",
            startsAt: "2026-10-17T09:00:00.000Z",
            endsAt: "2026-10-17T11:00:00.000Z",
          },
        ],
        locale: "en-US",
        t: (key) => translate("en-US", key),
      }),
    )

    expect(html).toContain('class="player-announcements has-urgent"')
    expect(html).toContain('role="alert"')
    expect(html).toContain('data-priority="urgent"')
    expect(html).toContain("Évacuation")
    expect(html).toContain("Veuillez quitter le bâtiment.")
  })

  it("keeps every announcement in the reserved, scrollable row", () => {
    const html = renderToStaticMarkup(
      createElement(AnnouncementRegion, {
        announcements: ["urgent", "high", "normal", "normal"].map(
          (priority, index) => ({
            id: `notice-${index}`,
            title: `Notice ${index}`,
            message: `Message ${index}`,
            priority: priority as "urgent" | "high" | "normal",
            startsAt: "2026-10-17T09:00:00.000Z",
            endsAt: "2026-10-17T11:00:00.000Z",
          }),
        ),
        locale: "en-US",
        t: (key) => translate("en-US", key),
      }),
    )
    const dockStyles = playerCss.match(
      /\.player-announcements\s*\{([^}]*)\}/,
    )?.[1]

    expect(html).toContain("Message 3")
    expect(dockStyles).toContain("position: relative")
    expect(dockStyles).toContain("overflow: auto")
    expect(dockStyles).not.toContain("position: absolute")
    expect(playerCss).toContain(".player--layout.has-announcements {")
    expect(playerCss).toContain(".player--layout.has-announcements.has-news {")
    expect(playerCss).toContain(".player--layout.is-calendar-only {")
    expect(playerCss).toContain(".player--layout.is-media-only {")
  })

  it("styles announcement cards for display themes and enlarges them for low vision", () => {
    expect(playerCss).toContain(
      '.player--layout[data-display-theme="light"] .player-announcements',
    )
    expect(playerCss).toContain(
      '.player--layout[data-display-theme="institutional"] .player-announcements',
    )
    expect(playerCss).toContain(
      '.player--layout[data-display-theme="high-contrast"] .player-announcements',
    )
    expect(playerCss).toContain(
      ".player--layout.is-low-vision .player-announcement h2",
    )
    expect(playerCss).toContain("font-size: clamp(24px, 2.2vw, 40px)")
    expect(playerCss).toContain("font-size: clamp(20px, 1.7vw, 32px)")
    expect(playerCss).toContain(
      ".player--layout.is-default-welcome.has-announcements .player-default-welcome",
    )
  })

  it("normalizes per-screen theme and low-vision settings with safe defaults", () => {
    expect(
      normalizeScreenDisplaySettings({
        data: {
          displaySettings: { lowVision: true, theme: "light" },
        },
      }),
    ).toEqual({ lowVision: true, theme: "light", logoBanner: false })
    expect(
      normalizeScreenDisplaySettings({
        data: {
          displaySettings: { lowVision: "yes", theme: "custom" },
        },
      }),
    ).toEqual({ lowVision: false, theme: "dark", logoBanner: false })
  })

  it("preserves the selected theme when low-vision mode is enabled", () => {
    const lightSettings = {
      lowVision: false,
      theme: "light" as const,
      logoBanner: false,
    }

    expect(effectiveDisplayTheme(lightSettings, null)).toBe("light")
    expect(
      effectiveDisplayTheme({ ...lightSettings, lowVision: true }, null),
    ).toBe("light")
    expect(
      effectiveDisplayTheme(lightSettings, {
        data: { displayTemplate: "low-vision" },
      }),
    ).toBe("light")
  })

  it("applies the selected screen theme and low-vision typography to the rendered stage", () => {
    const layout = {
      name: "Layout configuré",
      data: {
        format: "landscape",
        resolution: { width: 1920, height: 1080 },
        widgets: [widget("calendar-id", "calendar")],
      },
    }
    const html = renderToStaticMarkup(
      createElement(LayoutRenderer, {
        layout,
        context: {},
        now,
        displaySettings: {
          theme: "light",
          lowVision: true,
          logoBanner: false,
        },
        locale: "fr-FR",
        t: (key) => translate("fr-FR", key),
      }),
    )

    expect(html).toContain('class="layout-stage is-low-vision"')
    expect(html).toContain('data-display-theme="light"')
  })

  it("uses the standard and low-vision room-calendar column compositions", () => {
    const layout = {
      name: "Calendrier des salles",
      data: {
        layoutMode: "flow",
        resolution: { width: 1920, height: 1080 },
        widgets: [
          widget("calendar", "calendar", {
            displayMode: "room-schedule",
            layoutComposition: "room-calendar",
          }),
        ],
      },
    }
    const context = {
      locationName: "Maison des associations",
      rooms: [
        {
          id: "room-a",
          name: "Salle Atlas",
          data: { number: "101", floor: "1er étage", location: "Aile A" },
        },
      ],
      meetings: [
        {
          id: "meeting-a",
          name: "Assemblée annuelle",
          data: {
            roomId: "room-a",
            startsAt: "2026-10-17T11:00:00.000Z",
            endsAt: "2026-10-17T12:30:00.000Z",
            status: "scheduled",
          },
        },
      ],
    }
    const renderCalendar = (lowVision: boolean) =>
      renderToStaticMarkup(
        createElement(LayoutRenderer, {
          layout,
          context,
          now,
          displaySettings: {
            lowVision,
            theme: "dark",
            logoBanner: false,
          },
          locale: "fr-FR",
          t: (key, params) => translate("fr-FR", key, params),
        }),
      )

    const standardHtml = renderCalendar(false)
    const standardRowStart = standardHtml.indexOf(
      '<article class="layout-calendar__room-meeting',
    )
    const standardRow = standardHtml.slice(
      standardRowStart,
      standardHtml.indexOf("</article>", standardRowStart),
    )
    const standardFieldOrder = [
      'class="layout-calendar__room"',
      'class="layout-calendar__place"',
      'class="layout-calendar__event"',
      'class="layout-calendar__event-date"',
      'class="layout-calendar__hour is-start"',
      'class="layout-calendar__hour is-end"',
      'class="layout-calendar__status"',
    ].map((field) => standardRow.indexOf(field))
    expect(standardFieldOrder.every((position) => position >= 0)).toBe(true)
    expect(standardFieldOrder).toEqual(
      [...standardFieldOrder].sort((a, b) => a - b),
    )
    expect(standardHtml).not.toContain("layout-calendar__info-headings")
    expect(standardHtml).not.toContain("layout-calendar__portrait-columns")
    expect(standardHtml).not.toContain("layout-calendar__columns")
    expect(standardHtml).not.toContain("Étage / emplacement")
    expect(playerRendererSource).toContain("scrollDistance / 30")
    expect(sharedRendererCss).toContain(
      "var(--room-group-scroll-duration, 24s) ease-in-out infinite alternate",
    )
    expect(standardRow).toContain("Salle Atlas · 101")
    expect(standardRow).toContain("1er étage · Aile A")

    const lowVisionHtml = renderCalendar(true)
    const lowVisionRowStart = lowVisionHtml.indexOf(
      '<article class="layout-calendar__room-meeting',
    )
    const lowVisionRow = lowVisionHtml.slice(
      lowVisionRowStart,
      lowVisionHtml.indexOf("</article>", lowVisionRowStart),
    )
    const lowVisionFieldOrder = [
      'class="layout-calendar__room"',
      'class="layout-calendar__event"',
      'class="layout-calendar__hours"',
      'class="layout-calendar__status"',
    ].map((field) => lowVisionRow.indexOf(field))
    const lowVisionRoom = lowVisionRow.slice(
      lowVisionFieldOrder[0],
      lowVisionFieldOrder[1],
    )
    const lowVisionEvent = lowVisionRow.slice(
      lowVisionFieldOrder[1],
      lowVisionFieldOrder[2],
    )

    expect(lowVisionFieldOrder.every((position) => position >= 0)).toBe(true)
    expect(lowVisionFieldOrder).toEqual(
      [...lowVisionFieldOrder].sort((a, b) => a - b),
    )
    expect(lowVisionRoom).toContain("Salle Atlas · 101")
    expect(lowVisionRoom).toContain("1er étage · Aile A")
    expect(lowVisionEvent).toContain("Assemblée annuelle")
    expect(lowVisionEvent).toContain("17/10/2026")
    expect(lowVisionRow).toContain("→")
    expect(lowVisionHtml).toContain("is-low-vision")
    expect(lowVisionHtml).toContain("Maison des associations")
    expect(lowVisionHtml).not.toContain("Mode malvoyant")
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated\.is-low-vision \.layout-calendar__room-meeting\s*\{[^}]*minmax\(0, 1fr\)\s+minmax\(0, 1\.8fr\)\s+minmax\(120px, 0\.95fr\)\s+minmax\(140px, 1fr\)/s,
    )
    const standardGridRules = [
      ...sharedRendererCss.matchAll(
        /\.layout-calendar--room-schedule\.is-dedicated \.layout-calendar__columns,\s*\.layout-calendar--room-schedule\.is-dedicated \.layout-calendar__info-headings,\s*\.layout-calendar--room-schedule\.is-dedicated \.layout-calendar__room-meeting\s*\{([^}]*)\}/gs,
      ),
    ]
    expect(standardGridRules).toHaveLength(1)
    expect(standardGridRules[0]?.[1]?.match(/minmax\([^)]*\)/g)).toEqual([
      "minmax(145px, 1fr)",
      "minmax(160px, 1fr)",
      "minmax(220px, 1.8fr)",
      "minmax(120px, 0.85fr)",
      "minmax(90px, 0.58fr)",
      "minmax(90px, 0.58fr)",
      "minmax(170px, 1.15fr)",
    ])
    const lowVisionGridRules = [
      ...sharedRendererCss.matchAll(
        /^\.layout-calendar--room-schedule\.is-dedicated\.is-low-vision\s+\.layout-calendar__room-meeting\s*\{([^}]*)\}/gm,
      ),
    ]
    expect(lowVisionGridRules).toHaveLength(1)
    expect(lowVisionGridRules[0]?.[1]?.match(/minmax\([^)]*\)/g)).toEqual([
      "minmax(0, 1fr)",
      "minmax(0, 1.8fr)",
      "minmax(120px, 0.95fr)",
      "minmax(140px, 1fr)",
    ])
    expect(sharedRendererCss).not.toContain("minmax(0, 1.65fr)")
    expect(sharedRendererCss).toContain("@media (max-aspect-ratio: 4/3)")
    expect(standardHtml).toContain('data-room-schedule-pinned="true"')
    expect(standardHtml).not.toContain('class="layout-calendar__schedule"')
  })

  it("omits room-calendar column headings in every display format", () => {
    const renderCalendar = (
      format: "landscape" | "portrait" = "landscape",
      lowVision = false,
      dedicated = true,
    ) => {
      const calendar = widget("calendar", "calendar", {
        displayMode: "room-schedule",
        ...(dedicated ? { layoutComposition: "room-calendar" } : {}),
      })
      const widgets = dedicated
        ? [calendar]
        : [widget("welcome", "text", { text: "Bienvenue" }), calendar]

      return renderToStaticMarkup(
        createElement(LayoutRenderer, {
          layout: {
            name: "Calendrier des salles",
            data: {
              format,
              layoutMode: "flow",
              resolution: { width: 1080, height: 1920 },
              widgets,
            },
          },
          context: {
            rooms: [{ id: "room-a", name: "Salle Atlas" }],
            meetings: [
              {
                id: "meeting-a",
                name: "Assemblée annuelle",
                data: {
                  roomId: "room-a",
                  startsAt: "2026-10-17T11:00:00.000Z",
                  endsAt: "2026-10-17T12:30:00.000Z",
                  status: "scheduled",
                },
              },
            ],
          },
          now,
          previewMode: true,
          displaySettings: {
            lowVision,
            theme: "dark",
            logoBanner: false,
          },
          locale: "fr-FR",
          t: (key, params) => translate("fr-FR", key, params),
        }),
      )
    }

    const landscape = renderCalendar()
    expect(landscape).not.toContain("layout-calendar__info-headings")
    expect(landscape).not.toContain("layout-calendar__portrait-columns")
    expect(landscape).not.toContain("layout-calendar__columns")
    expect(landscape).not.toContain("Étage / emplacement")

    const portrait = renderCalendar("portrait")
    expect(portrait).toContain('data-format="portrait"')
    expect(portrait).not.toContain("layout-calendar__info-headings")
    expect(portrait).not.toContain("layout-calendar__portrait-columns")
    expect(portrait).not.toContain("Étage / emplacement")

    const lowVision = renderCalendar("landscape", true)
    expect(lowVision).not.toContain("layout-calendar__info-headings")
    expect(lowVision).not.toContain("layout-calendar__portrait-columns")
    const lowVisionHeadingStart = lowVision.indexOf(
      'class="layout-calendar__heading"',
    )
    const lowVisionHeading = lowVision.slice(
      lowVisionHeadingStart,
      lowVision.indexOf("</div>", lowVisionHeadingStart),
    )
    expect(lowVisionHeading).not.toContain("<time")
    expect(lowVision).toContain('class="layout-calendar__date"')
    expect(renderCalendar("landscape", false, false)).not.toContain(
      "layout-calendar__info-headings",
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;/s,
    )
    expect(sharedRendererCss).toContain(
      'grid-template-areas:\n    "summary"\n    "schedule"\n    "note";',
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar--room-schedule\.is-dedicated \.layout-calendar__pinned-groups,\s*\.layout-calendar--room-schedule\.is-dedicated \.layout-calendar__schedule,\s*\.layout-calendar--room-schedule\.is-dedicated \.layout-calendar__empty\s*\{[^}]*grid-area:\s*schedule;/s,
    )
  })

  it("uses the current theme's primary color for weather icons and safely renders banner Markdown", () => {
    const layout = {
      name: "Calendrier des salles",
      data: {
        layoutMode: "flow",
        format: "landscape",
        resolution: { width: 1920, height: 1080 },
        widgets: [
          widget("calendar", "calendar", {
            displayMode: "room-schedule",
            layoutComposition: "room-calendar",
          }),
        ],
      },
    }
    const weatherPreview = renderToStaticMarkup(
      createElement(LayoutRenderer, {
        layout,
        context: {
          logoBanner: {
            enabled: true,
            caption: "**Informations utiles** <img src=x onerror=alert(1)>",
            logos: [
              {
                assetId: "preview-logo",
                position: 0,
                previewName: "Association",
              },
            ],
          },
        },
        now,
        displaySettings: {
          lowVision: false,
          theme: "light",
          logoBanner: true,
        },
        locale: "fr-FR",
        t: (key, params) => translate("fr-FR", key, params),
        previewMode: true,
      }),
    )

    expect(weatherPreview).toContain("layout-weather__placeholder-icon")
    expect(weatherPreview).toContain(
      "<strong>Informations utiles</strong> &lt;img src=x onerror=alert(1)&gt;",
    )
    expect(weatherPreview).not.toContain("<img src=x")
    expect(sharedRendererCss).toContain(
      '.layout-stage[data-display-theme="light"] .layout-weather__icon {\n  color: #0f766e;',
    )
    expect(sharedRendererCss).toContain(
      '.layout-stage[data-display-theme="institutional"] .layout-weather__icon {\n  color: #8ce2db;',
    )
  })

  it("adapts flow layouts to the Player viewport without changing historical layouts", () => {
    const layout = {
      name: "Adaptive flow",
      data: {
        layoutMode: "flow",
        resolution: { width: 1920, height: 1080 },
        widgets: [widget("portrait-widget", "text", { text: "Portrait" })],
        landscapeWidgets: [
          widget("landscape-widget", "text", { text: "Landscape" }),
        ],
      },
    }
    const render = (layoutMode: "flow" | "freeform") =>
      renderToStaticMarkup(
        createElement(LayoutRenderer, {
          layout: {
            ...layout,
            data: { ...layout.data, layoutMode },
          },
          context: {},
          now,
          locale: "fr-FR",
          t: (key) => translate("fr-FR", key),
        }),
      )

    const portraitFlow = renderAtViewport(1080, 1920, () => render("flow"))
    const landscapeFlow = renderAtViewport(1920, 1080, () => render("flow"))
    const portraitHistorical = renderAtViewport(1080, 1920, () =>
      render("freeform"),
    )

    expect(portraitFlow).toContain("aspect-ratio:1080 / 1920")
    expect(portraitFlow).toContain("--layout-aspect:0.5625")
    expect(portraitFlow).toContain('data-widget-id="portrait-widget"')
    expect(portraitFlow).not.toContain('data-widget-id="landscape-widget"')
    expect(landscapeFlow).toContain("aspect-ratio:1920 / 1080")
    expect(landscapeFlow).toContain('data-widget-id="landscape-widget"')
    expect(portraitHistorical).toContain("aspect-ratio:1080 / 1920")
    expect(playerCss).toContain(
      ".layout-stage.is-flow {\n  display: grid;\n  grid-template-columns: repeat(12, minmax(0, 1fr));",
    )
    expect(playerCss).toContain(
      "@media (max-aspect-ratio: 4/3) {\n  .player--layout { height: 100dvh; min-height: 100dvh; }\n  .layout-stage.is-flow { grid-template-columns: repeat(4, minmax(0, 1fr));",
    )
    expect(playerCss).toContain(
      '@media (max-width: 350px) and (max-height: 650px) {\n  .layout-stage.is-flow[data-flow-composition="calendar-information-media"] {\n    grid-template-rows:',
    )
    expect(playerCss).toContain("minmax(210px, 1.7fr)")
    expect(playerCss).toContain("min-height: 82px;")
    expect(playerCss).toContain("font-size: clamp(32px, 9.5vw, 34px);")
    expect(playerCss).toContain("gap: 0.04em;")
  })

  it("fills the real viewport for freeform layouts instead of letterboxing a media-only box", () => {
    const layout = {
      name: "Test 1",
      data: {
        layoutMode: "freeform",
        resolution: { width: 1920, height: 1080 },
        widgets: [
          widget("title", "text", { text: "Test 1" }, {
            x: 4,
            y: 4,
            width: 92,
            height: 18,
          }),
          widget("media", "media", {}, {
            x: 4,
            y: 26,
            width: 92,
            height: 68,
          }),
        ],
      },
    }
    const render = (width: number, height: number) =>
      renderAtViewport(width, height, () =>
        renderToStaticMarkup(
          createElement(LayoutRenderer, {
            layout,
            context: {},
            now,
            locale: "en-US",
            t: (key) => translate("en-US", key),
          }),
        ),
      )

    const portrait = render(1080, 1920)
    const landscape = render(1920, 1080)

    expect(portrait).toContain("aspect-ratio:1080 / 1920")
    expect(portrait).toContain('data-widget-id="title"')
    expect(portrait).toContain('data-widget-id="media"')
    expect(portrait).toContain("No media configured")
    expect(landscape).toContain("aspect-ratio:1920 / 1080")
    expect(playerCss).toContain("width: 100%;\n  height: 100%;")
    expect(playerCss).toContain("background:\n    linear-gradient")
  })

  it("renders complete reference preset compositions from configured widgets", () => {
    const presets = [
      {
        name: "room-calendar",
        widgets: [
          widget("room-calendar", "calendar", { displayMode: "room-schedule" }),
        ],
        composition: "room-calendar",
      },
      {
        name: "wayfinding",
        widgets: [
          widget("wayfinding", "wayfinding", {
            roomId: "room-a",
            direction: "right",
          }),
        ],
        composition: "wayfinding",
      },
      {
        name: "today-schedule",
        widgets: [
          widget("headline", "text", { text: "Votre programme d'aujourd'hui" }),
          widget("clock", "clock"),
          widget("date", "date"),
          widget("calendar", "calendar", { displayMode: "room-schedule" }),
          widget("notice", "text", { text: "Le café des projets" }),
          widget("media", "media"),
        ],
        composition: "today-schedule",
      },
      {
        name: "next-event",
        widgets: [
          widget("headline", "text", { text: "Prochain rendez-vous" }),
          widget("clock", "clock"),
          widget("date", "date"),
          widget("calendar", "calendar", {
            displayMode: "next-event",
            maxEvents: 10,
          }),
        ],
        composition: "next-event",
      },
      {
        name: "important-cancelled-event",
        widgets: [
          widget("headline", "text", { text: "Événement important" }),
          widget("calendar", "calendar", {
            displayMode: "important-event",
            maxEvents: 10,
          }),
        ],
        composition: "important-cancelled-event",
      },
      {
        name: "news",
        widgets: [
          widget("headline", "text", { text: "Bienvenue à la Maison" }),
          widget("media", "media"),
          widget("announcement", "text", {
            text: "Retrouvez notre équipe dans le hall.",
          }),
        ],
        composition: "news-announcements",
      },
    ]

    for (const preset of presets) {
      const html = markup(preset.widgets, {}, "fr-FR", "flow")
      expect(html).toContain(`data-flow-composition="${preset.composition}"`)
      for (const item of preset.widgets) {
        expect(html).toContain(`data-widget-id="${item.id}"`)
      }
    }

    expect(playerCss).toContain('[data-flow-composition="room-calendar"]')
    expect(playerCss).toContain('[data-flow-composition="wayfinding"]')
    expect(playerCss).toContain('[data-flow-composition="today-schedule"]')
  })

  it("keeps global date and time while omitting duplicates from today's room calendar", () => {
    const html = markup(
      [
        widget("headline", "text", { text: "Programme d’aujourd’hui" }),
        widget("clock", "clock"),
        widget("date", "date"),
        widget("calendar", "calendar", { displayMode: "room-schedule" }),
      ],
      {},
      "fr-FR",
      "flow",
    )

    expect(html).toContain("Programme d’aujourd’hui</h1>")
    expect(html).toContain(
      'class="layout-calendar layout-calendar--room-schedule',
    )
    expect(html).toContain('class="layout-screen-meta__datetime"')
    expect(html).toContain('data-flow-role="clock"')
    expect(html).toContain('data-flow-role="date"')
    expect(html).not.toContain('class="layout-calendar__clock"')
    expect(html.match(/<time\b/g)).toHaveLength(2)
  })

  it("stacks today's program in portrait without reserving a date and time row", () => {
    expect(sharedRendererCss).toContain(
      `"calendar calendar calendar calendar"
      "announcement announcement announcement announcement"
      "media media media media"`,
    )
    expect(previewRendererCss).toContain(
      `"calendar calendar calendar calendar calendar calendar calendar calendar calendar calendar calendar calendar"
    "announcement announcement announcement announcement announcement announcement announcement announcement announcement announcement announcement announcement"`,
    )
  })

  it("moves configured page title and date widgets into shared screen chrome", () => {
    const compositionWidget = (
      id: string,
      type: string,
      layoutSlot: string,
      config: Record<string, unknown> = {},
    ) =>
      widget(id, type, {
        ...config,
        layoutComposition: "news",
        layoutSlot,
      })
    const html = markup(
      [
        compositionWidget("headline", "text", "headline", {
          text: "L’actualité du lieu",
        }),
        compositionWidget("clock", "clock", "clock"),
        compositionWidget("date", "date", "date"),
        compositionWidget("media", "media", "media"),
        compositionWidget("lead", "text", "lead-story", {
          text: "Un café pour faire des liens",
        }),
      ],
      { footerStatus: "Données de démonstration" },
      "fr-FR",
      "flow",
    )

    expect(html).toContain(
      'class="layout-display layout-renderer-preview has-screen-chrome has-screen-meta"',
    )
    expect(html).toContain("L’actualité du lieu</h1>")
    expect(html).toContain('class="layout-screen-meta__date"')
    expect(html).toContain('class="layout-screen-meta__clock"')
    expect(html).toContain(
      'class="layout-screen-meta__title" data-widget-id="headline" data-flow-role="headline"',
    )
    expect(html).toContain(
      'class="layout-screen-meta__clock" data-widget-id="clock" data-flow-role="clock"',
    )
    expect(html).toContain(
      'class="layout-screen-meta__date" data-widget-id="date" data-flow-role="date"',
    )
    expect(html).not.toMatch(/<article[^>]+data-widget-id="headline"/)
    expect(html).not.toContain("Données de démonstration")
    expect(html).not.toContain("Exemple visuel")
  })

  it("keeps every reference composition visible at portrait and landscape viewport sizes", () => {
    const viewports = [
      [1920, 1080],
      [768, 1024],
      [430, 932],
      [375, 812],
    ] as const

    const compositionLayouts = [
      [widget("room-calendar", "calendar", { displayMode: "room-schedule" })],
      [widget("wayfinding", "wayfinding")],
      [
        widget("headline", "text", { text: "Votre programme d'aujourd'hui" }),
        widget("calendar", "calendar", { displayMode: "room-schedule" }),
        widget("notice", "text", { text: "Le café des projets" }),
        widget("media", "media"),
      ],
      [
        widget("headline", "text", { text: "Bienvenue" }),
        widget("media", "media"),
        widget("announcement", "text", { text: "Informations du jour" }),
      ],
      [
        widget("headline", "text", { text: "Prochain rendez-vous" }),
        widget("clock", "clock"),
        widget("date", "date"),
        widget("calendar", "calendar", {
          displayMode: "next-event",
          maxEvents: 10,
        }),
      ],
      [
        widget("headline", "text", { text: "Événement important" }),
        widget("calendar", "calendar", {
          displayMode: "important-event",
          maxEvents: 10,
        }),
      ],
    ]

    for (const [width, height] of viewports) {
      for (const widgets of compositionLayouts) {
        const html = renderAtViewport(width, height, () =>
          markup(widgets, {}, "fr-FR", "flow"),
        )
        for (const item of widgets) {
          expect(html).toContain(`data-widget-id="${item.id}"`)
        }
        expect(html).not.toContain('data-layout-mode="freeform"')
      }
    }
  })

  it("retains all six configured appointments in the compact schedule", () => {
    const meetings = Array.from({ length: 6 }, (_, index) => ({
      id: `meeting-${index + 1}`,
      name: `Rendez-vous ${index + 1}`,
      data: {
        roomId: "room-a",
        startsAt: `2026-10-17T${10 + index}:00:00.000Z`,
        endsAt: `2026-10-17T${10 + index}:30:00.000Z`,
        status: "scheduled",
      },
    }))
    const html = markup(
      [
        widget("headline", "text", { text: "Programme du jour" }),
        widget("clock", "clock"),
        widget("date", "date"),
        widget("calendar", "calendar", {
          displayMode: "room-schedule",
          maxEvents: 6,
        }),
      ],
      {
        rooms: [
          {
            id: "room-a",
            name: "Salle Atlas",
            data: { number: "101", location: "1er étage" },
          },
        ],
        meetings,
      },
      "fr-FR",
      "flow",
    )

    expect(
      html.match(/class="layout-calendar__room-meeting is-/g),
    ).toHaveLength(6)
    expect(html).toContain('aria-label="Calendrier des salles" tabindex="0"')
    expect(html).toContain("Rendez-vous 6")
  })

  it("assigns the mixed Player composition semantic flow roles", () => {
    const widgets = [
      widget("welcome", "text", { text: "Bienvenue" }),
      widget("clock", "clock"),
      widget("date", "date"),
      widget("calendar", "calendar", { displayMode: "room-schedule" }),
      widget("wayfinding", "wayfinding"),
      widget("media", "media"),
    ]
    const html = markup(widgets, {}, "fr-FR", "flow")

    expect(html).toContain('data-flow-composition="calendar-information-media"')
    for (const [id, role] of [
      ["welcome", "welcome"],
      ["clock", "clock"],
      ["date", "date"],
      ["calendar", "calendar"],
      ["wayfinding", "wayfinding"],
      ["media", "media"],
    ]) {
      expect(html).toContain(`data-widget-id="${id}"`)
      expect(html).toContain(`data-flow-role="${role}"`)
    }

    const otherFlow = markup(
      [widget("welcome", "text"), widget("clock", "clock")],
      {},
      "fr-FR",
      "flow",
    )
    expect(otherFlow).not.toContain("data-flow-composition")
  })

  it("keeps welcome information separate and optional weather compact in flow layouts", () => {
    const html = markup(
      [
        widget("heading", "text", { text: "Bienvenue" }),
        widget("information", "text", { text: "Informations du jour" }),
        widget("clock", "clock"),
        widget("date", "date"),
        widget("weather", "weather", {
          location: "Paris, France",
          latitude: 48.8566,
          longitude: 2.3522,
        }),
      ],
      {},
      "fr-FR",
      "flow",
    )

    expect(html).toContain('data-flow-composition="welcome"')
    expect(html).toContain('data-flow-has-weather="true"')
    expect(html).toContain('data-flow-has-information="true"')
    expect(html).toContain('data-widget-id="heading"')
    expect(html).toContain('data-flow-role="welcome"')
    expect(html).toContain('data-widget-id="information"')
    expect(html).toContain('data-flow-role="welcome-information"')
    expect(playerCss).toContain(
      '.layout-stage.is-flow[data-flow-composition="welcome"] [data-flow-role="weather"] .layout-weather strong {\n  font-size: clamp(18px, 2.2vw, 38px);',
    )
  })

  it("keeps the Player blank when no layout is assigned", () => {
    const html = renderToStaticMarkup(
      createElement(LayoutRenderer, {
        layout: null,
        context: {
          screen: { name: "Accueil principal" },
          deviceName: "DK Player iOS",
        },
        now,
        locale: "fr-FR",
        t: (key) => translate("fr-FR", key),
      }),
    )

    expect(html).toContain('class="layout-empty"')
    expect(html).not.toContain("no-layout-welcome")
    expect(html).not.toContain("Accueil principal")
    expect(html).not.toContain("10:00:00")
  })

  it("does not render Digital Kiosk or device chrome in layouts", () => {
    const html = markup(
      [widget("heading", "text", { text: "Accueil", layoutSlot: "headline" })],
      {
        locationName: "Accueil principal",
        locationDetail: "Rez-de-chaussée",
        screen: {
          name: "DK Player iOS",
          data: { deviceName: "DK Player iOS" },
        },
      },
      "fr-FR",
      "flow",
      true,
    )
    expect(html).not.toContain("Digital Kiosk")
    expect(html).not.toContain("DK Player iOS")
    expect(html).not.toContain("Accueil principal")
  })

  it("keeps the dedicated calendar location and removes brand and demo footer text", () => {
    const html = markup(
      [
        widget("room-calendar", "calendar", {
          displayMode: "room-schedule",
          layoutComposition: "room-calendar",
          layoutSlot: "calendar",
        }),
      ],
      {
        locationName: "Maison des projets",
        locationDetail: "Rez-de-chaussée",
        footerStatus: "Données de démonstration",
        screen: {
          name: "DK Player iOS",
          data: { deviceName: "DK Player iOS" },
        },
      },
      "fr-FR",
      "flow",
    )
    expect(html).toContain("Maison des projets")
    expect(html).toContain("Rez-de-chaussée")
    expect(html).not.toContain("Digital Kiosk")
    expect(html).not.toContain("DK Player iOS")
    expect(html).not.toContain("Données de démonstration")
  })

  it("marks whitespace and invisible-only text blocks empty", () => {
    const html = markup(
      [
        widget("empty", "text", { text: " \u00a0\u200b\u200c " }),
        widget("content", "text", { text: "Visible" }),
      ],
      {},
      "fr-FR",
      "flow",
    )
    expect(html).toContain('data-flow-empty="true"')
    expect(html).toContain('data-flow-empty="false"')
    expect(html).not.toContain("\u200b")
  })

  it("omits invisible card fields", () => {
    const cardHtml = markup([
      widget("card", "text", {
        card: {
          eyebrow: "\u2060",
          title: "Visible title",
          description: " \u00a0 ",
        },
      }),
    ])

    expect(cardHtml).toContain("Visible title")
    expect(cardHtml).not.toContain("\u2060")
    expect(cardHtml).not.toContain('class="layout-text-card__eyebrow"')
    expect(cardHtml).not.toContain('class="layout-text-card__description"')
  })

  it("keeps the localized no-content message in layout previews without a layout", () => {
    const html = renderToStaticMarkup(
      createElement(LayoutRenderer, {
        layout: null,
        context: {},
        previewMode: true,
        now,
        locale: "fr-FR",
        t: (key) => translate("fr-FR", key),
      }),
    )

    expect(html).toContain(translate("fr-FR", "player.noPublishedContent"))
    expect(html).not.toContain("no-layout-welcome")
  })

  it("keeps the no-content state readable with per-screen display settings", () => {
    const html = renderToStaticMarkup(
      createElement(LayoutRenderer, {
        layout: null,
        context: {},
        now,
        displaySettings: {
          theme: "institutional",
          lowVision: true,
          logoBanner: false,
        },
        locale: "fr-FR",
        t: (key) => translate("fr-FR", key),
      }),
    )

    expect(html).toContain('class="layout-empty is-low-vision"')
    expect(html).toContain('data-display-theme="institutional"')
    expect(html).not.toContain('data-display-theme="high-contrast"')
  })

  it("does not create text or media widgets when they are absent", () => {
    const html = markup([widget("calendar-id", "calendar")])

    expect(html).toContain("calendar-id")
    expect(html).not.toContain("Texte Markdown")
    expect(html).not.toContain("layout-media")
    expect(html).not.toContain("Calendrier des salles")
  })

  it("creates a Player presentation from published text and a selected playlist", () => {
    const layout = contentReplacementLayout({
      message: "Entrée principale fermée",
      sourceType: "playlist",
      sourceId: "playlist-a",
      publishedAt: "2026-10-17T10:00:00.000Z",
    })
    const widgets = getLayoutWidgets(layout)
    expect(widgets.find(({ type }) => type === "text")?.config.text).toBe(
      "Entrée principale fermée",
    )
    expect(widgets.find(({ type }) => type === "media")?.config).toEqual({
      playlistId: "playlist-a",
    })
    expect(
      contentReplacementLayout({
        message: "Bad content",
        sourceType: "media",
        sourceId: "asset-a",
        publishedAt: "invalid date",
      }),
    ).toBeNull()
  })

  it("formats a date widget using its configured locale and timezone", () => {
    const html = markup([
      widget("date-id", "date", {
        locale: "fr-FR",
        timeZone: "UTC",
        dateStyle: "long",
      }),
    ])

    expect(html).toContain("17 octobre 2026")
    expect(html).toContain('class="layout-date"')
  })

  it("renders a direct media replacement as an asset-backed widget", () => {
    const layout = contentReplacementLayout({
      message: "Message avec média",
      sourceType: "media",
      sourceId: "e73bf217-7015-447d-a687-e49be0329662",
      publishedAt: "2026-10-17T10:00:00.000Z",
    })
    const html = markup(getLayoutWidgets(layout))
    expect(html).toContain("Chargement du média…")
    expect(html).not.toContain("Aucun média configuré")
  })

  it("gives long published messages enough space on narrow displays", () => {
    const layout = contentReplacementLayout({
      message: "A".repeat(110),
      sourceType: "media",
      sourceId: "asset-a",
      publishedAt: "2026-10-17T10:00:00.000Z",
    })
    const widgets = getLayoutWidgets(layout)
    expect(widgets.find(({ type }) => type === "text")).toMatchObject({
      height: 32,
      config: { fontSize: 24 },
    })
    expect(widgets.find(({ type }) => type === "media")).toMatchObject({
      y: 36,
      height: 60,
    })
  })

  it("normalizes and bounds persisted playback settings", () => {
    expect(
      normalizeBroadcastSettings({
        defaultItemDurationSeconds: 0,
        heartbeatIntervalSeconds: 900,
        transitionEffect: "unknown",
        transitionDurationMs: -1,
      }),
    ).toEqual({
      defaultItemDurationSeconds: 1,
      heartbeatIntervalSeconds: 600,
      transitionEffect: "fade",
      transitionDurationMs: 0,
    })
  })

  it("supports configured media transition effects in playback settings", () => {
    for (const transitionEffect of ["fade", "slide", "wipe", "zoom"] as const) {
      expect(
        normalizeBroadcastSettings({ transitionEffect }).transitionEffect,
      ).toBe(transitionEffect)
      expect(playerCss).toContain(
        `.layout-media-transition--${transitionEffect} {`,
      )
    }
  })

  it("keeps logo widgets in the preview and reserves the Player banner for display settings", () => {
    const bannerWidget = widget("banner", "logo-banner", {
      logoUrl: "https://example.com/preview.png",
    })
    const enabledInstanceBanner = {
      logoBanner: {
        enabled: true,
        logos: [{ assetId: "logo-id", position: 0 }],
      },
    }

    expect(markup([bannerWidget], enabledInstanceBanner)).not.toContain(
      "layout-banner",
    )
    expect(
      markup([bannerWidget], enabledInstanceBanner, "fr-FR", "freeform", true),
    ).toContain('class="layout-banner"')
    expect(
      markup(
        [widget("banner", "logo-banner", { enabled: false })],
        enabledInstanceBanner,
        "fr-FR",
        "freeform",
        true,
      ),
    ).not.toContain("layout-banner")
  })

  it("shows the configured logo strip on Player room-calendar displays", () => {
    const layout = {
      name: "Calendrier des salles",
      data: {
        format: "landscape",
        layoutMode: "flow",
        resolution: { width: 1920, height: 1080 },
        widgets: [
          widget("calendar", "calendar", {
            layoutComposition: "room-calendar",
            layoutSlot: "calendar",
            displayMode: "room-schedule",
          }),
        ],
      },
    }
    const context = {
      logoBanner: {
        enabled: true,
        logos: [
          {
            assetId: "preview-logo",
            position: 0,
            previewName: "Atelier Pro",
            previewMark: "A",
          },
        ],
      },
    }
    const render = (
      logoContext: unknown,
      previewMode = false,
      logoBanner = true,
    ) =>
      renderToStaticMarkup(
        createElement(LayoutRenderer, {
          layout,
          context: logoContext,
          now,
          locale: "fr-FR",
          t: (key) => translate("fr-FR", key),
          previewMode,
          displaySettings: { lowVision: false, theme: "dark", logoBanner },
        }),
      )

    const playerHtml = render(context)
    expect(playerHtml).toContain("has-logo-banner")
    expect(playerHtml).toContain("player-logo-banner__item")
    expect(playerHtml).toContain("Atelier Pro")
    expect(render({ logoBanner: { enabled: true, logos: [] } })).not.toContain(
      "player-logo-banner",
    )
    expect(render(context, false, false)).not.toContain("player-logo-banner")

    const previewHtml = render(context, true, false)
    expect(previewHtml).toContain("has-logo-banner")
    expect(previewHtml).toContain("Atelier Pro")
    expect(playerCss).toContain(
      ".player--layout.is-calendar-only .layout-display.has-logo-banner",
    )
    expect(sharedRendererCss).toContain(
      ".layout-display.has-screen-chrome.has-logo-banner",
    )
  })

  it("measures logo overflow against the clipped banner viewport, not its expanding track", () => {
    expect(playerRendererSource).toMatch(
      /<aside\s+ref={setViewport}\s+className=\{`player-logo-banner/,
    )
    expect(playerRendererSource).toContain(
      "const [viewport, setViewport] = useState<HTMLElement | null>(null)",
    )
    expect(playerRendererSource).toContain(
      "const [sequence, setSequence] = useState<HTMLDivElement | null>(null)",
    )
    expect(playerRendererSource).toContain("return observeLogoBannerTicker(")
    expect(playerRendererSource).toContain("useClientLayoutEffect(() => {")
    expect(playerCss).toContain(
      "to { transform: translateX(calc(var(--logo-scroll-distance, 1656px) * -1)); }",
    )
  })

  it("measures mounted ticker elements and scrolls when their runtime width overflows", () => {
    let measurements = { sequenceWidth: 0, viewportWidth: 0 }
    let onResize: (() => void) | undefined
    let observerCallback: (() => void) | undefined
    let disconnected = false
    const observed: Element[] = []
    const viewport = { clientWidth: 430 } as HTMLElement
    const sequence = {
      scrollWidth: 593,
      getBoundingClientRect: () => ({ width: 590 }),
    } as HTMLDivElement
    const resizeTarget = {
      addEventListener: (
        _type: string,
        listener: EventListenerOrEventListenerObject,
      ) => {
        onResize = (listener as () => void)
      },
      removeEventListener: (
        _type: string,
        listener: EventListenerOrEventListenerObject,
      ) => {
        if (listener === onResize) onResize = undefined
      },
    } as Pick<Window, "addEventListener" | "removeEventListener">

    const cleanup = observeLogoBannerTicker(
      viewport,
      sequence,
      (nextMeasurements) => {
        measurements = nextMeasurements
      },
      {
        createResizeObserver: (callback) => {
          observerCallback = callback
          return {
            observe: (element) => observed.push(element),
            disconnect: () => {
              disconnected = true
            },
          }
        },
        resizeTarget,
      },
    )

    expect(measurements).toEqual({ sequenceWidth: 593, viewportWidth: 430 })
    expect(
      getLogoBannerTickerState(
        measurements.sequenceWidth,
        measurements.viewportWidth,
      ),
    ).toEqual({ scrolling: true, sequenceCopies: 2 })
    expect(observed).toEqual([viewport, sequence])

    Object.defineProperty(viewport, "clientWidth", {
      configurable: true,
      value: 1920,
    })
    observerCallback?.()
    onResize?.()
    expect(measurements).toEqual({ sequenceWidth: 593, viewportWidth: 1920 })
    expect(
      getLogoBannerTickerState(
        measurements.sequenceWidth,
        measurements.viewportWidth,
      ),
    ).toEqual({ scrolling: true, sequenceCopies: 5 })

    cleanup()
    expect(disconnected).toBe(true)
    expect(onResize).toBeUndefined()
  })

  it("animates the logo ticker continuously and provides enough copies to loop seamlessly", () => {
    expect(getLogoBannerTickerState(600, 1200)).toEqual({
      scrolling: true,
      sequenceCopies: 3,
    })
    expect(getLogoBannerTickerState(600, 1201)).toEqual({
      scrolling: true,
      sequenceCopies: 4,
    })
    expect(getLogoBannerTickerState(3361, 1920)).toEqual({
      scrolling: true,
      sequenceCopies: 2,
    })
    expect(getLogoBannerTickerState(1920, 1920)).toEqual({
      scrolling: true,
      sequenceCopies: 2,
    })
    expect(getLogoBannerTickerState(1800, 1920).scrolling).toBe(true)
    expect(getLogoBannerTickerState(1921, 1920).sequenceCopies).toBe(2)
    expect(getLogoBannerTickerState(0, 1920)).toEqual({
      scrolling: false,
      sequenceCopies: 1,
    })
    expect(playerRendererSource).toMatch(
      /player-logo-banner__track\$\{\s*scrolling \? " is-scrolling" : ""\s*\}/,
    )
    expect(playerCss).toContain(
      ".player-logo-banner__track.is-scrolling {\n  animation: logo-banner-scroll 32s linear infinite;",
    )
    expect(playerCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.player-logo-banner__track\.is-scrolling\s*\{\s*animation:\s*none;/,
    )
    expect(playerRendererSource).toContain(
      "className={`player-logo-banner-stack player-logo-banner-stack--${theme}`}",
    )
    expect(playerCss).toContain(
      "to { transform: translateX(calc(var(--logo-scroll-distance, 1656px) * -1)); }",
    )
  })

  it("renders only configured text and media widgets", () => {
    const html = markup([
      widget("text-id", "text", { text: "Message de bienvenue" }, {
        x: 10,
        y: 15,
        width: 35,
        height: 25,
      }),
      widget(
        "media-id",
        "media",
        {
          url: "https://images.unsplash.com/photo-example",
        },
        {
          x: 50,
          y: 10,
          width: 45,
          height: 70,
        },
      ),
    ])

    expect(html).toContain("Message de bienvenue")
    expect(html).toContain('data-widget-id="text-id"')
    expect(html).toContain('data-widget-id="media-id"')
    expect(html).toContain('src="https://images.unsplash.com/photo-example"')
    expect(html).toContain("left:10%;top:15%;width:35%;height:25%;z-index:0")
  })

  it("uses the layout's landscape widget set when the paired screen rotates", () => {
    const layout = {
      data: {
        widgets: [widget("portrait-clock", "clock")],
        landscapeWidgets: [widget("landscape-text", "text")],
      },
    }

    expect(getLayoutWidgets(layout, true).map(({ id }) => id)).toEqual([
      "landscape-text",
    ])
    expect(getLayoutWidgets(layout, false).map(({ id }) => id)).toEqual([
      "portrait-clock",
    ])
  })

  it("does not render widgets marked hidden in the published layout", () => {
    const layout = {
      data: {
        widgets: [
          widget("visible-text", "text"),
          { ...widget("hidden-text", "text"), hidden: true },
        ],
      },
    }

    expect(getLayoutWidgets(layout).map(({ id }) => id)).toEqual([
      "visible-text",
    ])
  })

  it("orders flow widgets by flow order and renders them in a grid", () => {
    const flowWidgets = [
      {
        ...widget("later", "text"),
        zIndex: 0,
        flowOrder: 1,
        columnSpan: 6,
      },
      {
        ...widget("earlier", "text"),
        zIndex: 1,
        flowOrder: 0,
        columnSpan: 3,
      },
    ]
    const layout = {
      data: { layoutMode: "flow", widgets: flowWidgets },
    }

    expect(getLayoutWidgets(layout).map(({ id }) => id)).toEqual([
      "earlier",
      "later",
    ])
    const html = markup(flowWidgets, {}, "fr-FR", "flow")
    expect(html).toContain('data-layout-mode="flow"')
    expect(html).toContain('data-column-span="6"')
    expect(html.indexOf('data-widget-id="earlier"')).toBeLessThan(
      html.indexOf('data-widget-id="later"'),
    )
  })

  it("renders the playlist selected by a configured media widget", () => {
    const html = markup(
      [widget("media-id", "media", { playlistId: "playlist-a" })],
      {
        playlists: [
          {
            id: "playlist-a",
            data: {
              items: [
                {
                  id: "item-a",
                  url: "https://videos.pexels.com/video-example.mp4",
                  order: 0,
                },
              ],
            },
          },
          {
            id: "playlist-b",
            data: {
              items: [
                {
                  id: "item-b",
                  url: "https://images.unsplash.com/not-selected",
                  order: 0,
                },
              ],
            },
          },
        ],
      },
    )

    expect(html).toContain('src="https://videos.pexels.com/video-example.mp4"')
    expect(html).not.toContain("not-selected")
  })

  it("renders a locked media-only layout responsively across the full Player viewport", () => {
    const layout = {
      name: "Full-screen media",
      data: {
        layoutMode: "flow",
        screenComposition: "media-only",
        resolution: { width: 1920, height: 1080 },
        widgets: [
          {
            ...widget("fullscreen-media", "media", {
              playlistId: "playlist-fullscreen",
            }),
            locked: true,
            flowOrder: 0,
            columnSpan: 12,
          },
        ],
      },
    }
    const context = {
      playlists: [
        {
          id: "playlist-fullscreen",
          data: {
            items: [
              {
                id: "fullscreen-item",
                url: "https://videos.pexels.com/video-fullscreen.mp4",
                order: 0,
              },
            ],
          },
        },
      ],
    }
    const render = (width: number, height: number) =>
      renderAtViewport(width, height, () =>
        renderToStaticMarkup(
          createElement(LayoutRenderer, {
            layout,
            context,
            now,
            locale: "en-US",
            t: (key) => translate("en-US", key),
          }),
        ),
      )
    const landscape = render(1920, 1080)
    const portrait = render(1080, 1920)

    expect(isMediaOnlyLayout(layout)).toBe(true)
    for (const html of [landscape, portrait]) {
      expect(html).toContain('class="layout-stage is-flow is-media-only"')
      expect(html).toContain('data-layout-composition="media-only"')
      expect(html).toContain('data-widget-id="fullscreen-media"')
      expect(html).toContain(
        'src="https://videos.pexels.com/video-fullscreen.mp4"',
      )
      expect(html.match(/data-widget-id=/g)).toHaveLength(1)
    }
    expect(landscape).toContain("aspect-ratio:1920 / 1080")
    expect(portrait).toContain("aspect-ratio:1080 / 1920")
    expect(playerCss).toContain(".player--layout.is-media-only {")
    expect(playerCss).toContain("grid-template-rows: minmax(0, 1fr);")
    expect(playerCss).toContain(
      ".player--layout.is-media-only .layout-stage.is-media-only {",
    )
    expect(playerCss).toContain("height: 100dvh;")
    expect(playerCss).toContain("gap: 0;\n  padding: 0;")
  })

  it("renders calendar widget data from the paired player context", () => {
    const html = markup(
      [
        widget("calendar-id", "calendar", {
          maxEvents: 1,
        }),
      ],
      {
        rooms: [
          {
            id: "room-a",
            name: "Salle Atlas",
            data: { location: "Étage 2" },
          },
        ],
        meetings: [
          {
            id: "meeting-a",
            name: "Réunion produit",
            data: {
              roomId: "room-a",
              startsAt: "2026-10-17T10:30:00.000Z",
              endsAt: "2026-10-17T11:00:00.000Z",
              status: "scheduled",
            },
          },
          {
            id: "meeting-b",
            name: "Autre réunion",
            data: {
              roomId: "room-a",
              startsAt: "2026-10-17T11:30:00.000Z",
              endsAt: "2026-10-17T12:00:00.000Z",
              status: "scheduled",
            },
          },
        ],
      },
    )

    expect(html).toContain("Réunion produit")
    expect(html).toContain("Salle Atlas")
    expect(html).not.toContain("Autre réunion")
  })

  it("renders dedicated next-event and cancelled-event compositions from published meeting data", () => {
    const context = {
      rooms: [
        {
          id: "room-a",
          name: "Salle Atlas",
          data: { number: "101", location: "1er étage" },
        },
        {
          id: "room-b",
          name: "Forum",
          data: { number: "005", location: "RDC" },
        },
      ],
      meetings: [
        {
          id: "cancelled",
          name: "Initiation au design",
          data: {
            roomId: "room-a",
            startsAt: "2026-10-17T09:00:00Z",
            endsAt: "2026-10-17T11:00:00Z",
            status: "cancelled",
          },
        },
        {
          id: "next",
          name: "Présentation de projets",
          data: {
            roomId: "room-b",
            description: "Des idées à découvrir avec les équipes.",
            startsAt: "2026-10-17T10:30:00Z",
            endsAt: "2026-10-17T11:30:00Z",
            status: "scheduled",
          },
        },
      ],
    }
    const nextHtml = markup(
      [
        widget("headline", "text", { text: "Prochain rendez-vous" }),
        widget("clock", "clock"),
        widget("date", "date"),
        widget("calendar", "calendar", {
          displayMode: "next-event",
          maxEvents: 10,
        }),
      ],
      context,
      "fr-FR",
      "flow",
    )
    const cancelledHtml = markup(
      [
        widget("headline", "text", { text: "Événement important" }),
        widget("calendar", "calendar", {
          displayMode: "important-event",
          maxEvents: 10,
        }),
      ],
      context,
      "fr-FR",
      "flow",
    )

    expect(nextHtml).toContain('data-flow-composition="next-event"')
    expect(nextHtml).toContain("Présentation de projets")
    expect(nextHtml).toContain("Forum")
    expect(nextHtml).toContain("Des idées à découvrir avec les équipes.")
    expect(cancelledHtml).toContain(
      'data-flow-composition="important-cancelled-event"',
    )
    expect(cancelledHtml).toContain("Initiation au design")
    expect(cancelledHtml).toContain("is-cancelled")
  })

  it("selects live dynamic events and canceled events in deterministic start-time order", () => {
    const meetings = [
      {
        id: "later",
        title: "Réunion tardive",
        description: "",
        room: "",
        roomNumber: "",
        place: "",
        startsAt: new Date("2026-10-17T12:00:00Z"),
        endsAt: new Date("2026-10-17T13:00:00Z"),
        cancelled: false,
      },
      {
        id: "ended",
        title: "Réunion terminée",
        description: "",
        room: "",
        roomNumber: "",
        place: "",
        startsAt: new Date("2026-10-17T08:00:00Z"),
        endsAt: new Date("2026-10-17T09:00:00Z"),
        cancelled: false,
      },
      {
        id: "cancelled-ended",
        title: "Réunion annulée",
        description: "",
        room: "",
        roomNumber: "",
        place: "",
        startsAt: new Date("2026-10-17T09:00:00Z"),
        endsAt: new Date("2026-10-17T09:30:00Z"),
        cancelled: true,
      },
      {
        id: "cancelled",
        title: "Réunion annulée à venir",
        description: "",
        room: "",
        roomNumber: "",
        place: "",
        startsAt: new Date("2026-10-17T10:15:00Z"),
        endsAt: new Date("2026-10-17T10:45:00Z"),
        cancelled: true,
      },
      {
        id: "current",
        title: "Réunion en cours",
        description: "",
        room: "",
        roomNumber: "",
        place: "",
        startsAt: new Date("2026-10-17T09:30:00Z"),
        endsAt: new Date("2026-10-17T10:30:00Z"),
        cancelled: false,
      },
    ]

    expect(
      selectDynamicEventMeetings(
        meetings,
        new Date("2026-10-17T10:00:00Z"),
      ).map(({ id }) => id),
    ).toEqual(["current", "cancelled", "later"])
    expect(getNextDynamicEventIndex(0, 3)).toBe(1)
    expect(getNextDynamicEventIndex(2, 3)).toBe(0)
    expect(getNextDynamicEventIndex(4, 0)).toBe(0)
  })

  it("pins in-progress events above the sliding upcoming event", () => {
    const meetings = [
      {
        id: "current-first",
        title: "Réunion déjà commencée",
        description: "",
        room: "Salle Atlas",
        roomNumber: "",
        place: "",
        startsAt: new Date("2026-10-17T09:00:00Z"),
        endsAt: new Date("2026-10-17T10:30:00Z"),
        cancelled: false,
      },
      {
        id: "current-second",
        title: "Atelier en cours",
        description: "",
        room: "Salle Atlas",
        roomNumber: "",
        place: "",
        startsAt: new Date("2026-10-17T09:45:00Z"),
        endsAt: new Date("2026-10-17T11:00:00Z"),
        cancelled: false,
      },
      {
        id: "upcoming-first",
        title: "Présentation à venir",
        description: "",
        room: "Salle Atlas",
        roomNumber: "",
        place: "",
        startsAt: new Date("2026-10-17T11:30:00Z"),
        endsAt: new Date("2026-10-17T12:00:00Z"),
        cancelled: false,
      },
      {
        id: "upcoming-second",
        title: "Rencontre suivante",
        description: "",
        room: "Salle Atlas",
        roomNumber: "",
        place: "",
        startsAt: new Date("2026-10-17T12:30:00Z"),
        endsAt: new Date("2026-10-17T13:00:00Z"),
        cancelled: false,
      },
    ]
    const currentMeetings = selectInProgressDynamicEventMeetings(meetings, now)
    const currentIds = new Set(currentMeetings.map(({ id }) => id))
    const slidingMeetings = selectDynamicEventMeetings(meetings, now).filter(
      ({ id }) => !currentIds.has(id),
    )
    const calendar = widget("dynamic", "calendar", {
      displayMode: "dynamic-events",
      layoutComposition: "dynamic-events",
      layoutSlot: "dynamic-events",
      timeZone: "UTC",
    })
    const html = markup(
      [calendar],
      {
        rooms: [{ id: "room-a", name: "Salle Atlas", data: {} }],
        meetings: meetings.map((meeting) => ({
          id: meeting.id,
          name: meeting.title,
          data: {
            roomId: "room-a",
            startsAt: meeting.startsAt.toISOString(),
            endsAt: meeting.endsAt.toISOString(),
            status: "scheduled",
          },
        })),
      },
      "fr-FR",
      "flow",
    )
    const featureStart = html.indexOf(
      'class="layout-calendar__dynamic-feature"',
    )
    const featureEnd = html.indexOf("</article>", featureStart)
    const currentOnlyHtml = markup(
      [calendar],
      {
        meetings: [
          {
            id: "current-only",
            name: "Rendez-vous toujours en cours",
            data: {
              startsAt: "2026-10-17T09:30:00Z",
              endsAt: "2026-10-17T10:30:00Z",
              status: "scheduled",
            },
          },
        ],
      },
      "fr-FR",
      "flow",
    )

    expect(currentMeetings.map(({ id }) => id)).toEqual([
      "current-first",
      "current-second",
    ])
    expect(slidingMeetings.map(({ id }) => id)).toEqual([
      "upcoming-first",
      "upcoming-second",
    ])
    expect(getNextDynamicEventIndex(0, slidingMeetings.length)).toBe(1)
    expect(html.indexOf("layout-calendar__dynamic-current")).toBeLessThan(
      html.indexOf("layout-calendar__dynamic-content"),
    )
    expect(html).toContain("Événements en cours")
    expect(html).toContain("Réunion déjà commencée")
    expect(html).toContain("Atelier en cours")
    expect(html).toContain('data-event-status="started"')
    expect(html.slice(featureStart, featureEnd)).toContain(
      "Présentation à venir",
    )
    expect(html.slice(featureStart, featureEnd)).not.toContain(
      "Réunion déjà commencée",
    )
    expect(html).not.toContain("Aucun rendez-vous à afficher")
    expect(currentOnlyHtml).toContain("Rendez-vous toujours en cours")
    expect(currentOnlyHtml).toContain("<h1>Événements en cours</h1>")
    expect(currentOnlyHtml).not.toContain("Aucun rendez-vous à afficher")
  })

  it("renders canceled and focus event cards from actual event and venue data", () => {
    const context = {
      locationName: "Campus des Rives",
      locationDetail: "Bâtiment A · 2e étage",
      rooms: [
        {
          id: "room-a",
          name: "Salle Atlas",
          data: { number: "204", floor: "2e étage", location: "Bâtiment A" },
        },
      ],
      meetings: [
        {
          id: "cancelled",
          name: "Initiation au design",
          data: {
            roomId: "room-a",
            startsAt: "2026-10-17T10:15:00Z",
            endsAt: "2026-10-17T10:45:00Z",
            status: "cancelled",
          },
        },
        {
          id: "upcoming",
          name: "Présentation de projets",
          data: {
            roomId: "room-a",
            description: "Présentation des projets de fin d’année.",
            startsAt: "2026-10-17T11:30:00Z",
            endsAt: "2026-10-17T12:00:00Z",
            status: "scheduled",
          },
        },
      ],
    }
    const calendar = widget("dynamic-events", "calendar", {
      displayMode: "dynamic-events",
      layoutComposition: "dynamic-events",
      layoutSlot: "dynamic-events",
      timeZone: "UTC",
      weather: { locationMode: "city" },
    })
    const cancelledHtml = markup([calendar], context, "fr-FR", "flow")
    const focusHtml = markup(
      [calendar],
      {
        ...context,
        meetings: [
          context.meetings[1],
          {
            id: "next",
            name: "Rencontre partenaires",
            data: {
              roomId: "room-a",
              startsAt: "2026-10-17T12:30:00Z",
              endsAt: "2026-10-17T13:00:00Z",
              status: "scheduled",
            },
          },
        ],
      },
      "en-US",
      "flow",
    )

    expect(cancelledHtml).toContain('data-flow-composition="dynamic-events"')
    expect(cancelledHtml).toContain('data-flow-role="dynamic-events"')
    expect(cancelledHtml).toContain('data-event-status="cancelled"')
    expect(cancelledHtml).toContain(
      'class="layout-calendar__dynamic-feature is-cancelled"',
    )
    expect(cancelledHtml).toContain("Séance annulée")
    expect(cancelledHtml).toContain("Information importante")
    expect(cancelledHtml).toContain("Initiation au design")
    expect(cancelledHtml).toContain("Salle Atlas · 204")
    expect(cancelledHtml).toContain("Campus des Rives")
    expect(cancelledHtml).not.toContain("Digital Kiosk")
    expect(cancelledHtml).toContain("Le programme continue")
    expect(cancelledHtml).toContain("Présentation de projets")
    expect(cancelledHtml).not.toContain("Données de démonstration")
    expect(cancelledHtml).toContain("Prévisions indisponibles")

    expect(focusHtml).toContain('data-event-status="upcoming"')
    expect(focusHtml).toContain("The event not to miss")
    expect(focusHtml).toContain("In 1H30 · today")
    expect(focusHtml).toContain('class="layout-calendar__dynamic-meta"')
    expect(focusHtml).toContain('class="layout-weather"')
    const metaStart = focusHtml.indexOf('class="layout-calendar__dynamic-meta"')
    const dateTimePosition = focusHtml.indexOf(
      'class="layout-calendar__dynamic-datetime"',
      metaStart,
    )
    const weatherPosition = focusHtml.indexOf(
      'class="layout-weather"',
      metaStart,
    )
    expect(dateTimePosition).toBeGreaterThan(metaStart)
    expect(weatherPosition).toBeGreaterThan(dateTimePosition)
    expect(focusHtml).not.toContain('class="layout-calendar__dynamic-symbol"')
    expect(focusHtml).toContain("Présentation de projets")
    expect(focusHtml).toContain("Présentation des projets de fin d’année.")
    expect(focusHtml).toContain("Salle Atlas · 204")
    expect(focusHtml).toContain("Your event details")
    expect(focusHtml).toContain("Continue the conversation")
    expect(focusHtml).toContain("Rencontre partenaires")
    expect(focusHtml).not.toContain("Digital Kiosk")
    expect(focusHtml).not.toContain("Données de démonstration")
  })

  it("renders dynamic event loading, unavailable, and empty states in the selected locale", () => {
    const calendar = widget("dynamic-events", "calendar", {
      displayMode: "dynamic-events",
      layoutComposition: "dynamic-events",
      layoutSlot: "dynamic-events",
    })
    const loading = markup(
      [calendar],
      { meetingsLoading: true },
      "fr-FR",
      "flow",
    )
    const unavailable = markup(
      [calendar],
      { meetingsUnavailable: true },
      "en-US",
      "flow",
    )
    const empty = markup([calendar], {}, "fr-FR", "flow")

    expect(loading).toContain("Chargement des rendez-vous enregistrés")
    expect(loading).toContain('role="status"')
    expect(unavailable).toContain("Events are unavailable for this preview")
    expect(unavailable).toContain('role="status"')
    expect(empty).toContain("Aucun rendez-vous à afficher")
    expect(empty).toContain('role="status"')
  })

  it("uses the portrait and landscape dynamic-event layouts from viewport orientation", () => {
    const calendar = widget("dynamic-events", "calendar", {
      displayMode: "dynamic-events",
      layoutComposition: "dynamic-events",
      layoutSlot: "dynamic-events",
      timeZone: "UTC",
    })
    const context = {
      meetings: [
        {
          id: "current-event",
          name: "Rendez-vous en cours",
          data: {
            startsAt: "2026-10-17T09:30:00Z",
            endsAt: "2026-10-17T10:30:00Z",
            status: "scheduled",
          },
        },
        {
          id: "event",
          name: "Réunion des équipes",
          data: {
            startsAt: "2026-10-17T11:00:00Z",
            endsAt: "2026-10-17T12:00:00Z",
            status: "scheduled",
          },
        },
      ],
    }
    const portrait = renderAtViewport(430, 932, () =>
      markup([calendar], context, "fr-FR", "flow"),
    )
    const landscape = renderAtViewport(1920, 1080, () =>
      markup([calendar], context, "fr-FR", "flow"),
    )

    expect(portrait).toContain('data-format="portrait"')
    expect(portrait).toContain("Rendez-vous en cours")
    expect(landscape).toContain('data-format="landscape"')
    expect(sharedRendererCss).toContain(
      '[data-format="portrait"] .layout-calendar__dynamic-current',
    )
    expect(sharedRendererCss).toMatch(
      /\[data-format="portrait"\]\s+\.layout-calendar__dynamic-content\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar__dynamic-content\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1\.57fr\)\s+minmax\(0,\s*1fr\);/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar__dynamic-meta\s*\{[^}]*justify-self:\s*end;[^}]*grid-template-columns:\s*minmax\(0,\s*1\.1fr\)\s+minmax\(0,\s*0\.9fr\);/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar__dynamic-datetime\s*\{[^}]*justify-items:\s*end;[^}]*text-align:\s*right;/s,
    )
    expect(sharedRendererCss).toMatch(
      /\[data-format="portrait"\]\s+\.layout-calendar__dynamic-datetime\s*\{[^}]*justify-items:\s*end;[^}]*text-align:\s*right;/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar__dynamic-meta \.layout-weather__status\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*normal;[^}]*word-break:\s*normal;[^}]*white-space:\s*normal;/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-stage\.is-low-vision \.layout-calendar__dynamic-meta \.layout-weather__status\s*\{[^}]*font-size:\s*clamp\(12px,\s*1\.1cqi,\s*16px\);/s,
    )
    expect(sharedRendererCss).toContain(
      ".layout-stage.is-low-vision .layout-calendar__dynamic-current",
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar__dynamic-title-row\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*27%\);/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar__dynamic-header\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/s,
    )
    expect(sharedRendererCss).toContain("@container (max-width: 680px)")
    expect(sharedRendererCss).toMatch(
      /\[data-format="portrait"\]\s+\.layout-calendar__dynamic-meta\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1\.1fr\)\s+minmax\(0,\s*0\.9fr\);/s,
    )
    expect(previewRendererCss).toMatch(
      /\.layout-calendar__dynamic-feature-main \*\s*\{\s*color:\s*#0b3531;/s,
    )
  })

  it("cycles upcoming dynamic events every 15 seconds and slides them accessibly", () => {
    expect(playerRendererSource).toContain("getNextDynamicEventIndex")
    expect(playerRendererSource).toContain("slidingDynamicEventMeetings")
    expect(playerRendererSource).toContain("}, 15_000)")
    expect(sharedRendererCss).toContain(
      '[data-format="portrait"] .layout-calendar--dynamic-events',
    )
    expect(sharedRendererCss).toContain(
      "animation: dynamic-event-slide-in 700ms ease-in-out both;",
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar__dynamic-feature\s*\{[^}]*animation:\s*dynamic-event-slide-in 700ms ease-in-out both;/,
    )
    expect(sharedRendererCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.layout-calendar__dynamic-practical\s*\{\s*animation:\s*none;[\s\S]*?\.layout-calendar__dynamic-feature\s*\{\s*animation:\s*none;/,
    )
  })

  it("renders the full room-calendar header, event fields, and accurate statuses", () => {
    const html = markup(
      [
        widget("room-calendar", "calendar", {
          maxEvents: 10,
          displayMode: "room-schedule",
        }),
      ],
      {
        rooms: [
          {
            id: "room-a",
            name: "Salle Atlas",
            data: { number: "101", floor: "1er étage", location: "Aile A" },
          },
        ],
        meetings: [
          {
            id: "started",
            name: "Réunion des équipes",
            data: {
              roomId: "room-a",
              startsAt: "2026-10-17T09:30:00.000Z",
              endsAt: "2026-10-17T10:30:00.000Z",
              status: "scheduled",
            },
          },
          {
            id: "upcoming",
            name: "Atelier collaboratif",
            data: {
              roomId: "room-a",
              startsAt: "2026-10-17T10:15:00.000Z",
              endsAt: "2026-10-17T11:00:00.000Z",
              status: "scheduled",
            },
          },
          {
            id: "later",
            name: "Rencontre partenaires",
            data: {
              roomId: "room-a",
              startsAt: "2026-10-17T11:00:00.000Z",
              endsAt: "2026-10-17T12:00:00.000Z",
              status: "scheduled",
            },
          },
          {
            id: "cancelled",
            name: "Initiation au design",
            data: {
              roomId: "room-a",
              startsAt: "2026-10-17T09:00:00.000Z",
              endsAt: "2026-10-17T11:00:00.000Z",
              status: "cancelled",
            },
          },
          {
            id: "tomorrow",
            name: "Conférence de demain",
            data: {
              roomId: "room-a",
              startsAt: "2026-10-18T10:00:00.000Z",
              endsAt: "2026-10-18T11:00:00.000Z",
              status: "scheduled",
            },
          },
        ],
      },
    )

    expect(html).toContain(
      'class="layout-calendar layout-calendar--room-schedule is-dedicated"',
    )
    expect(html).toContain('data-calendar-mode="room-schedule"')
    expect(html).toContain('aria-label="Calendrier des salles"')
    expect(html).toContain('tabindex="0"')
    expect(html).toContain('class="layout-calendar__clock"')
    expect(html).toContain("Samedi 17 octobre 2026")
    expect(html).toContain("Prévisions indisponibles")
    expect(html).toContain("Aujourd’hui")
    expect(html).toContain("Salle Atlas · 101")
    expect(html).toContain("1er étage · Aile A")
    expect(html).toContain("Réunion des équipes")
    expect(html).toContain("Atelier collaboratif")
    expect(html).toContain("17/10/2026")
    expect(html).toContain('class="layout-calendar__room-meeting is-started"')
    expect(html).toContain('class="layout-calendar__room-meeting is-soon"')
    expect(html).toContain('class="layout-calendar__room-meeting is-cancelled"')
    expect(html).toContain("Démarre bientôt")
    expect(html).toContain("Annulé")
    expect(html).toContain("Pas encore démarré")
    expect(html).not.toContain("Conférence de demain")
    expect(playerCss).toContain(
      ".layout-calendar__schedule {\n  min-height: 0;\n  flex: 1;\n  overflow-x: hidden;\n  overflow-y: auto;",
    )
    expect(playerCss).toContain("touch-action: pan-y;")
    expect(playerCss).toContain("align-items: start;")
    expect(playerCss).toContain("overflow-wrap: anywhere;")
    expect(playerCss).toContain("white-space: normal;")
  })

  it("shows the next day after today's last event and avoids a misleading empty today label", () => {
    const calendar = widget("room-calendar", "calendar", {
      displayMode: "room-schedule",
      timeZone: "UTC",
      maxEvents: 10,
    })
    const endedToday = {
      id: "ended-today",
      name: "Événement terminé",
      data: {
        startsAt: "2026-10-17T08:00:00.000Z",
        endsAt: "2026-10-17T09:00:00.000Z",
        status: "scheduled",
      },
    }

    const tomorrowMarkup = markup(
      [calendar],
      {
        meetings: [
          endedToday,
          {
            id: "tomorrow",
            name: "Événement de demain",
            data: {
              startsAt: "2026-10-18T09:00:00.000Z",
              endsAt: "2026-10-18T10:00:00.000Z",
              status: "scheduled",
            },
          },
        ],
      },
      "fr-FR",
      "flow",
    )
    expect(tomorrowMarkup).toContain("Événement de demain")
    expect(tomorrowMarkup).toContain("18/10/2026")
    expect(tomorrowMarkup).not.toContain("Événement terminé")

    const noFutureEventsMarkup = markup(
      [calendar],
      { meetings: [endedToday] },
      "fr-FR",
      "flow",
    )
    expect(noFutureEventsMarkup).toContain("Aucun événement à venir.")
    expect(noFutureEventsMarkup).not.toContain("Aujourd’hui")
    expect(noFutureEventsMarkup).not.toContain("0 rendez-vous")
  })

  it("uses local fonts and real-overflow 28-second vertical calendar motion", () => {
    expect(playerCss).not.toContain("static.figma.com")
    expect(playerCss).toContain("-apple-system")
    expect(getCalendarScrollDistance(740, 600)).toBe(140)
    expect(getCalendarScrollDistance(600, 600)).toBe(0)
    expect(getCalendarScrollDistance(420, 600)).toBe(0)
    expect(playerCss).toContain(
      "animation: meetingScroll 28s ease-in-out infinite;",
    )
    expect(playerCss).toContain(
      ".meetings-track.animated { animation: meetingScroll 28s linear infinite; }",
    )
    expect(playerCss).toMatch(
      /\.layout-stage\.is-low-vision\s+\*:not\(\.layout-calendar__track\.is-animated\):not\(\s*\.layout-calendar__group-track\.is-animated\s*\),/s,
    )
    expect(playerCss).toContain(
      "50% { transform: translateY(calc(var(--meeting-scroll-distance) * -1)); }",
    )
    expect(playerCss).toContain("100% { transform: translateY(0); }")
    expect(playerCss).not.toContain("var(--meeting-scroll-distance, 364px)")
    expect(playerRendererSource).toContain(
      'scheduleScrollDistance > 0 ? " is-animated" : ""',
    )
    expect(playerRendererSource).toContain("track.scrollHeight")
    expect(playerRendererSource).toContain("viewport.clientHeight")
    expect(playerCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.layout-calendar__track\.is-animated\s*\{\s*animation:\s*none;/,
    )
    expect(sharedRendererCss).not.toMatch(
      /\.layout-display\[data-flow-composition="room-calendar"\][\s\S]*?--logo-scroll-distance:\s*\d+px;/,
    )
    expect(playerCss).not.toContain(
      '.layout-display[data-flow-composition="room-calendar"] .player-logo-banner',
    )
    expect(playerCss).toContain("logo-banner-scroll 32s")
    expect(playerCss).toContain("translateX(calc(var(--logo-scroll-distance")
    expect(playerCss).toContain(".layout-calendar__track.is-animated")
  })

  it("localizes empty widget states using the selected Player language", () => {
    const html = markup(
      [
        widget("calendar-id", "calendar"),
        widget("weather-id", "weather"),
        widget("media-id", "media"),
      ],
      {},
      "en-US",
    )

    expect(html).toContain("No appointments to display")
    expect(html).toContain("Weather unavailable")
    expect(html).toContain("No media configured")
  })
})
