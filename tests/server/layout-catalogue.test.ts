import { describe, expect, it } from "vitest"
import { layoutDataSchema } from "../../packages/contracts/src/index.js"
import {
  createLockedPresetData,
  layoutCataloguePresets,
} from "../../src/components/layoutCataloguePresets"

const createIdFactory = () => {
  let index = 0
  return () =>
    `00000000-0000-4000-8000-${(index++).toString(16).padStart(12, "0")}`
}

describe("locked layout catalogue", () => {
  it("offers the Figma layouts and the existing operational layouts", () => {
    expect(layoutCataloguePresets.map((preset) => preset.id)).toEqual([
      "welcome",
      "news",
      "today-schedule",
      "room-calendar",
      "media-fullscreen",
      "dynamic-events",
      "wayfinding",
    ])
    expect(new Set(layoutCataloguePresets.map((preset) => preset.id)).size).toBe(
      7,
    )
  })

  it("creates Player-compatible locked layouts in both screen orientations", () => {
    for (const preset of layoutCataloguePresets) {
      for (const format of ["landscape", "portrait"] as const) {
        const layout = layoutDataSchema.parse(
          createLockedPresetData(preset.id, format, {}, createIdFactory()),
        )
        expect(layout.layoutMode).toBe("flow")
        expect(layout.screenComposition).toBe(preset.composition)
        expect(layout.format).toBe(format)
        expect(layout.resolution).toEqual(
          format === "portrait"
            ? { width: 1080, height: 1920 }
            : { width: 1920, height: 1080 },
        )
        expect(layout.widgets.length).toBe(preset.widgets.length)
        expect(layout.widgets.every((item) => item.locked)).toBe(true)
        expect(layout.widgets.map((item) => item.flowOrder)).toEqual(
          layout.widgets.map((_, index) => index),
        )
      }
    }
  })

  it("creates welcome, news, and today's-program presets for both orientations", () => {
    for (const presetId of ["welcome", "news", "today-schedule"] as const) {
      for (const format of ["landscape", "portrait"] as const) {
        const layout = createLockedPresetData(
          presetId,
          format,
          {
            welcomeCardTitle: "Bienvenue",
            welcomeCardDescription: "Informations du lieu",
            newsHeadline: "Actualités du lieu",
            newsLeadTitle: "À la une",
            newsLeadDescription: "Dernières nouvelles",
            scheduleHeadline: "Programme d’aujourd’hui",
            scheduleAnnouncementTitle: "Services",
          },
          createIdFactory(),
        )
        expect(layout.layoutMode).toBe("flow")
        expect(layout.format).toBe(format)
        expect(layout.screenComposition).toBe("mixed")
        expect(layout.widgets.some((item) => item.locked)).toBe(true)
        expect(layoutDataSchema.safeParse(layout).success).toBe(true)
      }
    }
  })

  it("creates a room calendar configured for live room events", () => {
    const layout = createLockedPresetData(
      "room-calendar",
      "landscape",
      {},
      createIdFactory(),
    )

    expect(layout.widgets).toHaveLength(1)
    expect(layout.widgets[0]).toMatchObject({
      type: "calendar",
      locked: true,
      columnSpan: 12,
      config: {
        layoutComposition: "room-calendar",
        displayMode: "room-schedule",
        maxEvents: 10,
      },
    })
    expect(layoutDataSchema.safeParse(layout).success).toBe(true)
  })

  it("creates a dynamic event layout that relies on live events rather than copied event text", () => {
    const layout = createLockedPresetData(
      "dynamic-events",
      "portrait",
      { eventTitle: "Must not be persisted", eventDescription: "Sample" },
      createIdFactory(),
    )

    expect(layout.widgets).toHaveLength(1)
    expect(layout.widgets[0]).toMatchObject({
      type: "calendar",
      locked: true,
      config: {
        layoutComposition: "dynamic-events",
        layoutSlot: "dynamic-events",
        displayMode: "dynamic-events",
        maxEvents: 10,
      },
    })
    expect(JSON.stringify(layout)).not.toContain("Must not be persisted")
    expect(layoutDataSchema.safeParse(layout).success).toBe(true)
  })

  it("creates a wayfinding layout with live room destinations and orientations", () => {
    const layout = createLockedPresetData(
      "wayfinding",
      "portrait",
      {
        destinationRoomId1: "00000000-0000-4000-8000-000000000001",
        destinationDirection1: "left",
        destinationRoomId2: "00000000-0000-4000-8000-000000000002",
        destinationDirection2: "up",
        destinationRoomId3: "00000000-0000-4000-8000-000000000003",
        destinationDirection3: "right",
        destinationRoomId4: "00000000-0000-4000-8000-000000000004",
        destinationDirection4: "down",
      },
      createIdFactory(),
    )

    expect(layout.resolution).toEqual({ width: 1080, height: 1920 })
    expect(layout.widgets).toHaveLength(10)
    expect(layout.widgets.filter((item) => item.type === "wayfinding")).toHaveLength(5)
    expect(layout.widgets.find((item) => item.config.layoutSlot === "destination-1")).toMatchObject({
      config: {
        layoutComposition: "wayfinding",
        layoutSlot: "destination-1",
        roomId: "00000000-0000-4000-8000-000000000001",
        direction: "left",
      },
    })
    expect(layout.widgets.find((item) => item.config.layoutSlot === "wayfinding-intro")).toMatchObject({
      config: {
        currentLocation: true,
        layoutSlot: "wayfinding-intro",
      },
    })
    expect(layoutDataSchema.safeParse(layout).success).toBe(true)
  })

  it("creates a single locked full-canvas media widget", () => {
    const layout = createLockedPresetData(
      "media-fullscreen",
      "landscape",
      { mediaPlaylistId: "00000000-0000-4000-8000-000000000123" },
      createIdFactory(),
    )

    expect(layout).toMatchObject({
      layoutMode: "flow",
      screenComposition: "media-only",
      displayTemplate: "classic",
      widgets: [
        {
          type: "media",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          locked: true,
          flowOrder: 0,
          columnSpan: 12,
          config: {
            layoutComposition: "media-fullscreen",
            playlistId: "00000000-0000-4000-8000-000000000123",
          },
        },
      ],
    })
    expect(layoutDataSchema.safeParse(layout).success).toBe(true)
  })
})
