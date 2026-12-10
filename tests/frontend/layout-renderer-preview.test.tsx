import { createElement } from "react"
import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { translate as localize } from "../../localization/runtime"
import {
  buildLayoutPreviewData,
  layoutPreviewScale,
  LayoutRendererPreview,
} from "../../src/components/LayoutRendererPreview"
import {
  createLockedPresetData,
  layoutCataloguePresets,
} from "../../src/components/layoutCataloguePresets"

const now = new Date("2026-10-17T10:00:00.000Z")
const translate = (key: string, params: Parameters<typeof localize>[2] = {}) =>
  localize("fr-FR", key, params)
const preset = (id: string) => {
  const found = layoutCataloguePresets.find((item) => item.id === id)
  if (!found) throw new Error(`Missing preset ${id}`)
  return found
}
const previewCss = readFileSync(
  new URL("../../src/components/LayoutRendererPreview.css", import.meta.url),
  "utf8",
)
const catalogueCss = readFileSync(
  new URL("../../src/components/LayoutCatalogue.css", import.meta.url),
  "utf8",
)
const sharedRendererCss = readFileSync(
  new URL(
    "../../clients/player/src/layout-renderer-shared.css",
    import.meta.url,
  ),
  "utf8",
)
const playerCss = readFileSync(
  new URL("../../clients/player/src/index.css", import.meta.url),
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

describe("layout renderer preview", () => {
  it("scales landscape and portrait previews from their native Player resolutions", () => {
    expect(layoutPreviewScale(398, 223, "landscape")).toBeCloseTo(
      Math.min(398 / 1920, 223 / 1080),
    )
    expect(layoutPreviewScale(398, 709, "portrait")).toBeCloseTo(
      Math.min(398 / 1080, 709 / 1920),
    )
    expect(layoutPreviewScale(0, 709, "portrait")).toBe(0)
  })

  it("offers the supported layouts and adapts the picker to mobile", () => {
    expect(layoutCataloguePresets.map(({ id }) => id)).toEqual([
      "welcome",
      "news",
      "today-schedule",
      "room-calendar",
      "media-fullscreen",
      "dynamic-events",
      "wayfinding",
    ])
    expect(catalogueCss).toContain(
      ".layout-catalogue__preset-grid {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));",
    )
    expect(catalogueCss).toContain(
      "  .layout-catalogue__preset-grid {\n    grid-template-columns: 1fr;",
    )
  })

  it("renders the welcome, news, and today's-program presets in portrait and landscape", () => {
    for (const format of ["landscape", "portrait"] as const) {
      for (const presetId of ["welcome", "news", "today-schedule"] as const) {
        const selected = preset(presetId)
        const html = renderAtViewport(
          format === "portrait" ? 430 : 1920,
          format === "portrait" ? 932 : 1080,
          () =>
            renderToStaticMarkup(
              createElement(LayoutRendererPreview, {
                preset: selected,
                format,
                content: {
                  welcomeCardTitle: "Bienvenue",
                  welcomeCardDescription: "Informations du lieu",
                  newsHeadline: "Actualités du lieu",
                  newsLeadTitle: "À la une",
                  newsLeadDescription: "Dernières nouvelles",
                  scheduleHeadline: "Programme d’aujourd’hui",
                  scheduleAnnouncementTitle: "Services",
                },
                locale: "fr-FR",
                rooms: [],
                meetings: [],
                displaySettings: {
                  theme: "light",
                  lowVision: true,
                  logoBanner: false,
                },
                now,
                t: translate,
              }),
            ),
        )
        expect(html).toContain(`data-format="${format}"`)
        expect(html).toContain("layout-stage")
        expect(html).toContain('data-display-theme="light"')
        expect(html).toContain("layout-stage is-low-vision")
        expect(html).not.toContain("Figma example")
        expect(html).not.toContain("Sample text")
        if (presetId === "today-schedule") {
          expect(html).toContain("Programme d’aujourd’hui")
          expect(html).toContain('data-flow-role="calendar"')
          expect(html).toContain('class="layout-screen-meta__datetime"')
          expect(html).toContain('class="layout-screen-meta__clock"')
          expect(html).not.toContain('class="layout-calendar__clock"')
        }
      }
    }
  })

  it("keeps welcome slots editable and renders configured card descriptions", () => {
    const welcome = buildLayoutPreviewData(
      preset("welcome"),
      "landscape",
      {},
      translate,
    )
    const welcomeMarkup = renderToStaticMarkup(
      createElement(LayoutRendererPreview, {
        preset: preset("welcome"),
        format: "landscape",
        content: {},
        locale: "fr-FR",
        rooms: [],
        now,
        t: translate,
      }),
    )
    const slots = welcome.widgets.map((item) => item.config.layoutSlot)

    expect(slots).toContain("photo-caption")
    expect(slots).toContain("welcome-card")
    expect(slots).toContain("welcome-hours")
    expect(slots).toContain("welcome-service")
    expect(welcomeMarkup).not.toContain('data-flow-reflow="true"')
    expect(welcomeMarkup).toContain('data-flow-slot="photo-caption"')
    expect(welcomeMarkup).toContain('data-flow-slot="welcome-card"')
    expect(welcomeMarkup).toContain('data-flow-slot="welcome-hours"')
    expect(welcomeMarkup).toContain('data-flow-slot="welcome-service"')
    expect(welcomeMarkup).toMatch(
      /layout-screen-meta__title[^>]*contenteditable=/i,
    )

    const news = buildLayoutPreviewData(
      preset("news"),
      "landscape",
      { newsLeadDescription: "La description de l’article." },
      translate,
    )
    const newsMarkup = renderToStaticMarkup(
      createElement(LayoutRendererPreview, {
        preset: preset("news"),
        format: "landscape",
        content: { newsLeadDescription: "La description de l’article." },
        locale: "fr-FR",
        rooms: [],
        now,
        t: translate,
      }),
    )
    const newsLead = news.widgets.find(
      (item) => item.config.layoutSlot === "news-lead",
    )
    expect(newsLead?.config.card).toMatchObject({
      description: "La description de l’article.",
    })
    expect(newsLead?.config.editableFields).toContainEqual({
      key: "newsLeadDescription",
      part: "description",
    })
    expect(newsMarkup).toContain("La description de l’article.")
  })

  it("renders a saved layout from its persisted data without reconstructing a preset", () => {
    const savedData = createLockedPresetData(
      "news",
      "landscape",
      { newsHeadline: "Titre enregistré" },
      () => "saved-widget",
    )
    const html = renderAtViewport(1920, 1080, () =>
      renderToStaticMarkup(
        createElement(LayoutRendererPreview, {
          layoutData: savedData,
          layoutName: "Actualités enregistrées",
          format: "landscape",
          content: {},
          locale: "fr-FR",
          rooms: [],
          now,
          t: translate,
        }),
      ),
    )

    expect(html).toContain("Titre enregistré")
    expect(html).toContain("Actualités enregistrées")
    expect(html).toContain('aria-label="Aperçu du layout enregistré"')
  })

  it("builds a dynamic-event layout without copying event details into saved content", () => {
    const data = createLockedPresetData(
      "dynamic-events",
      "portrait",
      { eventTitle: "Figma example", eventDescription: "Sample text" },
      () => "event-widget",
    )

    expect(data.resolution).toEqual({ width: 1080, height: 1920 })
    expect(data.widgets).toHaveLength(1)
    expect(data.widgets[0]).toMatchObject({
      type: "calendar",
      locked: true,
      config: {
        displayMode: "dynamic-events",
        layoutComposition: "dynamic-events",
        weather: { locationMode: "device" },
      },
    })
    expect(JSON.stringify(data)).not.toContain("Figma example")
    expect(JSON.stringify(data)).not.toContain("Sample text")
  })

  it("renders wayfinding from real rooms in portrait and landscape without branding or demo footer text", () => {
    const selected = preset("wayfinding")
    const content = {
      destinationRoomId1: "room-a",
      destinationDirection1: "left",
      destinationRoomId2: "room-b",
      destinationDirection2: "right",
      destinationRoomId3: "room-c",
      destinationDirection3: "up",
      destinationRoomId4: "room-d",
      destinationDirection4: "down",
    }
    const rooms = [
      {
        id: "room-a",
        name: "Accueil",
        data: { number: "001", location: "Rez-de-chaussée" },
      },
      {
        id: "room-b",
        name: "Salle Atlas",
        data: { number: "204", location: "Bâtiment A" },
      },
      {
        id: "room-c",
        name: "Forum",
        data: { number: "310", location: "Étage 3" },
      },
      {
        id: "room-d",
        name: "Atelier",
        data: { number: "102", location: "Étage 1" },
      },
    ]
    const render = (format: "portrait" | "landscape") =>
      renderToStaticMarkup(
        createElement(LayoutRendererPreview, {
          preset: selected,
          format,
          content,
          locale: "fr-FR",
          rooms,
          screen: { id: "screen-a", name: "Hall", data: { roomId: "room-a" } },
          now,
          t: translate,
        }),
      )

    const portrait = renderAtViewport(430, 932, () => render("portrait"))
    const landscape = renderAtViewport(1920, 1080, () => render("landscape"))
    for (const html of [portrait, landscape]) {
      expect(html).toContain("Trouvez votre chemin")
      expect(html).toContain("Vous êtes ici")
      expect(html).toContain("Vous êtes ici · Accueil")
      expect(html).toContain(
        'class="layout-wayfinding__current-floor">Rez-de-chaussée</strong>',
      )
      expect(html).toContain("#001")
      expect(html).toContain('class="layout-screen-meta__brand-row"')
      expect(html).toContain("Accueil")
      expect(html).toContain("Salle Atlas")
      expect(html).toContain("Forum")
      expect(html).toContain("Atelier")
      expect(html).toContain("Assistance accessible")
      expect(html).not.toContain("Digital Kiosk")
      expect(html).not.toContain("Données de démonstration")
      expect(html).not.toContain("Démonstration")
    }
    expect(portrait).toContain('data-format="portrait"')
    expect(landscape).toContain('data-format="landscape"')
  })

  it("handles unavailable wayfinding data and localized copy safely", () => {
    const selected = preset("wayfinding")
    const render = (locale: "fr-FR" | "en-US") =>
      renderToStaticMarkup(
        createElement(LayoutRendererPreview, {
          preset: selected,
          format: "landscape",
          content: {},
          locale,
          rooms: [],
          now,
          t: (key, params) => localize(locale, key, params),
        }),
      )

    const french = render("fr-FR")
    const english = render("en-US")
    expect(french).toContain("Trouvez votre chemin")
    expect(french).toContain("Position actuelle indisponible")
    expect(french).toContain("Salle non disponible")
    expect(english).toContain("Find your way")
    expect(english).toContain("Current location unavailable")
    expect(english).toContain("Room unavailable")
  })

  it("renders real cancellation and event-focus data in the shared preview", () => {
    const selected = preset("dynamic-events")
    const common = {
      preset: selected,
      format: "landscape" as const,
      content: {},
      locale: "fr-FR",
      rooms: [
        {
          id: "room-a",
          name: "Salle Atlas",
          data: { number: "204", location: "Bâtiment A · étage 2" },
        },
      ],
      screen: {
        id: "screen-a",
        name: "Hall",
        data: { roomId: "room-a" },
      },
      now,
      t: translate,
    }
    const canceled = renderToStaticMarkup(
      createElement(LayoutRendererPreview, {
        ...common,
        meetings: [
          {
            id: "canceled-meeting",
            name: "Atelier de design",
            data: {
              roomId: "room-a",
              startsAt: "2026-10-17T11:00:00.000Z",
              endsAt: "2026-10-17T12:00:00.000Z",
              status: "cancelled",
            },
          },
        ],
      }),
    )
    const focus = renderToStaticMarkup(
      createElement(LayoutRendererPreview, {
        ...common,
        meetings: [
          {
            id: "upcoming-meeting",
            name: "Présentation de projets",
            data: {
              roomId: "room-a",
              description: "Présentation des projets de fin d’année.",
              startsAt: "2026-10-17T11:00:00.000Z",
              endsAt: "2026-10-17T12:00:00.000Z",
              status: "scheduled",
            },
          },
          {
            id: "next-meeting",
            name: "Rencontre partenaires",
            data: {
              roomId: "room-a",
              startsAt: "2026-10-17T12:30:00.000Z",
              endsAt: "2026-10-17T13:00:00.000Z",
              status: "scheduled",
            },
          },
        ],
      }),
    )

    expect(canceled).toContain("Information importante")
    expect(canceled).toContain("Séance annulée")
    expect(canceled).toContain("Atelier de design")
    expect(canceled).toContain("Salle Atlas · 204 · Bâtiment A · étage 2")
    expect(canceled).toContain("Le programme continue")
    expect(canceled).toContain('data-event-status="cancelled"')
    expect(canceled).not.toContain("Digital Kiosk")
    expect(canceled).not.toContain("Données de démonstration")
    expect(focus).toContain("Le rendez-vous à ne pas manquer")
    expect(focus).toContain("Votre rendez-vous en pratique")
    expect(focus).toContain("Prolongez les échanges")
    expect(focus).toContain("Rencontre partenaires")
    expect(focus).toContain("Présentation de projets")
    expect(focus).toContain("Présentation des projets de fin d’année.")
    expect(focus).toContain("Salle Atlas · 204")
    expect(focus).not.toContain("Digital Kiosk")
    expect(focus).not.toContain("Données de démonstration")
  })

  it("reflows the event card for portrait while keeping the landscape two-column design", () => {
    const selected = preset("dynamic-events")
    const render = (format: "portrait" | "landscape") =>
      renderToStaticMarkup(
        createElement(LayoutRendererPreview, {
          preset: selected,
          format,
          content: {},
          locale: "fr-FR",
          rooms: [],
          meetings: [
            {
              id: "meeting",
              name: "Réunion des équipes",
              data: {
                startsAt: "2026-10-17T11:00:00.000Z",
                endsAt: "2026-10-17T12:00:00.000Z",
                status: "scheduled",
              },
            },
          ],
          now,
          t: translate,
        }),
      )
    const portrait = renderAtViewport(430, 932, () => render("portrait"))
    const landscape = renderAtViewport(1920, 1080, () => render("landscape"))

    expect(portrait).toContain('data-format="portrait"')
    expect(landscape).toContain('data-format="landscape"')
    expect(sharedRendererCss).toMatch(
      /\[data-format="portrait"\]\s+\.layout-calendar__dynamic-content\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/s,
    )
    expect(sharedRendererCss).toMatch(
      /\.layout-calendar__dynamic-content\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1\.57fr\)\s+minmax\(0,\s*1fr\);/s,
    )
    expect(previewCss).toContain("aspect-ratio: 9 / 16;")
  })

  it("keeps full-screen media as a single playlist-backed widget", () => {
    const data = buildLayoutPreviewData(
      preset("media-fullscreen"),
      "landscape",
      { mediaPlaylistId: "playlist-1" },
      translate,
    )

    expect(data.screenComposition).toBe("media-only")
    expect(data.widgets).toHaveLength(1)
    expect(data.widgets[0]).toMatchObject({
      type: "media",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      config: {
        layoutComposition: "media-fullscreen",
        playlistId: "playlist-1",
      },
    })
  })

  it("uses a 28-second room-calendar cycle and keeps reduced-motion support", () => {
    expect(playerCss).toContain(
      ".layout-calendar__track.is-animated {\n  animation: meetingScroll 28s ease-in-out infinite;",
    )
    expect(playerCss).toContain(
      ".meetings-track.animated { animation: meetingScroll 28s linear infinite; }",
    )
    expect(playerCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.layout-calendar__track\.is-animated\s*\{\s*animation:\s*none;/,
    )
  })
})
