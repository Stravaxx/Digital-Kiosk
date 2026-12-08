import type {
  LayoutData,
  PlayerWidget,
} from "../../packages/contracts/src/index.js"

export type LayoutCataloguePresetId = "room-calendar" | "media-fullscreen" | "dynamic-events" | "welcome" | "news" | "today-schedule" | "wayfinding"

type LockedWidgetDefinition = Pick<PlayerWidget, "type" | "x" | "y" | "width" | "height" | "columnSpan"> & {
  slot?: string
  displayMode?: "room-schedule" | "dynamic-events" | "next-event"
  maxEvents?: number
}

export type LayoutCataloguePreset = {
  id: LayoutCataloguePresetId
  titleKey: string
  descriptionKey: string
  composition: "mixed" | "media-only"
  displayTemplate: "classic"
  widgets: readonly LockedWidgetDefinition[]
}

const widget = (
  type: PlayerWidget["type"],
  x: number,
  y: number,
  width: number,
  height: number,
  columnSpan: 3 | 4 | 6 | 12,
  options: Pick<LockedWidgetDefinition, "slot" | "displayMode" | "maxEvents"> = {},
): LockedWidgetDefinition => ({
  type,
  x,
  y,
  width,
  height,
  columnSpan,
  ...options,
})

export const layoutCataloguePresets: readonly LayoutCataloguePreset[] = [
  {
    id: "welcome",
    titleKey: "admin.layoutCatalogue.presets.welcome",
    descriptionKey: "admin.layoutCatalogue.descriptions.welcome",
    composition: "mixed",
    displayTemplate: "classic",
    widgets: [
      widget("text", 4, 4, 62, 12, 6, { slot: "headline" }),
      widget("media", 4, 18, 62, 52, 6, { slot: "media" }),
      widget("text", 4, 72, 62, 20, 6, { slot: "photo-caption" }),
      widget("text", 68, 4, 28, 18, 6, { slot: "welcome-card" }),
      widget("text", 68, 24, 14, 28, 3, { slot: "welcome-hours" }),
      widget("text", 82, 24, 14, 28, 3, { slot: "welcome-service" }),
      widget("weather", 68, 58, 28, 12, 12, { slot: "weather" }),
      widget("calendar", 68, 72, 28, 20, 12, {
        slot: "next-event",
        displayMode: "next-event",
        maxEvents: 3,
      }),
      widget("clock", 68, 88, 14, 10, 12, { slot: "clock" }),
      widget("date", 82, 88, 14, 10, 12, { slot: "date" }),
    ],
  },
  {
    id: "news",
    titleKey: "admin.layoutCatalogue.presets.news",
    descriptionKey: "admin.layoutCatalogue.descriptions.news",
    composition: "mixed",
    displayTemplate: "classic",
    widgets: [
      widget("text", 4, 4, 68, 18, 12, { slot: "headline" }),
      widget("clock", 74, 4, 12, 18, 12, { slot: "clock" }),
      widget("date", 84, 4, 12, 18, 12, { slot: "date" }),
      widget("media", 4, 24, 58, 68, 12, { slot: "media" }),
      widget("text", 64, 24, 32, 30, 12, { slot: "news-lead" }),
      widget("text", 64, 56, 32, 18, 12, { slot: "news-story-one" }),
      widget("text", 64, 76, 32, 16, 12, { slot: "news-story-two" }),
    ],
  },
  {
    id: "today-schedule",
    titleKey: "admin.layoutCatalogue.presets.todaySchedule",
    descriptionKey: "admin.layoutCatalogue.descriptions.todaySchedule",
    composition: "mixed",
    displayTemplate: "classic",
    widgets: [
      widget("text", 4, 4, 68, 18, 12, { slot: "headline" }),
      widget("clock", 74, 4, 12, 18, 12, { slot: "clock" }),
      widget("date", 84, 4, 12, 18, 12, { slot: "date" }),
      widget("calendar", 4, 24, 58, 68, 12, {
        slot: "calendar",
        displayMode: "room-schedule",
        maxEvents: 10,
      }),
      widget("text", 64, 24, 32, 34, 12, { slot: "announcement" }),
      widget("media", 64, 60, 32, 32, 12, { slot: "media" }),
    ],
  },
  {
    id: "room-calendar",
    titleKey: "admin.layoutCatalogue.presets.roomCalendar",
    descriptionKey: "admin.layoutCatalogue.descriptions.roomCalendar",
    composition: "mixed",
    displayTemplate: "classic",
    widgets: [
      widget("calendar", 4, 4, 92, 90, 12, {
        slot: "calendar",
        displayMode: "room-schedule",
        maxEvents: 10,
      }),
    ],
  },
  {
    id: "media-fullscreen",
    titleKey: "admin.layoutCatalogue.presets.mediaFullscreen",
    descriptionKey: "admin.layoutCatalogue.descriptions.mediaFullscreen",
    composition: "media-only",
    displayTemplate: "classic",
    widgets: [widget("media", 0, 0, 100, 100, 12, { slot: "media" })],
  },
  {
    id: "dynamic-events",
    titleKey: "admin.layoutCatalogue.presets.dynamicEvents",
    descriptionKey: "admin.layoutCatalogue.descriptions.dynamicEvents",
    composition: "mixed",
    displayTemplate: "classic",
    widgets: [
      widget("calendar", 4, 4, 92, 90, 12, {
        slot: "dynamic-events",
        displayMode: "dynamic-events",
        maxEvents: 10,
      }),
    ],
  },
  {
    id: "wayfinding",
    titleKey: "admin.layoutCatalogue.presets.wayfinding",
    descriptionKey: "admin.layoutCatalogue.descriptions.wayfinding",
    composition: "mixed",
    displayTemplate: "classic",
    widgets: [
      widget("text", 4, 4, 78, 18, 12, { slot: "headline" }),
      widget("clock", 84, 4, 16, 18, 12, { slot: "clock" }),
      widget("date", 84, 22, 16, 18, 12, { slot: "date" }),
      widget("wayfinding", 4, 22, 34, 60, 12, { slot: "wayfinding-intro" }),
      widget("text", 38, 22, 58, 18, 12, { slot: "wayfinding-list-title" }),
      widget("wayfinding", 38, 40, 58, 18, 12, { slot: "destination-1" }),
      widget("wayfinding", 38, 54, 58, 18, 12, { slot: "destination-2" }),
      widget("wayfinding", 38, 68, 58, 18, 12, { slot: "destination-3" }),
      widget("wayfinding", 38, 82, 58, 18, 12, { slot: "destination-4" }),
      widget("text", 4, 82, 34, 18, 12, { slot: "wayfinding-assistance" }),
    ],
  },
]

