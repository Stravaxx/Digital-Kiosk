import {
  AnnouncementRegion,
  DefaultWelcomeScreen,
  effectiveDisplayTheme,
  isCalendarOnlyLayout,
  isLowVisionLayout,
  isMediaOnlyLayout,
  LayoutRenderer,
  NewsRegion,
  selectActiveAnnouncements,
  selectActiveNews,
  type PlayerBroadcastSettings,
  type PlayerDisplaySettings,
} from "./layout-renderer"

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
  const hasLayout = layout !== null && layout !== undefined
  const mediaOnly = isMediaOnlyLayout(layout)
  const calendarOnly = isCalendarOnlyLayout(layout)
  const activeAnnouncements = selectActiveAnnouncements(announcements, now)
  const activeNews =
    hasLayout && !mediaOnly && !calendarOnly ? selectActiveNews(news) : []
  const lowVision = displaySettings.lowVision || isLowVisionLayout(layout)

  return (
    <main
      className={`player player--layout${
        !hasLayout ? " is-default-welcome" : ""
      }${mediaOnly ? " is-media-only" : ""}${
        calendarOnly ? " is-calendar-only" : ""
      }${activeAnnouncements.length ? " has-announcements" : ""}${
        activeNews.length ? " has-news" : ""
      }${lowVision ? " is-low-vision" : ""}`}
      data-layout-composition={
        mediaOnly ? "media-only" : calendarOnly ? "calendar-only" : undefined
      }
      data-display-theme={effectiveDisplayTheme(displaySettings, layout)}
    >
      {!hasLayout ? (
        <DefaultWelcomeScreen
          context={context}
          displaySettings={displaySettings}
          locale={locale}
          now={now}
          t={t}
        />
      ) : (
        <LayoutRenderer
          layout={layout}
          context={context}
          now={now}
          playback={playback}
          displaySettings={displaySettings}
          locale={locale}
          t={t}
        />
      )}
      <AnnouncementRegion
        announcements={activeAnnouncements}
        locale={locale}
        t={t}
      />
      <NewsRegion news={activeNews} t={t} />
    </main>
  )
}
