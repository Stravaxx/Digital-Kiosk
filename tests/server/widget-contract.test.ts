import { describe, expect, it } from "vitest"
import {
  layoutDataSchema,
  playlistItemSchema,
  playerWidgetSchema,
  type PlayerWidget,
} from "../../packages/contracts/src/index.js"
import {
  isPlayerVersionSupported,
  isSupportedLayoutSchemaVersion,
} from "../../packages/contracts/src/player-protocol.js"

const widget: PlayerWidget = {
  id: "c2a8d748-93d4-45b6-9a49-c6310844100a",
  type: "clock",
  name: "Horloge",
  x: 0,
  y: 0,
  width: 20,
  height: 20,
  zIndex: 0,
  config: {},
}

describe("versioned player widget contract", () => {
  it("adds the current schema version and preserves legacy widget defaults", () => {
    const result = layoutDataSchema.parse({
      format: "landscape",
      resolution: { width: 1920, height: 1080 },
      widgets: [{ ...widget, config: undefined }],
    })

    expect(result.schemaVersion).toBe(1)
    expect(result.widgets[0].config).toEqual({})
    expect(result.widgets[0].lowVision).toBe(false)
    expect(result.displayTemplate).toBe("classic")
    expect(result.screenComposition).toBe("calendar")
    expect(result.layoutMode).toBe("freeform")
  })

  it("persists display settings and landscape source geometry", () => {
    const result = layoutDataSchema.parse({
      format: "portrait",
      displayTemplate: "low-vision",
      screenComposition: "mixed",
      resolution: { width: 1080, height: 1920 },
      widgets: [{ ...widget, lowVision: true }],
      landscapeWidgets: [widget],
    })

    expect(result.widgets[0].lowVision).toBe(true)
    expect(result.displayTemplate).toBe("low-vision")
    expect(result.screenComposition).toBe("mixed")
    expect(result.landscapeWidgets?.[0].id).toBe(widget.id)
  })

  it("accepts a configurable logo banner and rejects unsafe logo URLs", () => {
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "logo-banner",
        config: {
          heading: "Bienvenue",
          bannerText: "Accueil",
          logoUrl: "https://example.com/logo.png",
        },
      }).success,
    ).toBe(true)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "logo-banner",
        config: { logoUrl: "javascript:alert(1)" },
      }).success,
    ).toBe(false)
  })

  it("validates wayfinding room identifiers and direction values", () => {
    const wayfindingWidget = {
      ...widget,
      type: "wayfinding",
      config: {
        roomId: "c2a8d748-93d4-45b6-9a49-c6310844100a",
        direction: "up",
      },
    }

    expect(playerWidgetSchema.safeParse(wayfindingWidget).success).toBe(true)
    expect(
      playerWidgetSchema.safeParse({
        ...wayfindingWidget,
        config: { roomId: "not-a-uuid", direction: "up" },
      }).success,
    ).toBe(false)
    expect(
      playerWidgetSchema.safeParse({
        ...wayfindingWidget,
        config: { roomId: wayfindingWidget.config.roomId, direction: "forward" },
      }).success,
    ).toBe(false)
  })

  it("validates IANA timezone and clock configuration", () => {
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        config: { timeZone: "Europe/Paris", hourCycle: "h23" },
      }).success,
    ).toBe(true)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        config: { timeZone: "Mars/Olympus" },
      }).success,
    ).toBe(false)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        config: { hourCycle: "h24" },
      }).success,
    ).toBe(false)
  })

  it("rejects widgets whose rectangle extends beyond the canvas", () => {
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        x: 90,
        width: 20,
      }).success,
    ).toBe(false)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        y: 90,
        height: 20,
      }).success,
    ).toBe(false)
  })

  it("bounds widget dimensions and keeps a positive gap between widgets", () => {
    expect(playerWidgetSchema.safeParse({ ...widget, width: 7 }).success).toBe(
      false,
    )
    expect(playerWidgetSchema.safeParse({ ...widget, width: 81 }).success).toBe(
      false,
    )
    expect(
      layoutDataSchema.safeParse({
        format: "landscape",
        resolution: { width: 1920, height: 1080 },
        widgets: [
          widget,
          { ...widget, id: "ab2e3cdc-dfe3-45a0-b462-18ee67f5e1d1", x: 20 },
        ],
      }).success,
    ).toBe(false)
  })

  it("requires explicit responsive ordering and grid spans in flow mode", () => {
    const responsiveWidget = {
      ...widget,
      flowOrder: 0,
      columnSpan: 6,
    }
    const baseLayout = {
      format: "landscape",
      layoutMode: "flow",
      resolution: { width: 1920, height: 1080 },
    }
    expect(
      layoutDataSchema.safeParse({
        ...baseLayout,
        widgets: [responsiveWidget],
      }).success,
    ).toBe(true)
    expect(
      layoutDataSchema.safeParse({
        ...baseLayout,
        widgets: [{ ...widget }],
      }).success,
    ).toBe(false)
    expect(
      layoutDataSchema.safeParse({
        ...baseLayout,
        widgets: [
          responsiveWidget,
          {
            ...widget,
            id: "ab2e3cdc-dfe3-45a0-b462-18ee67f5e1d1",
            flowOrder: 0,
            columnSpan: 3,
          },
        ],
      }).success,
    ).toBe(false)
  })

  it("bounds Markdown, calendar filters, and media URLs", () => {
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "text",
        config: { text: "x".repeat(50_001) },
      }).success,
    ).toBe(false)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "calendar",
        config: {
          groupIds: ["c2a8d748-93d4-45b6-9a49-c6310844100a"],
          roomIds: ["c2a8d748-93d4-45b6-9a49-c6310844100a"],
          maxEvents: 50,
        },
      }).success,
    ).toBe(true)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "calendar",
        config: { maxEvents: 51 },
      }).success,
    ).toBe(false)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "media",
        config: { url: "javascript:alert(1)" },
      }).success,
    ).toBe(false)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "media",
        config: { playlistId: "c2a8d748-93d4-45b6-9a49-c6310844100a" },
      }).success,
    ).toBe(true)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "media",
        config: { playlistId: "not-a-uuid" },
      }).success,
    ).toBe(false)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "text",
        config: {
          text: "**Hello**",
          fontSize: 36,
          textAlign: "center",
          textColor: "#ffffff",
        },
      }).success,
    ).toBe(true)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "text",
        config: { fontSize: 1000, textColor: "red" },
      }).success,
    ).toBe(false)
  })

  it("validates weather location settings while allowing legacy configurations", () => {
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "weather",
        config: {},
      }).success,
    ).toBe(true)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "weather",
        config: { locationMode: "city", location: "Paris, France" },
      }).success,
    ).toBe(true)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "weather",
        config: { locationMode: "device" },
      }).success,
    ).toBe(true)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "weather",
        config: { locationMode: "network" },
      }).success,
    ).toBe(false)
    expect(
      playerWidgetSchema.safeParse({
        ...widget,
        type: "weather",
        config: { location: "  " },
      }).success,
    ).toBe(false)
  })

  it("allows only approved HTTPS media sources in widgets and playlists", () => {
    const externalWidget = {
      ...widget,
      type: "media" as const,
      config: { url: "https://youtu.be/abcdefghijk" },
    }
    expect(playerWidgetSchema.safeParse(externalWidget).success).toBe(true)
    expect(
      playerWidgetSchema.safeParse({
        ...externalWidget,
        config: { url: "https://example.com/video.mp4" },
      }).success,
    ).toBe(false)
    expect(
      playlistItemSchema.safeParse({
        id: widget.id,
        url: "https://vimeo.com/123456",
        order: 0,
        durationSeconds: 45,
      }).success,
    ).toBe(true)
    expect(
      playlistItemSchema.safeParse({
        id: widget.id,
        assetId: widget.id,
        url: "https://youtu.be/abcdefghijk",
        order: 0,
      }).success,
    ).toBe(false)
    expect(
      playlistItemSchema.safeParse({
        id: widget.id,
        url: "https://attacker.example/video.mp4",
        order: 0,
      }).success,
    ).toBe(false)
  })

  it("validates playlist transition types and bounded transition durations", () => {
    const baseItem = {
      id: "c2a8d748-93d4-45b6-9a49-c6310844100a",
      assetId: "ab2e3cdc-dfe3-45a0-b462-18ee67f5e1d1",
      order: 0,
      durationSeconds: 30,
    }
    const legacyItem = playlistItemSchema.parse(baseItem)

    expect(legacyItem.transition).toBe("cut")
    expect(legacyItem.transitionDurationSeconds).toBe(0)
    expect(
      playlistItemSchema.parse({
        ...baseItem,
        transition: "fade",
        transitionDurationSeconds: 2,
      }).transitionDurationSeconds,
    ).toBe(2)
    expect(
      playlistItemSchema.safeParse({
        ...baseItem,
        transition: "unknown",
      }).success,
    ).toBe(false)
    expect(
      playlistItemSchema.safeParse({
        ...baseItem,
        transition: "zoom",
        transitionDurationSeconds: 11,
      }).success,
    ).toBe(false)
    expect(
      playlistItemSchema.safeParse({
        ...baseItem,
        durationSeconds: 1,
        transition: "fade",
        transitionDurationSeconds: 2,
      }).success,
    ).toBe(false)
  })

  it("checks the Player minimum version and layout compatibility explicitly", () => {
    expect(isPlayerVersionSupported("2.0.0")).toBe(true)
    expect(isPlayerVersionSupported("2.4.1")).toBe(true)
    expect(isPlayerVersionSupported("1.9.9")).toBe(false)
    expect(isPlayerVersionSupported("latest")).toBe(false)
    expect(isSupportedLayoutSchemaVersion(1)).toBe(true)
    expect(isSupportedLayoutSchemaVersion(2)).toBe(false)
  })
})