export function createLockedPresetData(
  presetId: LayoutCataloguePresetId,
  format: "landscape" | "portrait",
  content: Record<string, string>,
  createId: () => string,
): LayoutData {
  const preset = layoutCataloguePresets.find((item) => item.id === presetId)
  if (!preset) throw new Error(`Unknown layout preset: ${presetId}`)

  const widgets: PlayerWidget[] = preset.widgets.map((definition, index) => {
    const { slot, displayMode, maxEvents, ...geometry } = definition
    const config = {
      layoutComposition: presetId,
      ...(slot ? { layoutSlot: slot } : {}),
      ...(presetId === "welcome" && slot === "headline"
        ? {
            text: content.welcomeCardTitle ?? "",
            editableBlockKey: "welcomeCardTitle",
          }
        : {}),
      ...(presetId === "welcome" && slot === "photo-caption"
        ? {
            card: {
              eyebrow: content.welcomeFeatureKicker ?? "",
              title: content.welcomeFeatureTitle ?? "",
              description: content.welcomeFeatureDescription ?? "",
            },
            editableFields: [
              { key: "welcomeFeatureKicker", part: "eyebrow" },
              { key: "welcomeFeatureTitle", part: "title" },
              { key: "welcomeFeatureDescription", part: "description" },
            ],
          }
        : {}),
      ...(presetId === "welcome" && slot === "welcome-card"
        ? {
            card: {
              eyebrow: content.welcomeNoticeKicker ?? "",
              title: content.welcomeNoticeTitle ?? "",
              description: content.welcomeCardDescription ?? "",
            },
            editableFields: [
              { key: "welcomeNoticeKicker", part: "eyebrow" },
              { key: "welcomeNoticeTitle", part: "title" },
              { key: "welcomeCardDescription", part: "description" },
            ],
          }
        : {}),
      ...(presetId === "welcome" && slot === "welcome-hours"
        ? {
            card: {
              eyebrow: content.welcomeHoursKicker ?? "",
              title: content.welcomeHoursTitle ?? "",
              description: content.welcomeHoursDescription ?? "",
            },
            editableFields: [
              { key: "welcomeHoursKicker", part: "eyebrow" },
              { key: "welcomeHoursTitle", part: "title" },
              { key: "welcomeHoursDescription", part: "description" },
            ],
          }
        : {}),
      ...(presetId === "welcome" && slot === "welcome-service"
        ? {
            card: {
              eyebrow: content.welcomeServiceKicker ?? "",
              title: content.welcomeServiceTitle ?? "",
              description: content.welcomeServiceDescription ?? "",
            },
            editableFields: [
              { key: "welcomeServiceKicker", part: "eyebrow" },
              { key: "welcomeServiceTitle", part: "title" },
              { key: "welcomeServiceDescription", part: "description" },
            ],
          }
        : {}),
      ...(presetId === "news" && slot === "headline"
        ? {
            text: content.newsHeadline ?? "",
            editableBlockKey: "newsHeadline",
          }
        : {}),
      ...(presetId === "news" &&
      ["news-lead", "news-story-one", "news-story-two"].includes(slot ?? "")
        ? {
            card: {
              eyebrow:
                content[
                  slot === "news-lead"
                    ? "newsLeadKicker"
                    : slot === "news-story-one"
                      ? "newsStoryOneKicker"
                      : "newsStoryTwoKicker"
                ] ?? "",
              title:
                content[
                  slot === "news-lead"
                    ? "newsLeadTitle"
                    : slot === "news-story-one"
                      ? "newsStoryOneTitle"
                      : "newsStoryTwoTitle"
                ] ?? "",
              description:
                content[
                  slot === "news-lead"
                    ? "newsLeadDescription"
                    : slot === "news-story-one"
                      ? "newsStoryOneDescription"
                      : "newsStoryTwoDescription"
                ] ?? "",
            },
            editableFields: [
              {
                key:
                  slot === "news-lead"
                    ? "newsLeadKicker"
                    : slot === "news-story-one"
                      ? "newsStoryOneKicker"
                      : "newsStoryTwoKicker",
                part: "eyebrow",
              },
              {
                key:
                  slot === "news-lead"
                    ? "newsLeadTitle"
                    : slot === "news-story-one"
                      ? "newsStoryOneTitle"
                      : "newsStoryTwoTitle",
                part: "title",
              },
              {
                key:
                  slot === "news-lead"
                    ? "newsLeadDescription"
                    : slot === "news-story-one"
                      ? "newsStoryOneDescription"
                      : "newsStoryTwoDescription",
                part: "description",
              },
            ],
          }
        : {}),
      ...(presetId === "today-schedule" && slot === "headline"
        ? {
            text: content.scheduleHeadline ?? "",
            editableBlockKey: "scheduleHeadline",
          }
        : {}),
      ...(presetId === "today-schedule" && slot === "announcement"
        ? {
            card: {
              eyebrow: content.scheduleAnnouncementKicker ?? "",
              title: content.scheduleAnnouncementTitle ?? "",
              description: content.scheduleAnnouncementDescription ?? "",
            },
            editableFields: [
              { key: "scheduleAnnouncementKicker", part: "eyebrow" },
              { key: "scheduleAnnouncementTitle", part: "title" },
              {
                key: "scheduleAnnouncementDescription",
                part: "description",
              },
            ],
          }
        : {}),
      ...(presetId === "wayfinding" && slot === "headline"
        ? {
            text: content.wayfindingTitle ?? "",
            editableBlockKey: "wayfindingTitle",
          }
        : {}),
      ...(presetId === "wayfinding" && slot === "wayfinding-intro"
        ? { currentLocation: true }
        : {}),
      ...(presetId === "wayfinding" && slot === "wayfinding-list-title"
        ? {
            card: {
              eyebrow: "",
              titleKey: "player.wayfindingDestinations",
              description: "",
            },
          }
        : {}),
      ...(presetId === "wayfinding" && slot === "wayfinding-assistance"
        ? {
            card: {
              eyebrowKey: "player.wayfindingAssistanceEyebrow",
              titleKey: "player.wayfindingAssistanceTitle",
              descriptionKey: "player.wayfindingAssistanceDescription",
            },
          }
        : {}),
      ...(presetId === "wayfinding" && slot?.startsWith("destination-")
        ? {
            ...(content[`destinationRoomId${slot.slice("destination-".length)}`]
              ? {
                  roomId:
                    content[
                      `destinationRoomId${slot.slice("destination-".length)}`
                    ],
                }
              : {}),
            direction:
              content[
                `destinationDirection${slot.slice("destination-".length)}`
              ] ?? "right",
          }
        : {}),
      ...(geometry.type === "calendar"
        ? {
            displayMode: displayMode ?? "room-schedule",
            maxEvents: maxEvents ?? 10,
          }
        : {}),
      ...(geometry.type === "calendar" && displayMode === "dynamic-events"
        ? { weather: { locationMode: "device" } }
        : {}),
      ...(geometry.type === "media" && content.mediaPlaylistId
        ? { playlistId: content.mediaPlaylistId }
        : {}),
    }

    return {
      id: createId(),
      type: geometry.type,
      name: `${geometry.type}-${index + 1}`,
      x: geometry.x,
      y: geometry.y,
      width: geometry.width,
      height: geometry.height,
      zIndex: index,
      lowVision: false,
      locked: true,
      flowOrder: index,
      columnSpan: geometry.columnSpan,
      config,
    }
  })

  return {
    schemaVersion: 1,
    format,
    layoutMode: "flow",
    displayTemplate: preset.displayTemplate,
    screenComposition: preset.composition,
    resolution:
      format === "portrait"
        ? { width: 1080, height: 1920 }
        : { width: 1920, height: 1080 },
    widgets,
    state: "draft",
  }
}
