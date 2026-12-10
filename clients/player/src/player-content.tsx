import {
  AnnouncementRegion,
  DefaultWelcomeScreen,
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

  return (
    <main
      className={`player player--layout${!hasLayout ? " is-default-welcome" : ""}${mediaOnly ? " is-media-only" : ""}${calendarOnly ? " is-calendar-only" : ""}`}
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
        announcements={selectActiveAnnouncements(announcements, now)}
        locale={locale}
        t={t}
      />
      {hasLayout && !mediaOnly && !calendarOnly ? (
        <NewsRegion news={selectActiveNews(news)} t={t} />
      ) : null}
    </main>
  )
}
