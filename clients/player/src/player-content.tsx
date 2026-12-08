import {
  AnnouncementRegion,
  effectiveDisplayTheme,
  isCalendarOnlyLayout,
  isMediaOnlyLayout,
  LayoutRenderer,
  NewsRegion,
  selectActiveAnnouncements,
  selectActiveNews,
  type PlayerBroadcastSettings,
  type PlayerDisplaySettings,
} from "./layout-renderer"

const automaticCalendarLayout = {
  name: "Calendrier des salles",
  data: {
    format: "landscape",
    layoutMode: "flow",
    resolution: { width: 1920, height: 1080 },
    widgets: [
      {
        id: "automatic-room-calendar",
        name: "Calendrier des salles",
        type: "calendar" as const,
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        zIndex: 0,
        lowVision: false,
        locked: true,
        flowOrder: 0,
        columnSpan: 12,
        config: {
          layoutComposition: "room-calendar",
          layoutSlot: "calendar",
          displayMode: "room-schedule",
          maxEvents: 50,
        },
      },
    ],
  },
}

export function PlayerContent({
  announcements,
  context,
  displaySettings,
  layout,
  locale,
  news,
  now,
  playback,
  t,
}: {
  announcements: unknown[]
  context: unknown
  displaySettings: PlayerDisplaySettings
  layout: unknown
  locale: string
  news: unknown[]
  now: Date
  playback: PlayerBroadcastSettings
  t: (
    key: string,
    params?: Record<string, string | number>,
  ) => string
}) {
  const displayLayout = layout ?? automaticCalendarLayout
  const mediaOnly = isMediaOnlyLayout(displayLayout)
  const calendarOnly = isCalendarOnlyLayout(displayLayout)

  return (
    <main
      className={`player player--layout${mediaOnly ? " is-media-only" : ""}${calendarOnly ? " is-calendar-only" : ""}`}
      data-layout-composition={
        mediaOnly ? "media-only" : calendarOnly ? "calendar-only" : undefined
      }
      data-display-theme={effectiveDisplayTheme(displaySettings, displayLayout)}
    >
      <LayoutRenderer
        layout={displayLayout}
        context={context}
        now={now}
        playback={playback}
        displaySettings={displaySettings}
        locale={locale}
        t={t}
      />
      {!mediaOnly && !calendarOnly ? (
        <AnnouncementRegion
          announcements={selectActiveAnnouncements(announcements, now)}
          locale={locale}
          t={t}
        />
      ) : null}
      {!mediaOnly && !calendarOnly ? (
        <NewsRegion news={selectActiveNews(news)} t={t} />
      ) : null}
    </main>
  )
}
