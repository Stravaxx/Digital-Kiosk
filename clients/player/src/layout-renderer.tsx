import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Sun,
} from "lucide-react"
import arrowUpRightIcon from "./assets/figma/arrow-up-right.svg"
import cancelledStatusIcon from "./assets/figma/cancelled.svg"
import kioskSymbol from "./assets/figma/kiosk-symbol.svg"
import playingStatusIcon from "./assets/figma/status-playing.svg"
import upcomingStatusIcon from "./assets/figma/status-upcoming.svg"
import upcomingMutedStatusIcon from "./assets/figma/status-upcoming-muted.svg"
import { classifyExternalMediaUrl } from "../../../packages/contracts/src/media-source.js"
import { translate, type LocaleId } from "../../../localization/runtime"
import { renderMarkdown } from "../../../src/components/markdown"
import { getMediaAsset } from "./player-api"
import { logPlayer } from "./logger"
import { parseCurrentWeather, type CurrentWeather } from "./weather"

type Translate = (
  key: string,
  params?: Record<string, string | number>,
) => string

const useClientLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect

export function getLogoBannerTickerState(
  sequenceWidth: number,
  viewportWidth: number,
) {
  const scrolling = viewportWidth > 0 && sequenceWidth > 0
  const sequenceCopies = scrolling
    ? Math.ceil(viewportWidth / sequenceWidth) + 1
    : 1

  return { scrolling, sequenceCopies }
}

export function getCalendarScrollDistance(
  contentHeight: number,
  viewportHeight: number,
) {
  return Math.max(0, contentHeight - viewportHeight)
}

type LogoBannerTickerMeasurements = {
  sequenceWidth: number
  viewportWidth: number
}

type LogoBannerTickerObserverOptions = {
  createResizeObserver?: (
    measure: () => void,
  ) => Pick<ResizeObserver, "observe" | "disconnect">
  resizeTarget?: Pick<Window, "addEventListener" | "removeEventListener">
}

export function observeLogoBannerTicker(
  viewport: Pick<HTMLElement, "clientWidth">,
  sequence: Pick<HTMLDivElement, "scrollWidth" | "getBoundingClientRect">,
  onMeasure: (measurements: LogoBannerTickerMeasurements) => void,
  options: LogoBannerTickerObserverOptions = {},
) {
  const measure = () => {
    onMeasure({
      sequenceWidth: Math.max(
        sequence.scrollWidth,
        sequence.getBoundingClientRect().width,
      ),
      viewportWidth: viewport.clientWidth,
    })
  }
  measure()

  const createResizeObserver =
    options.createResizeObserver ??
    (typeof ResizeObserver === "undefined"
      ? undefined
      : (callback) => new ResizeObserver(callback))
  const resizeObserver = createResizeObserver?.(measure)
  resizeObserver?.observe(viewport as HTMLElement)
  resizeObserver?.observe(sequence as HTMLDivElement)

  const resizeTarget =
    options.resizeTarget ?? (typeof window === "undefined" ? undefined : window)
  resizeTarget?.addEventListener("resize", measure)

  return () => {
    resizeObserver?.disconnect()
    resizeTarget?.removeEventListener("resize", measure)
  }
}

export type PlayerAnnouncement = {
  id: string
  title: string
  message: string
  priority: "normal" | "high" | "urgent"
  startsAt: string
  endsAt: string
}

export type PlayerNewsItem = {
  id: string
  title: string
  message: string
  contentHtml?: string
  appearance: "default" | "warning" | "alert" | "none"
  startsAt?: string
  endsAt?: string
}

export function selectActiveNews(
  value: unknown,
  now: Date = new Date(),
): PlayerNewsItem[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item): PlayerNewsItem[] => {
    if (!isRecord(item)) return []
    if (
      typeof item.id !== "string" ||
      typeof item.title !== "string" ||
      typeof item.message !== "string"
    ) {
      return []
    }
    if (
      (item.startsAt !== undefined && typeof item.startsAt !== "string") ||
      (item.endsAt !== undefined && typeof item.endsAt !== "string")
    ) {
      return []
    }
    const startsAt =
      typeof item.startsAt === "string" ? item.startsAt : undefined
    const endsAt = typeof item.endsAt === "string" ? item.endsAt : undefined
    if ((startsAt === undefined) !== (endsAt === undefined)) return []
    if (
      startsAt &&
      endsAt &&
      (!Number.isFinite(Date.parse(startsAt)) ||
        !Number.isFinite(Date.parse(endsAt)) ||
        Date.parse(endsAt) <= Date.parse(startsAt) ||
        Date.parse(startsAt) > now.getTime() ||
        Date.parse(endsAt) <= now.getTime())
    ) {
      return []
    }
    const appearance =
      item.appearance === "warning" ||
      item.appearance === "alert" ||
      item.appearance === "none"
        ? item.appearance
        : "default"
    return [
      {
        id: item.id,
        title: item.title,
        message: item.message,
        ...(typeof item.contentHtml === "string"
          ? { contentHtml: item.contentHtml }
          : {}),
        appearance,
        ...(startsAt && endsAt ? { startsAt, endsAt } : {}),
      },
    ]
  })
}

export function selectActiveAnnouncements(value: unknown, now: Date) {
  if (!Array.isArray(value)) return []
  const priorityOrder = { urgent: 0, high: 1, normal: 2 }
  return value
    .filter((item): item is PlayerAnnouncement => {
      if (!isRecord(item)) return false
      return (
        typeof item.id === "string" &&
        typeof item.title === "string" &&
        typeof item.message === "string" &&
        (item.priority === "normal" ||
          item.priority === "high" ||
          item.priority === "urgent") &&
        typeof item.startsAt === "string" &&
        typeof item.endsAt === "string" &&
        Number.isFinite(Date.parse(item.startsAt)) &&
        Number.isFinite(Date.parse(item.endsAt)) &&
        Date.parse(item.endsAt) > Date.parse(item.startsAt) &&
        Date.parse(item.startsAt) <= now.getTime() &&
        Date.parse(item.endsAt) > now.getTime()
      )
    })
    .sort(
      (left, right) =>
        priorityOrder[left.priority] - priorityOrder[right.priority] ||
        Date.parse(left.startsAt) - Date.parse(right.startsAt) ||
        left.id.localeCompare(right.id),
    )
}

export function AnnouncementRegion({
  announcements,
  locale,
  t,
}: {
  announcements: PlayerAnnouncement[]
  locale: string
  t: Translate
}) {
  if (!announcements.length) return null
  const hasUrgent = announcements.some(
    (announcement) => announcement.priority === "urgent",
  )
  return (
    <aside
      className={`player-announcements${hasUrgent ? " has-urgent" : ""}`}
      aria-label={t("player.announcementsRegion")}
      aria-live={hasUrgent ? "assertive" : "polite"}
      role={hasUrgent ? "alert" : "status"}
    >
      {announcements.map((announcement) => (
        <article
          className={`player-announcement player-announcement--${announcement.priority}`}
          data-priority={announcement.priority}
          key={announcement.id}
        >
          <strong className="player-announcement__priority">
            {t(`player.announcementPriority.${announcement.priority}`)}
          </strong>
          <h2>{announcement.title} </h2>
          <p>{announcement.message}</p>
          <time dateTime={announcement.endsAt}>
            {t("player.announcementExpires")}{" "}
            {new Date(announcement.endsAt).toLocaleTimeString(locale, {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
        </article>
      ))}
    </aside>
  )
}

export function NewsRegion({
  news,
  t,
}: {
  news: PlayerNewsItem[]
  t: Translate
}) {
  if (!news.length) return null
  return (
    <section
      className="player-news"
      aria-label={t("player.newsRegion")}
      aria-live="polite"
    >
      {news.map((item) => (
        <article
          className={`player-news__item player-news__item--${item.appearance}`}
          key={item.id}
        >
          <h2>{item.title}</h2>
          {item.contentHtml ? (
            <div
              className="player-news__content"
              dangerouslySetInnerHTML={{ __html: item.contentHtml }}
            />
          ) : (
            <p className="player-news__content">{item.message}</p>
          )}
        </article>
      ))}
    </section>
  )
}

type WidgetType = "clock" | "date" | "text" | "calendar" | "media" | "weather" | "logo-banner" | "wayfinding"
type PlayerRecord = {
  id?: string
  occurrenceId?: string
  name?: string
  title?: string
  roomId?: string
  startsAt?: string
  endsAt?: string
  data?: Record<string, unknown>
}
type Widget = {
  id: string
  name: string
  type: WidgetType
  x: number
  y: number
  width: number
  height: number
  zIndex?: number
  flowOrder?: number
  columnSpan?: 3 | 4 | 6 | 12
  lowVision?: boolean
  hidden?: boolean
  config: Record<string, unknown>
}

export type PlayerBroadcastSettings = {
  defaultItemDurationSeconds: number
  heartbeatIntervalSeconds: number
  transitionEffect: "none" | "fade" | "slide" | "wipe" | "zoom"
  transitionDurationMs: number
}

export type PlayerDisplaySettings = {
  lowVision: boolean
  theme: "dark" | "light" | "institutional"
  logoBanner: boolean
}

export function normalizeScreenDisplaySettings(
  value: unknown,
): PlayerDisplaySettings {
  const screen = isRecord(value) ? value : {}
  const screenData = isRecord(screen.data) ? screen.data : screen
  const settings = isRecord(screenData.displaySettings)
    ? screenData.displaySettings
    : {}
  return {
    lowVision: settings.lowVision === true,
    theme:
      settings.theme === "light" || settings.theme === "institutional"
        ? settings.theme
        : "dark",
    logoBanner: settings.logoBanner === true,
  }
}

const defaultBroadcastSettings: PlayerBroadcastSettings = {
  defaultItemDurationSeconds: 30,
  heartbeatIntervalSeconds: 30,
  transitionEffect: "fade",
  transitionDurationMs: 500,
}

function readViewportSize() {
  if (typeof window === "undefined") return { width: 1920, height: 1080 }
  return {
    width: Math.max(1, window.innerWidth),
    height: Math.max(1, window.innerHeight),
  }
}

export function normalizeBroadcastSettings(
  value: unknown,
): PlayerBroadcastSettings {
  const settings = isRecord(value) ? value : {}
  return {
    defaultItemDurationSeconds: configuredNumber(
      settings.defaultItemDurationSeconds,
      defaultBroadcastSettings.defaultItemDurationSeconds,
      1,
      86_400,
    ),
    heartbeatIntervalSeconds: configuredNumber(
      settings.heartbeatIntervalSeconds,
      defaultBroadcastSettings.heartbeatIntervalSeconds,
      5,
      600,
    ),
    transitionEffect:
      settings.transitionEffect === "none" ||
      settings.transitionEffect === "slide" ||
      settings.transitionEffect === "wipe" ||
      settings.transitionEffect === "zoom"
        ? settings.transitionEffect
        : "fade",
    transitionDurationMs: configuredNumber(
      settings.transitionDurationMs,
      defaultBroadcastSettings.transitionDurationMs,
      0,
      10_000,
    ),
  }
}

export function contentReplacementLayout(
  value: unknown,
  locale: LocaleId = "fr-FR",
): PlayerRecord | null {
  if (!isRecord(value)) return null
  if (
    (value.sourceType !== "media" && value.sourceType !== "playlist") ||
    typeof value.sourceId !== "string" ||
    !value.sourceId ||
    typeof value.message !== "string" ||
    typeof value.publishedAt !== "string" ||
    !Number.isFinite(Date.parse(value.publishedAt))
  ) {
    return null
  }
  const messageLength = value.message.length
  const longMessage = messageLength > 80
  const compactMessage = messageLength > 40
  const messageHeight = longMessage ? 32 : 20
  const mediaTop = longMessage ? 36 : 27
  return {
    id: "published-content-replacement",
    name: "Message express",
    data: {
      resolution: { width: 1920, height: 1080 },
      background: "#0d1c33",
      widgets: [
        {
          id: "published-message",
          name: translate(locale, "player.messageWidget"),
          type: "text",
          x: 4,
          y: 4,
          width: 92,
          height: messageHeight,
          zIndex: 1,
          config: {
            text: value.message,
            fontSize: longMessage ? 24 : compactMessage ? 36 : 54,
            textAlign: "center",
            textColor: "#ffffff",
          },
        },
        {
          id: "published-media",
          name: translate(locale, "player.publishedMedia"),
          type: "media",
          x: 4,
          y: mediaTop,
          width: 92,
          height: 96 - mediaTop,
          zIndex: 0,
          config:
            value.sourceType === "playlist"
              ? { playlistId: value.sourceId }
              : { assetId: value.sourceId },
        },
      ],
    },
  }
}

const widgetTypes = new Set<WidgetType>([
  "clock",
  "date",
  "text",
  "calendar",
  "media",
  "weather",
  "logo-banner",
  "wayfinding",
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function widgetIsValid(value: unknown): value is Widget {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    widgetTypes.has(value.type as WidgetType) &&
    typeof value.x === "number" &&
    typeof value.y === "number" &&
    typeof value.width === "number" &&
    typeof value.height === "number" &&
    isRecord(value.config)
  )
}

function layoutData(layout: unknown): Record<string, unknown> | null {
  if (!isRecord(layout) || !isRecord(layout.data)) return null
  return layout.data
}

function isFullCanvasMediaCollection(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== 1) return false
  const widget = value[0]
  return (
    isRecord(widget) &&
    widget.type === "media" &&
    widget.x === 0 &&
    widget.y === 0 &&
    widget.width === 100 &&
    widget.height === 100 &&
    widget.locked === true &&
    widget.columnSpan === 12
  )
}

export function isMediaOnlyLayout(layout: unknown): boolean {
  const data = layoutData(layout)
  return Boolean(
    data?.screenComposition === "media-only" &&
      data.layoutMode === "flow" &&
      isFullCanvasMediaCollection(data.widgets) &&
      (data.landscapeWidgets === undefined ||
        isFullCanvasMediaCollection(data.landscapeWidgets)),
  )
}

export function effectiveDisplayTheme(
  settings: PlayerDisplaySettings,
  _layout: unknown,
): PlayerDisplaySettings["theme"] {
  return settings.theme
}

export function getLayoutWidgets(layout: unknown, landscape = false): Widget[] {
  const data = layoutData(layout)
  if (!data) return []
  const chosen =
    landscape && Array.isArray(data.landscapeWidgets)
      ? data.landscapeWidgets
      : data.widgets
  const flowMode = data.layoutMode === "flow"
  return Array.isArray(chosen)
    ? chosen
        .filter(widgetIsValid)
        .filter((widget) => widget.hidden !== true)
        .sort((left, right) =>
          flowMode
            ? (left.flowOrder ?? 0) - (right.flowOrder ?? 0)
            : (left.zIndex ?? 0) - (right.zIndex ?? 0),
        )
    : []
}

export function isCalendarOnlyLayout(layout: unknown): boolean {
  const viewport = readViewportSize()
  const widgets = getLayoutWidgets(layout, viewport.width >= viewport.height)
  return widgets.length === 1 && widgets[0]?.type === "calendar"
}

export function isLowVisionLayout(layout: unknown): boolean {
  return layoutData(layout)?.displayTemplate === "low-vision"
}

function mixedPlayerFlowRoles(widgets: Widget[]) {
  const configuredCompositions = new Set(
    widgets
      .map((widget) => widget.config.layoutComposition)
      .filter((value): value is string => typeof value === "string"),
  )
  const hasConfiguredSlots = widgets.every(
    (widget) =>
      typeof widget.config.layoutSlot === "string" &&
      widget.config.layoutSlot.length > 0,
  )
  if (configuredCompositions.size === 1 && hasConfiguredSlots) {
    const composition = [...configuredCompositions][0]
    return {
      name: composition,
      roles: new Map(
        widgets.map((widget) => [widget.id, String(widget.config.layoutSlot)]),
      ),
    }
  }

  const textWidgets = widgets.filter((widget) => widget.type === "text")
  const mediaCount = widgets.filter((widget) => widget.type === "media").length
  const clockCount = widgets.filter((widget) => widget.type === "clock").length
  const dateCount = widgets.filter((widget) => widget.type === "date").length
  const calendarCount = widgets.filter(
    (widget) => widget.type === "calendar",
  ).length
  const wayfindingCount = widgets.filter(
    (widget) => widget.type === "wayfinding",
  ).length

  if (
    wayfindingCount === 1 &&
    textWidgets.length === 1 &&
    clockCount === 1 &&
    dateCount === 1 &&
    widgets.length ===
      textWidgets.length + clockCount + dateCount + wayfindingCount
  ) {
    return {
      name: "wayfinding",
      roles: new Map(
        widgets.map((widget) => [
          widget.id,
          widget.type === "text"
            ? "headline"
            : widget.type === "wayfinding"
              ? "wayfinding"
              : widget.type,
        ]),
      ),
    }
  }

  if (widgets.length === 1 && widgets[0]?.type === "calendar") {
    if (widgets[0].config.displayMode === "dynamic-events") {
      return {
        name: "dynamic-events",
        roles: new Map([[widgets[0].id, "calendar"]]),
      }
    }
    return {
      name: "room-calendar",
      roles: new Map([[widgets[0].id, "calendar"]]),
    }
  }

  if (widgets.length === 1 && widgets[0]?.type === "wayfinding") {
    return {
      name: "wayfinding",
      roles: new Map([[widgets[0].id, "wayfinding"]]),
    }
  }

  if (
    textWidgets.length === 2 &&
    mediaCount === 1 &&
    clockCount === 1 &&
    dateCount === 1 &&
    widgets.find((widget) => widget.type === "media")?.y ===
      textWidgets[1]?.y &&
    widgets.length === textWidgets.length + mediaCount + clockCount + dateCount
  ) {
    return {
      name: "news-announcements",
      roles: new Map(
        widgets.map((widget) => [
          widget.id,
          widget.type === "media"
            ? "media"
            : widget.type === "text"
              ? widget === textWidgets[0]
                ? "headline"
                : "announcement"
              : widget.type,
        ]),
      ),
    }
  }

  if (
    widgets.length >= 3 &&
    widgets.length <= 6 &&
    textWidgets.length >= 1 &&
    textWidgets.length <= 2 &&
    clockCount === 1 &&
    dateCount === 1 &&
    mediaCount <= 1 &&
    widgets.filter((widget) => widget.type === "weather").length <= 1 &&
    widgets.length ===
      textWidgets.length +
        clockCount +
        dateCount +
        mediaCount +
        widgets.filter((widget) => widget.type === "weather").length
  ) {
    return {
      name: "welcome",
      roles: new Map(
        widgets.map((widget) => [
          widget.id,
          widget.type === "text"
            ? widget === textWidgets[0]
              ? "welcome"
              : "welcome-information"
            : widget.type,
        ]),
      ),
    }
  }

  if (widgets.length === 3 && textWidgets.length === 2 && mediaCount === 1) {
    return {
      name: "news-announcements",
      roles: new Map(
        widgets.map((widget) => [
          widget.id,
          widget.type === "media"
            ? "media"
            : widget === textWidgets[0]
              ? "headline"
              : "announcement",
        ]),
      ),
    }
  }

  const nextEventCalendar = widgets.find(
    (widget) =>
      widget.type === "calendar" && widget.config.displayMode === "next-event",
  )
  if (nextEventCalendar) {
    return {
      name: "next-event",
      roles: new Map(
        widgets.map((widget) => [
          widget.id,
          widget.type === "calendar"
            ? "calendar"
            : widget.type === "clock"
              ? "clock"
              : widget.type === "date"
                ? "date"
                : widget.type === "text"
                  ? "headline"
                  : widget.type,
        ]),
      ),
    }
  }

  const importantCalendar = widgets.find(
    (widget) =>
      widget.type === "calendar" &&
      widget.config.displayMode === "important-event",
  )
  if (importantCalendar) {
    return {
      name: "important-cancelled-event",
      roles: new Map(
        widgets.map((widget) => [
          widget.id,
          widget.type === "calendar"
            ? "calendar"
            : widget.type === "text"
              ? "headline"
              : widget.type === "clock" || widget.type === "date"
                ? widget.type
                : widget.type,
        ]),
      ),
    }
  }

  const exactCalendarInformationMedia =
    widgets.length === 6 &&
    textWidgets.length === 1 &&
    clockCount === 1 &&
    dateCount === 1 &&
    calendarCount === 1 &&
    wayfindingCount === 1 &&
    mediaCount === 1
  if (
    calendarCount === 1 &&
    textWidgets.length >= 1 &&
    !exactCalendarInformationMedia
  ) {
    const headline = textWidgets[0]
    const detailWidgets = textWidgets.slice(1)
    return {
      name: "today-schedule",
      roles: new Map(
        widgets.map((widget) => [
          widget.id,
          widget.type === "calendar"
            ? "calendar"
            : widget === headline
              ? "headline"
              : widget.type === "clock"
                ? "clock"
                : widget.type === "date"
                  ? "date"
                  : widget.type === "media"
                    ? "media"
                    : widget.type === "wayfinding"
                      ? "wayfinding"
                      : detailWidgets.includes(widget)
                        ? "announcement"
                        : widget.type,
        ]),
      ),
    }
  }

  const expectedTypes: WidgetType[] = [
    "text",
    "clock",
    "date",
    "calendar",
    "wayfinding",
    "media",
  ]
  if (
    widgets.length !== expectedTypes.length ||
    expectedTypes.some(
      (type) => widgets.filter((widget) => widget.type === type).length !== 1,
    )
  ) {
    return null
  }
  const calendar = widgets.find((widget) => widget.type === "calendar")
  if (calendar?.config.displayMode !== "room-schedule") return null

  return {
    name: "calendar-information-media",
    roles: new Map(
      widgets.map((widget) => [
        widget.id,
        widget.type === "text"
          ? "welcome"
          : widget.type === "calendar"
            ? "calendar"
            : widget.type,
      ]),
    ),
  }
}

function recordList(value: unknown): PlayerRecord[] {
  return Array.isArray(value)
    ? value.filter((item): item is PlayerRecord => isRecord(item))
    : []
}

function recordData(record: PlayerRecord): Record<string, unknown> {
  return isRecord(record.data) ? record.data : {}
}

function displayText(value: unknown) {
  return typeof value === "string" ? value : ""
}

function visibleText(value: unknown) {
  return displayText(value)
    .replace(
      /[\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}]/gu,
      "",
    )
    .trim()
}

function widgetIsEmpty(widget: Widget) {
  if (widget.type === "text") {
    const card = widget.config.card
    if (isRecord(card)) {
      return !["eyebrow", "title", "description"].some((part) =>
        visibleText(card[part]),
      )
    }
    return !visibleText(widget.config.text)
  }
  return widget.type === "wayfinding" && !visibleText(widget.config.roomId)
}

function configuredNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback
}

function safeBackground(value: unknown) {
  if (
    typeof value === "string" &&
    value.length <= 120 &&
    (/^#[\da-f]{3,8}$/i.test(value) ||
      /^(?:black|white|transparent|[a-z]+)$/i.test(value) ||
      /^(?:linear|radial)-gradient\([\w\s,#.%()-]+\)$/i.test(value))
  ) {
    return value
  }
  return "#0b1b2f"
}

function dateTime(value: Date, locale: string, timeZone?: string) {
  try {
    return new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      ...(timeZone ? { timeZone } : {}),
    }).format(value)
  } catch {
    return value.toLocaleTimeString("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
    })
  }
}

function ClockWidget({
  config,
  now,
}: {
  config: Record<string, unknown>
  now: Date
}) {
  const locale = typeof config.locale === "string" ? config.locale : "fr-FR"
  const timeZone = typeof config.timeZone === "string" ? config.timeZone : ""
  return (
    <time className="layout-clock">
      {dateTime(now, locale, timeZone || undefined)}
    </time>
  )
}

function DateWidget({
  config,
  now,
  fallbackLocale,
}: {
  config: Record<string, unknown>
  now: Date
  fallbackLocale: string
}) {
  const locale =
    typeof config.locale === "string" ? config.locale : fallbackLocale
  const timeZone =
    typeof config.timeZone === "string" ? config.timeZone : undefined
  const dateStyle =
    config.dateStyle === "long" ||
    config.dateStyle === "medium" ||
    config.dateStyle === "short"
      ? config.dateStyle
      : "full"
  let formatted: string
  try {
    formatted = new Intl.DateTimeFormat(locale, {
      dateStyle,
      ...(timeZone ? { timeZone } : {}),
    }).format(now)
  } catch {
    formatted = now.toLocaleDateString(fallbackLocale)
  }
  return <time className="layout-date">{formatted}</time>
}

export function DefaultWelcomeScreen({
  context,
  displaySettings,
  locale,
  now,
  t,
}: {
  context: unknown
  displaySettings: PlayerDisplaySettings
  locale: string
  now: Date
  t: Translate
}) {
  const [messageIndex, setMessageIndex] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(
      () => setMessageIndex((index) => (index + 1) % 15),
      60_000,
    )
    return () => window.clearInterval(timer)
  }, [])

  const runtimeContext = isRecord(context) ? context : {}
  const screen = isRecord(runtimeContext.screen) ? runtimeContext.screen : {}
  const screenData = recordData(screen)
  const weatherConfig = isRecord(screenData.weather)
    ? screenData.weather
    : { locationMode: "device" }

  return (
    <section
      className="player-default-welcome"
      data-display-theme={displaySettings.theme}
      aria-label={t("player.screenContent")}
    >
      <div className="player-default-welcome__information">
        <time
          className="player-default-welcome__date"
          dateTime={now.toISOString()}
        >
          {dateLabel(now, locale, undefined, "full")}
        </time>
        <time
          className="player-default-welcome__clock"
          dateTime={now.toISOString()}
        >
          {dateTime(now, locale)}
        </time>
        <WeatherWidget
          config={weatherConfig}
          context={context}
          locale={locale}
          t={t}
          previewMode={false}
          showUnavailableIcon
          lowVision={displaySettings.lowVision}
        />
      </div>
      <p
        key={messageIndex}
        className="player-default-welcome__message"
        aria-live="polite"
      >
        {t(`player.welcomeMessage${String(messageIndex + 1).padStart(2, "0")}`)}
      </p>
      {displaySettings.logoBanner ? (
        <LogoBannerTicker
          context={context}
          theme={displaySettings.theme}
          previewMode={false}
        />
      ) : null}
    </section>
  )
}

function TextWidget({
  config,
  name,
  previewMode,
  previewTextEdit,
  lowVision = false,
  t,
}: {
  config: Record<string, unknown>
  name: string
  previewMode: boolean
  previewTextEdit?: (key: string, value: string) => void
  lowVision?: boolean
  t: Translate
}) {
  const text = displayText(config.text)
  const card = isRecord(config.card) ? config.card : null
  const editableFields = Array.isArray(config.editableFields)
    ? config.editableFields.filter(
        (field): field is {
          key: string
          part: "eyebrow" | "title" | "description"
        } =>
          isRecord(field) &&
          typeof field.key === "string" &&
          (field.part === "eyebrow" ||
            field.part === "title" ||
            field.part === "description"),
      )
    : []
  if (card) {
    const eyebrow =
      displayText(card.eyebrow) ||
      (typeof card.eyebrowKey === "string" ? t(card.eyebrowKey) : "")
    const title =
      displayText(card.title) ||
      (typeof card.titleKey === "string" ? t(card.titleKey) : "")
    const description =
      displayText(card.description) ||
      (typeof card.descriptionKey === "string" ? t(card.descriptionKey) : "")
    if (
      !visibleText(eyebrow) &&
      !visibleText(title) &&
      !visibleText(description)
    ) {
      if (!previewMode) return null
      return (
        <div className="layout-text-card">
          {editableFields.map((field) => (
            <strong
              key={field.key}
              className={
                field.part === "eyebrow"
                  ? "layout-text-card__eyebrow"
                  : field.part === "description"
                    ? "layout-text-card__description"
                    : "layout-text-card__title"
              }
              contentEditable
              suppressContentEditableWarning
              onBlur={(event) =>
                previewTextEdit?.(
                  field.key,
                  event.currentTarget.textContent ?? "",
                )
              }
            />
          ))}
        </div>
      )
    }
    const fieldKey = (part: "eyebrow" | "title" | "description") =>
      editableFields.find((field) => field.part === part)?.key
    return (
      <div className="layout-text-card">
        {visibleText(eyebrow) ? (
          <span
            className="layout-text-card__eyebrow"
            contentEditable={previewMode ? true : undefined}
            suppressContentEditableWarning
            onBlur={(event) => {
              const key = fieldKey("eyebrow")
              if (previewTextEdit && key)
                previewTextEdit(key, event.currentTarget.textContent ?? "")
            }}
          >
            {eyebrow}
          </span>
        ) : null}
        {visibleText(title) ? (
          <strong
            className="layout-text-card__title"
            contentEditable={previewMode ? true : undefined}
            suppressContentEditableWarning
            onBlur={(event) => {
              const key = fieldKey("title")
              if (previewTextEdit && key)
                previewTextEdit(key, event.currentTarget.textContent ?? "")
            }}
          >
            {title}
          </strong>
        ) : null}
        {visibleText(description) ? (
          <p
            className="layout-text-card__description"
            contentEditable={previewMode ? true : undefined}
            suppressContentEditableWarning
            onBlur={(event) => {
              const key = fieldKey("description")
              if (previewTextEdit && key)
                previewTextEdit(key, event.currentTarget.textContent ?? "")
            }}
          >
            {description}
          </p>
        ) : null}
      </div>
    )
  }
  if (!visibleText(text)) {
    if (!previewMode) return null
    return (
      <div
        className="layout-text"
        aria-label={name}
        contentEditable
        suppressContentEditableWarning
        onBlur={(event) => {
          if (typeof config.editableBlockKey === "string") {
            previewTextEdit?.(
              config.editableBlockKey,
              event.currentTarget.textContent ?? "",
            )
          }
        }}
      />
    )
  }
  const fontSize =
    configuredNumber(config.fontSize, 24, 12, 96) * (lowVision ? 1.15 : 1)
  const align =
    config.textAlign === "center" || config.textAlign === "right"
      ? config.textAlign
      : "left"
  const color =
    typeof config.textColor === "string" &&
    /^#[\da-f]{3,8}$/i.test(config.textColor)
      ? config.textColor
      : undefined
  return (
    <div
      className="layout-text"
      aria-label={name}
      contentEditable={previewMode ? true : undefined}
      suppressContentEditableWarning
      onBlur={(event) => {
        if (previewTextEdit && typeof config.editableBlockKey === "string") {
          previewTextEdit(
            config.editableBlockKey,
            event.currentTarget.textContent ?? "",
          )
        }
      }}
      style={{
        fontSize: `clamp(12px, ${fontSize / 10}vw, ${fontSize}px)`,
        textAlign: align,
        color,
      }}
    >
      {text}
    </div>
  )
}

type CalendarMeeting = {
  id: string
  title: string
  description: string
  room: string
  roomNumber: string
  place: string
  startsAt: Date
  endsAt: Date
  cancelled: boolean
}

interface RoomScheduleSelection {
  dateKey: string | null
  meetings: CalendarMeeting[]
}

interface RoomScheduleGroups {
  started: CalendarMeeting[]
  upcoming: CalendarMeeting[]
}

interface LogoBannerAsset {
  assetId: string
  url: string
}

export function selectDynamicEventMeetings(
  meetings: CalendarMeeting[],
  now: Date,
): CalendarMeeting[] {
  return meetings
    .filter((meeting) => meeting.endsAt > now)
    .sort(
      (left, right) =>
        left.startsAt.getTime() - right.startsAt.getTime() ||
        left.id.localeCompare(right.id),
    )
}

export function selectInProgressDynamicEventMeetings(
  meetings: CalendarMeeting[],
  now: Date,
): CalendarMeeting[] {
  return selectDynamicEventMeetings(meetings, now).filter(
    (meeting) =>
      !meeting.cancelled && meeting.startsAt <= now && meeting.endsAt > now,
  )
}

export function getNextDynamicEventIndex(
  currentIndex: number,
  eventCount: number,
): number {
  return eventCount > 0 ? (Math.max(0, currentIndex) + 1) % eventCount : 0
}

export function selectRoomScheduleMeetings(
  meetings: CalendarMeeting[],
  now: Date,
  timeZone?: string,
): RoomScheduleSelection {
  const todayKey = dayKey(now, timeZone)
  const available = meetings.filter((meeting) => meeting.endsAt > now)
  const todayMeetings = available.filter(
    (meeting) =>
      dayKey(meeting.startsAt, timeZone) === todayKey ||
      (meeting.startsAt <= now && meeting.endsAt > now),
  )
  if (todayMeetings.length) {
    return { dateKey: todayKey, meetings: todayMeetings }
  }

  const nextDateKey = available
    .filter((meeting) => meeting.startsAt > now)
    .map((meeting) => dayKey(meeting.startsAt, timeZone))
    .filter((dateKey) => dateKey > todayKey)
    .sort()[0]
  return {
    dateKey: nextDateKey ?? null,
    meetings: nextDateKey
      ? available.filter(
          (meeting) => dayKey(meeting.startsAt, timeZone) === nextDateKey,
        )
      : [],
  }
}

export function groupRoomScheduleMeetings(
  meetings: CalendarMeeting[],
  now: Date,
): RoomScheduleGroups {
  return meetings.reduce(
    (groups, meeting) => {
      if (meeting.endsAt <= now) return groups
      if (
        !meeting.cancelled &&
        meeting.startsAt <= now &&
        meeting.endsAt > now
      ) {
        groups.started.push(meeting)
      } else {
        groups.upcoming.push(meeting)
      }
      return groups
    },
    { started: [] as CalendarMeeting[], upcoming: [] as CalendarMeeting[] },
  )
}

function formatDynamicEventCountdown(minutes: number): string {
  return minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)}H${String(minutes % 60).padStart(2, "0")}`
}

function calendarMeetings(context: unknown, now: Date): CalendarMeeting[] {
  if (!isRecord(context)) return []
  const rooms = new Map(
    recordList(context.rooms).map((room) => [room.id, room]),
  )
  return recordList(context.meetings)
    .map((meeting, index) => {
      const data = recordData(meeting)
      const startsAt = new Date(String(data.startsAt ?? meeting.startsAt ?? ""))
      const endsAt = new Date(String(data.endsAt ?? meeting.endsAt ?? ""))
      const title = displayText(data.title ?? meeting.name ?? meeting.title)
      if (
        !title ||
        Number.isNaN(startsAt.getTime()) ||
        Number.isNaN(endsAt.getTime()) ||
        (endsAt < now && data.status !== "cancelled")
      ) {
        return null
      }
      const room = rooms.get(
        typeof data.roomId === "string" ? data.roomId : meeting.roomId,
      )
      const roomData = room ? recordData(room) : {}
      const place = [
        displayText(roomData.floor) || displayText(data.floor),
        displayText(roomData.location) || displayText(data.location),
      ]
        .filter(
          (value, index, values) => value && values.indexOf(value) === index,
        )
        .join(" · ")
      return {
        id:
          displayText(meeting.occurrenceId) ||
          displayText(meeting.id) ||
          `${startsAt.toISOString()}-${index}`,
        title,
        description: displayText(data.description),
        room: displayText(room?.name) || displayText(data.roomName),
        roomNumber:
          displayText(roomData.number) || displayText(data.roomNumber),
        place,
        startsAt,
        endsAt,
        cancelled: data.status === "cancelled",
      } satisfies CalendarMeeting
    })
    .filter((meeting): meeting is CalendarMeeting => meeting !== null)
    .sort((left, right) => left.startsAt.getTime() - right.startsAt.getTime())
}

function AutoScrollMeetingGroup({
  group,
  label,
  children,
  animate,
  itemCount,
}: {
  group: "started" | "upcoming"
  label: string
  children: ReactNode
  animate: boolean
  itemCount: number
}) {
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const [scrollDistance, setScrollDistance] = useState(0)

  useLayoutEffect(() => {
    const viewport = viewportRef.current
    const track = trackRef.current
    if (!viewport || !track) return
    const measure = () =>
      setScrollDistance(
        getCalendarScrollDistance(track.scrollHeight, viewport.clientHeight),
      )
    measure()
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measure)
    observer?.observe(viewport)
    observer?.observe(track)
    window.addEventListener("resize", measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [])

  const durationSeconds = Math.max(14, scrollDistance / 30)
  const trackStyle = {
    "--room-group-scroll-distance": `${scrollDistance}px`,
    "--room-group-scroll-duration": `${durationSeconds}s`,
  } as CSSProperties
  const groupStyle = {
    "--room-calendar-group-weight": String(Math.max(1, itemCount)),
  } as CSSProperties

  return (
    <section
      className={`layout-calendar__group is-${group}`}
      data-room-schedule-group={group}
      data-room-schedule-scrolling={animate && scrollDistance > 0}
      style={groupStyle}
    >
      <h3>{label}</h3>
      <div className="layout-calendar__group-viewport" ref={viewportRef}>
        <div
          className={`layout-calendar__group-track${
            animate && scrollDistance > 0 ? " is-animated" : ""
          }`}
          ref={trackRef}
          style={trackStyle}
        >
          {children}
        </div>
      </div>
    </section>
  )
}

function CalendarWidget({
  config,
  context,
  now,
  activeLocale,
  t,
  standalone,
  lowVision,
  previewMode,
  hideInlineDateTime,
}: {
  config: Record<string, unknown>
  context: unknown
  now: Date
  activeLocale: string
  t: Translate
  standalone: boolean
  lowVision: boolean
  previewMode: boolean
  hideInlineDateTime: boolean
}) {
  const scheduleViewportRef = useRef<HTMLDivElement | null>(null)
  const [scheduleScrollDistance, setScheduleScrollDistance] = useState(0)
  const limit = configuredNumber(config.maxEvents, 8, 1, 50)
  const timeZone = typeof config.timeZone === "string" ? config.timeZone : ""
  const allMeetings = calendarMeetings(context, now)
  const roomSchedule = config.displayMode === "room-schedule"
  const dynamicEvents = config.displayMode === "dynamic-events"
  const dedicatedCalendar =
    standalone || config.layoutComposition === "room-calendar"
  const nextEvent = config.displayMode === "next-event"
  const importantEvent = config.displayMode === "important-event"
  const upcomingList = config.displayMode === "upcoming-list"
  const dynamicEventMeetings = dynamicEvents
    ? selectDynamicEventMeetings(allMeetings, now)
    : []
  const inProgressDynamicEventMeetings = dynamicEvents
    ? selectInProgressDynamicEventMeetings(dynamicEventMeetings, now)
    : []
  const inProgressDynamicEventIds = new Set(
    inProgressDynamicEventMeetings.map((meeting) => meeting.id),
  )
  const slidingDynamicEventMeetings = dynamicEventMeetings.filter(
    (meeting) => !inProgressDynamicEventIds.has(meeting.id),
  )
  const [dynamicEventIndex, setDynamicEventIndex] = useState(0)
  const roomScheduleSelection =
    roomSchedule && dedicatedCalendar
      ? selectRoomScheduleMeetings(allMeetings, now, timeZone || undefined)
      : null
  const selectedMeetings = (
    roomSchedule
      ? dedicatedCalendar
        ? (roomScheduleSelection?.meetings ?? [])
        : allMeetings.filter(
            (meeting) =>
              dayKey(meeting.startsAt, timeZone || undefined) ===
              dayKey(now, timeZone || undefined),
          )
      : allMeetings
  )
  const meetings = selectedMeetings.slice(0, limit)

  useEffect(() => {
    if (
      !dynamicEvents ||
      previewMode ||
      slidingDynamicEventMeetings.length < 2
    ) {
      return
    }
    const intervalId = window.setInterval(() => {
      setDynamicEventIndex((currentIndex) =>
        getNextDynamicEventIndex(
          currentIndex,
          slidingDynamicEventMeetings.length,
        ),
      )
    }, 15_000)
    return () => window.clearInterval(intervalId)
  }, [dynamicEvents, previewMode, slidingDynamicEventMeetings.length])

  useEffect(() => {
    if (!roomSchedule || dedicatedCalendar) {
      setScheduleScrollDistance(0)
      return
    }
    const viewport = scheduleViewportRef.current
    if (!viewport) return
    const track = viewport.querySelector<HTMLElement>(".layout-calendar__track")
    if (!track) return
    const measure = () => {
      const distance = getCalendarScrollDistance(
        track.scrollHeight,
        viewport.clientHeight,
      )
      setScheduleScrollDistance(distance)
    }
    measure()
    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null
    resizeObserver?.observe(viewport)
    resizeObserver?.observe(track)
    window.addEventListener("resize", measure)
    return () => {
      resizeObserver?.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [roomSchedule, dedicatedCalendar, meetings.length])
  if (dynamicEvents) {
    const weatherConfig = isRecord(config.weather)
      ? config.weather
      : { ...config, locationMode: config.locationMode ?? "device" }
    const runtimeContext = isRecord(context) ? context : {}
    const runtimeScreen = isRecord(runtimeContext.screen)
      ? runtimeContext.screen
      : {}
    const runtimeScreenData = isRecord(runtimeScreen.data)
      ? runtimeScreen.data
      : {}
    const screenRoom = recordList(runtimeContext.rooms).find(
      (room) => room.id === runtimeScreenData.roomId,
    )
    const screenRoomData = screenRoom ? recordData(screenRoom) : {}
    const locationName =
      displayText(runtimeContext.locationName) || displayText(screenRoom?.name)
    const locationDetail =
      displayText(runtimeContext.locationDetail) ||
      displayText(screenRoomData.location) ||
      displayText(screenRoomData.floor)
    const loading = runtimeContext.meetingsLoading === true
    const unavailable = runtimeContext.meetingsUnavailable === true
    const event =
      slidingDynamicEventMeetings.length > 0
        ? slidingDynamicEventMeetings[
            dynamicEventIndex % slidingDynamicEventMeetings.length
          ]
        : undefined
    const eventRoom = event
      ? [event.room, event.roomNumber ? `· ${event.roomNumber}` : ""]
          .filter(Boolean)
          .join(" ")
      : ""
    const eventDate = event
      ? dateLabel(event.startsAt, activeLocale, timeZone || undefined, "full")
      : ""
    const eventStart = event
      ? dateTime(event.startsAt, activeLocale, timeZone || undefined)
      : ""
    const eventEnd = event
      ? dateTime(event.endsAt, activeLocale, timeZone || undefined)
      : ""
    const nextMeetings = event
      ? dynamicEventMeetings
          .filter(
            (meeting) =>
              !meeting.cancelled &&
              meeting.id !== event.id &&
              meeting.endsAt > now,
          )
          .filter((meeting) =>
            event.cancelled
              ? meeting.startsAt >= now
              : meeting.startsAt >= event.endsAt,
          )
          .slice(0, 2)
      : []
    const focusTimeLabel = event
      ? event.cancelled
        ? ""
        : event.startsAt <= now
          ? t("player.dynamicEvent.inProgress", { time: eventEnd })
          : dayKey(event.startsAt, timeZone || undefined) ===
              dayKey(now, timeZone || undefined)
            ? t("player.dynamicEvent.inMinutesToday", {
                duration: formatDynamicEventCountdown(
                  Math.max(
                    1,
                    Math.ceil(
                      (event.startsAt.getTime() - now.getTime()) / 60_000,
                    ),
                  ),
                ),
              })
            : t("player.dynamicEvent.upcomingOn", { date: eventDate })
      : ""

    return (
      <section
        className={`layout-calendar layout-calendar--dynamic-events${
          event?.cancelled ? " is-cancelled" : ""
        }`}
        aria-label={t(
          event
            ? event.cancelled
              ? "player.dynamicEvent.importantTitle"
              : "player.dynamicEvent.focusTitle"
            : inProgressDynamicEventMeetings.length > 0
              ? "player.dynamicEvent.currentTitle"
              : "player.dynamicEvent.emptyTitle",
        )}
        data-event-status={
          event
            ? event.cancelled
              ? "cancelled"
              : event.startsAt <= now && event.endsAt > now
                ? "started"
                : "upcoming"
            : undefined
        }
      >
        <header className="layout-calendar__dynamic-header">
          <div className="layout-calendar__dynamic-identity-row">
            <div className="layout-calendar__dynamic-identity">
              {locationName ? <strong>{locationName}</strong> : null}
              {locationDetail ? <span>{locationDetail}</span> : null}
            </div>
          </div>
          <div className="layout-calendar__dynamic-title-row">
            <h1>
              {event
                ? event.cancelled
                  ? t("player.dynamicEvent.importantTitle")
                  : t("player.dynamicEvent.focusTitle")
                : t(
                    inProgressDynamicEventMeetings.length > 0
                      ? "player.dynamicEvent.currentTitle"
                      : "player.dynamicEvent.emptyTitle",
                  )}
            </h1>
            <div className="layout-calendar__dynamic-meta">
              <div className="layout-calendar__dynamic-datetime">
                <time dateTime={now.toISOString()}>
                  {dateLabel(now, activeLocale, timeZone || undefined, "full")}
                </time>
                <time dateTime={now.toISOString()}>
                  {dateTime(now, activeLocale, timeZone || undefined)}
                </time>
              </div>
              <WeatherWidget
                config={weatherConfig}
                context={context}
                locale={activeLocale}
                t={t}
                previewMode={previewMode}
                unavailableLabelKey="player.weatherUnavailable"
                showUnavailableIcon
                lowVision={lowVision}
              />
            </div>
          </div>
        </header>
        {inProgressDynamicEventMeetings.length > 0 ? (
          <section
            className="layout-calendar__dynamic-current"
            aria-label={t("player.dynamicEvent.currentTitle")}
            aria-live="polite"
            aria-relevant="additions removals"
          >
            <h2>{t("player.dynamicEvent.currentTitle")}</h2>
            <ul>
              {inProgressDynamicEventMeetings.map((meeting) => (
                <li key={meeting.id} data-event-status="started">
                  <time dateTime={meeting.startsAt.toISOString()}>
                    {dateTime(
                      meeting.startsAt,
                      activeLocale,
                      timeZone || undefined,
                    )}
                  </time>
                  <span aria-hidden="true">–</span>
                  <time dateTime={meeting.endsAt.toISOString()}>
                    {dateTime(
                      meeting.endsAt,
                      activeLocale,
                      timeZone || undefined,
                    )}
                  </time>
                  <strong>{meeting.title}</strong>
                  {[meeting.room, meeting.roomNumber, meeting.place]
                    .filter(Boolean)
                    .join(" · ") ? (
                    <span>
                      {[meeting.room, meeting.roomNumber, meeting.place]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {loading ? (
          <p className="layout-calendar__dynamic-state" role="status">
            {t("player.roomCalendarLoading")}
          </p>
        ) : unavailable ? (
          <p className="layout-calendar__dynamic-state" role="status">
            {t("player.roomCalendarUnavailable")}
          </p>
        ) : event ? (
          <div
            className="layout-calendar__dynamic-content"
            key={event.id}
            aria-live="polite"
            aria-atomic="true"
          >
            <article
              className={`layout-calendar__dynamic-feature${
                event.cancelled ? " is-cancelled" : ""
              }`}
            >
              <div className="layout-calendar__dynamic-feature-main">
                <span className="layout-calendar__dynamic-eyebrow">
                  {event.cancelled
                    ? t("player.dynamicEvent.importantEyebrow")
                    : focusTimeLabel}
                </span>
                {event.cancelled ? (
                  <p className="layout-calendar__dynamic-cancelled-title">
                    {t("player.dynamicEvent.cancelledTitle")}
                  </p>
                ) : (
                  <time
                    className="layout-calendar__dynamic-feature-time"
                    dateTime={event.startsAt.toISOString()}
                  >
                    {eventStart}
                  </time>
                )}
                <h2>{event.title}</h2>
                {event.cancelled ? (
                  <p className="layout-calendar__dynamic-cancelled-details">
                    {[
                      eventDate,
                      `${eventStart} – ${eventEnd}`,
                      eventRoom,
                      event.place,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ) : null}
                {event.description ? (
                  <p className="layout-calendar__dynamic-description">
                    {event.description}
                  </p>
                ) : null}
                {!event.cancelled ? (
                  <time
                    className="layout-calendar__dynamic-feature-date"
                    dateTime={event.startsAt.toISOString()}
                  >
                    {eventDate}
                  </time>
                ) : null}
              </div>
            </article>
            <aside className="layout-calendar__dynamic-support">
              {event.cancelled ? (
                <section className="layout-calendar__dynamic-support-card layout-calendar__dynamic-help">
                  <span className="layout-calendar__dynamic-support-eyebrow">
                    {t("player.dynamicEvent.helpEyebrow")}
                  </span>
                  <h2>{t("player.dynamicEvent.helpTitle")}</h2>
                  <p>{t("player.dynamicEvent.helpText")}</p>
                </section>
              ) : (
                <section className="layout-calendar__dynamic-support-card layout-calendar__dynamic-practical">
                  <h2>{t("player.dynamicEvent.practicalTitle")}</h2>
                  <div className="layout-calendar__dynamic-practical-grid">
                    {eventRoom || event.place ? (
                      <div>
                        <span>{t("player.dynamicEvent.where")}</span>
                        {eventRoom ? <strong>{eventRoom}</strong> : null}
                        {event.place ? <p>{event.place}</p> : null}
                      </div>
                    ) : null}
                    <div>
                      <span>{t("player.dynamicEvent.when")}</span>
                      <strong>
                        {eventStart} – {eventEnd}
                      </strong>
                      <p>{eventDate}</p>
                    </div>
                  </div>
                </section>
              )}
              <section className="layout-calendar__dynamic-support-card layout-calendar__dynamic-next">
                {event.cancelled ? (
                  <h2>{t("player.dynamicEvent.continuesTitle")}</h2>
                ) : (
                  <>
                    <span className="layout-calendar__dynamic-support-eyebrow">
                      {t("player.dynamicEvent.afterEyebrow")}
                    </span>
                    <h2>{t("player.dynamicEvent.afterTitle")}</h2>
                  </>
                )}
                {nextMeetings.length ? (
                  <ul>
                    {nextMeetings.map((meeting) => (
                      <li key={meeting.id}>
                        <strong>
                          {dateTime(
                            meeting.startsAt,
                            activeLocale,
                            timeZone || undefined,
                          )}
                          {" · "}
                          {meeting.title}
                        </strong>
                        {[meeting.room, meeting.roomNumber, meeting.place]
                          .filter(Boolean)
                          .join(" · ") ? (
                          <span>
                            {[meeting.room, meeting.roomNumber, meeting.place]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>{t("player.dynamicEvent.noOtherEvents")}</p>
                )}
              </section>
            </aside>
          </div>
        ) : inProgressDynamicEventMeetings.length > 0 ? null : (
          <p className="layout-calendar__dynamic-state" role="status">
            {t("player.calendarEmpty")}
          </p>
        )}
      </section>
    )
  }
  if (nextEvent) {
    const upcoming =
      allMeetings.find(
        (meeting) =>
          !meeting.cancelled && meeting.endsAt > now && meeting.startsAt >= now,
      ) ??
      allMeetings.find((meeting) => !meeting.cancelled && meeting.endsAt > now)
    if (!upcoming) {
      return (
        <section
          className="layout-calendar layout-calendar--next-event"
          aria-label={t("player.roomCalendarTitle")}
        >
          <p className="layout-calendar__empty" role="status">
            {t("player.calendarEmpty")}
          </p>
        </section>
      )
    }
    if (upcomingList) {
      const upcoming = allMeetings
        .filter((meeting) => meeting.cancelled || meeting.endsAt > now)
        .slice(0, limit)
      return (
        <section
          className="layout-calendar layout-calendar--upcoming-list"
          aria-label={t("player.upcomingEvents")}
        >
          <h2>{t("player.upcomingEvents")}</h2>
          {upcoming.length ? (
            <ul>
              {upcoming.map((meeting) => (
                <li
                  className={meeting.cancelled ? "is-cancelled" : undefined}
                  key={meeting.id}
                >
                  <time dateTime={meeting.startsAt.toISOString()}>
                    {dateTime(
                      meeting.startsAt,
                      activeLocale,
                      timeZone || undefined,
                    )}
                  </time>
                  <div>
                    <strong>{meeting.title}</strong>
                    <span>
                      {[
                        meeting.room,
                        meeting.roomNumber ? `· ${meeting.roomNumber}` : "",
                        meeting.place,
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    </span>
                    {meeting.cancelled ? (
                      <span className="layout-calendar__status">
                        {t("player.roomCalendarState.cancelled")}
                      </span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="layout-calendar__empty">
              {t("player.calendarEmpty")}
            </p>
          )}
        </section>
      )
    }
    const formattedDate = dateLabel(
      upcoming.startsAt,
      activeLocale,
      timeZone || undefined,
      "full",
    )
    const upcomingDate = `${formattedDate
      .charAt(0)
      .toLocaleUpperCase(activeLocale)}${formattedDate.slice(1)}`
    return (
      <section
        className="layout-calendar layout-calendar--next-event"
        aria-label={t("player.roomCalendarTitle")}
      >
        <header className="layout-calendar__next-label">
          {t("player.roomCalendarToday")}
        </header>
        <div className="layout-calendar__next-main">
          <time dateTime={upcoming.startsAt.toISOString()}>
            {dateTime(upcoming.startsAt, activeLocale, timeZone || undefined)}
          </time>
          <strong>{upcoming.title}</strong>
          {upcoming.room ? (
            <span>
              {[
                upcoming.room,
                upcoming.roomNumber ? `· ${upcoming.roomNumber}` : "",
                upcoming.place,
              ]
                .filter(Boolean)
                .join(" ")}
            </span>
          ) : null}
          {upcoming.description ? (
            <span className="layout-calendar__next-description">
              {upcoming.description}
            </span>
          ) : null}
          <span className="layout-calendar__next-date">{upcomingDate}</span>
        </div>
        <footer className="layout-calendar__next-footer">
          <span>
            {dateTime(upcoming.startsAt, activeLocale, timeZone || undefined)} –{" "}
            {dateTime(upcoming.endsAt, activeLocale, timeZone || undefined)}
          </span>
          <strong>
            {upcoming.startsAt <= now
              ? t("player.roomCalendarState.started")
              : t("player.roomCalendarState.upcoming")}
          </strong>
        </footer>
      </section>
    )
  }
  if (importantEvent) {
    const important =
      allMeetings.find((meeting) => meeting.cancelled) ??
      allMeetings.find(
        (meeting) => meeting.startsAt <= now && meeting.endsAt > now,
      ) ??
      allMeetings[0]
    if (!important) {
      return (
        <section
          className="layout-calendar layout-calendar--important-event"
          aria-label={t("player.roomCalendarTitle")}
        >
          <p className="layout-calendar__empty" role="status">
            {t("player.calendarEmpty")}
          </p>
        </section>
      )
    }
    return (
      <section
        className={`layout-calendar layout-calendar--important-event${
          important.cancelled ? " is-cancelled" : ""
        }`}
        aria-label={t("player.roomCalendarTitle")}
      >
        <span className="layout-calendar__important-label">
          {important.cancelled
            ? t("player.roomCalendarState.cancelled")
            : t("player.roomCalendarTitle")}
        </span>
        <strong className="layout-calendar__important-title">
          {important.title}
        </strong>
        {important.room ? (
          <span className="layout-calendar__important-room">
            {[
              important.room,
              important.roomNumber ? `· ${important.roomNumber}` : "",
              important.place,
            ]
              .filter(Boolean)
              .join(" ")}
          </span>
        ) : null}
        <time dateTime={important.startsAt.toISOString()}>
          {dateTime(important.startsAt, activeLocale, timeZone || undefined)} –{" "}
          {dateTime(important.endsAt, activeLocale, timeZone || undefined)}
        </time>
      </section>
    )
  }
  if (roomSchedule) {
    const roomScheduleGroups = groupRoomScheduleMeetings(meetings, now)
    const activeCount = roomScheduleGroups.started.length
    const formattedDate = dateLabel(
      now,
      activeLocale,
      timeZone || undefined,
      "full",
    )
    const capitalizedDate = `${formattedDate
      .charAt(0)
      .toLocaleUpperCase(activeLocale)}${formattedDate.slice(1)}`
    const hasScheduleDay =
      !dedicatedCalendar || roomScheduleSelection?.dateKey !== null
    const formattedTime = dateTime(now, activeLocale, timeZone || undefined)
    const loading = isRecord(context) && context.meetingsLoading === true
    const unavailable =
      isRecord(context) && context.meetingsUnavailable === true
    const runtimeContext = isRecord(context) ? context : {}
    const screen = isRecord(runtimeContext.screen) ? runtimeContext.screen : {}
    const screenData = isRecord(screen.data) ? screen.data : {}
    const screenRoom = recordList(runtimeContext.rooms).find(
      (room) => room.id === screenData.roomId,
    )
    const screenRoomData = screenRoom ? recordData(screenRoom) : {}
    const locationName =
      displayText(runtimeContext.locationName) || displayText(screenRoom?.name)
    const locationDetail =
      displayText(runtimeContext.locationDetail) ||
      displayText(screenRoomData.location) ||
      displayText(screenRoomData.floor)
    const calendarLocation = [locationName, locationDetail]
      .filter(Boolean)
      .join(" · ")
    const meetingStatus = (meeting: CalendarMeeting) =>
      meeting.cancelled
        ? "cancelled"
        : meeting.startsAt <= now && meeting.endsAt > now
          ? "started"
          : meeting.startsAt > now &&
              meeting.startsAt.getTime() - now.getTime() <= 15 * 60_000
            ? "soon"
            : "upcoming"
    const statusIcon = (status: ReturnType<typeof meetingStatus>) =>
      status === "cancelled"
        ? cancelledStatusIcon
        : status === "started"
          ? playingStatusIcon
          : status === "soon"
            ? upcomingStatusIcon
            : upcomingMutedStatusIcon
    const renderMeetingGroup = (
      group: "started" | "upcoming",
      groupMeetings: CalendarMeeting[],
    ) => {
      if (!groupMeetings.length) return null
      const labelKey =
        group === "started"
          ? groupMeetings.length === 1
            ? "player.roomCalendarActiveGroupOne"
            : "player.roomCalendarActiveGroup"
          : groupMeetings.length === 1
            ? "player.roomCalendarUpcomingGroupOne"
            : "player.roomCalendarUpcomingGroup"
      return (
        <AutoScrollMeetingGroup
          group={group}
          label={t(labelKey, { count: groupMeetings.length })}
          animate={!previewMode}
          itemCount={groupMeetings.length}
        >
          {groupMeetings.map(renderMeeting)}
        </AutoScrollMeetingGroup>
      )
    }
    const renderMeeting = (meeting: CalendarMeeting) => {
      const status = meetingStatus(meeting)
      const rowClassName = `layout-calendar__room-meeting is-${status}`
      const roomName = (
        <strong>
          {meeting.room}
          {meeting.roomNumber ? ` · ${meeting.roomNumber}` : ""}
        </strong>
      )
      const eventDate = dateLabel(
        meeting.startsAt,
        activeLocale,
        timeZone || undefined,
      )
      const startTime = dateTime(
        meeting.startsAt,
        activeLocale,
        timeZone || undefined,
      )
      const endTime = dateTime(
        meeting.endsAt,
        activeLocale,
        timeZone || undefined,
      )
      const statusContent = (
        <>
          <img src={statusIcon(status)} alt="" />
          {t(`player.roomCalendarState.${status}`)}
        </>
      )

      const eventDateCell = (
        <span className="layout-calendar__event-date">
          <span className="layout-calendar__field-label">
            {t("player.roomCalendarDate")}
          </span>
          {eventDate}
        </span>
      )
      const startHourCell = (
        <span
          className="layout-calendar__hour is-start"
          aria-label={`${t("player.roomCalendarStart")} ${startTime}`}
        >
          <span className="layout-calendar__field-label">
            {t("player.roomCalendarStart")}
          </span>
          <time dateTime={meeting.startsAt.toISOString()}>{startTime}</time>
        </span>
      )
      const endHourCell = (
        <span
          className="layout-calendar__hour is-end"
          aria-label={`${t("player.roomCalendarEnd")} ${endTime}`}
        >
          <span className="layout-calendar__field-label">
            {t("player.roomCalendarEnd")}
          </span>
          <time dateTime={meeting.endsAt.toISOString()}>{endTime}</time>
        </span>
      )

      if (dedicatedCalendar && lowVision) {
        return (
          <article className={rowClassName} key={meeting.id}>
            <div className="layout-calendar__room">
              {roomName}
              {meeting.place ? (
                <span className="layout-calendar__place">{meeting.place}</span>
              ) : null}
            </div>
            <div className="layout-calendar__event">
              <strong>{meeting.title}</strong>
              {eventDateCell}
            </div>
            <div
              className="layout-calendar__hours"
              aria-label={`${t("player.roomCalendarStart")} ${startTime}, ${t(
                "player.roomCalendarEnd",
              )} ${endTime}`}
            >
              <time dateTime={meeting.startsAt.toISOString()}>{startTime}</time>
              <span aria-hidden="true">→</span>
              <time dateTime={meeting.endsAt.toISOString()}>{endTime}</time>
            </div>
            <span className="layout-calendar__status">{statusContent}</span>
          </article>
        )
      }

      if (dedicatedCalendar) {
        return (
          <article className={rowClassName} key={meeting.id}>
            <div className="layout-calendar__room">{roomName}</div>
            <span className="layout-calendar__place">{meeting.place}</span>
            <div className="layout-calendar__event">
              <strong>{meeting.title}</strong>
            </div>
            {eventDateCell}
            {startHourCell}
            {endHourCell}
            <span className="layout-calendar__status">{statusContent}</span>
          </article>
        )
      }

      return (
        <article className={rowClassName} key={meeting.id}>
          <div className="layout-calendar__event">
            <strong>{meeting.title}</strong>
          </div>
          <div className="layout-calendar__room">
            {roomName}
            {meeting.place ? (
              <span className="layout-calendar__place">{meeting.place}</span>
            ) : null}
          </div>
          {eventDateCell}
          <div
            className="layout-calendar__hours"
            aria-label={`${t("player.roomCalendarStart")} ${startTime}, ${t(
              "player.roomCalendarEnd",
            )} ${endTime}`}
          >
            <time dateTime={meeting.startsAt.toISOString()}>{startTime}</time>
            <span aria-hidden="true">→</span>
            <time dateTime={meeting.endsAt.toISOString()}>{endTime}</time>
          </div>
          <span className="layout-calendar__status">{statusContent}</span>
        </article>
      )
    }

    return (
      <section
        className={`layout-calendar layout-calendar--room-schedule${
          dedicatedCalendar ? " is-dedicated" : ""
        }${lowVision ? " is-low-vision" : ""}`}
        aria-label={t("player.roomCalendarTitle")}
      >
        {dedicatedCalendar ? (
          <div
            className={`layout-calendar__identity${
              lowVision ? " is-low-vision" : ""
            }`}
          >
            {calendarLocation ? (
              <strong className="layout-calendar__identity-location">
                {calendarLocation}
              </strong>
            ) : null}
          </div>
        ) : null}
        <header
          className={`layout-calendar__header${
            dedicatedCalendar ? " is-dedicated" : ""
          }${lowVision ? " is-low-vision" : ""}`}
        >
          <div className="layout-calendar__heading">
            <h2>{t("player.roomCalendarTitle")}</h2>
            {!lowVision &&
            (dedicatedCalendar || displayText(config.subtitle)) ? (
              <p>
                {displayText(config.subtitle) ||
                  (dedicatedCalendar ? t("player.roomCalendarSubtitle") : "")}
              </p>
            ) : null}
            {!dedicatedCalendar && !hideInlineDateTime ? (
              <time dateTime={now.toISOString()}>{formattedDate}</time>
            ) : null}
          </div>
          {dedicatedCalendar ? (
            <div className="layout-calendar__clock-weather">
              <div className="layout-calendar__datetime">
                <time
                  className="layout-calendar__clock"
                  dateTime={now.toISOString()}
                >
                  {formattedTime}
                </time>
                <time
                  className="layout-calendar__date"
                  dateTime={now.toISOString()}
                >
                  {lowVision
                    ? `${formattedDate.charAt(0).toLocaleUpperCase(activeLocale)}${formattedDate.slice(1)}`
                    : capitalizedDate}
                </time>
              </div>
              <WeatherWidget
                config={isRecord(config.weather) ? config.weather : config}
                context={context}
                locale={activeLocale}
                t={t}
                previewMode={previewMode}
                unavailableLabelKey="player.weatherUnavailable"
                showUnavailableIcon
                lowVision={lowVision}
              />
            </div>
          ) : !hideInlineDateTime ? (
            <time
              className="layout-calendar__clock"
              dateTime={now.toISOString()}
            >
              {formattedTime}
            </time>
          ) : null}
        </header>
        <div className="layout-calendar__card">
          {hasScheduleDay ? (
            <div className="layout-calendar__summary">
              <strong>{t("player.roomCalendarToday")}</strong>
              {!loading && !unavailable ? (
                <span>
                  {t("player.roomCalendarCount", { count: meetings.length })}
                  {" · "}
                  {t("player.roomCalendarInProgress", { count: activeCount })}
                </span>
              ) : null}
            </div>
          ) : null}
          {loading ? (
            <p className="layout-calendar__empty" role="status">
              {t("player.roomCalendarLoading")}
            </p>
          ) : unavailable ? (
            <p className="layout-calendar__empty" role="status">
              {t("player.roomCalendarUnavailable")}
            </p>
          ) : meetings.length ? (
            dedicatedCalendar ? (
              <div
                className="layout-calendar__pinned-groups"
                data-room-schedule-pinned="true"
                aria-label={t("player.roomCalendarTitle")}
                tabIndex={0}
              >
                {renderMeetingGroup("started", roomScheduleGroups.started)}
                {renderMeetingGroup("upcoming", roomScheduleGroups.upcoming)}
              </div>
            ) : (
              <div
                ref={scheduleViewportRef}
                className="layout-calendar__schedule"
                aria-label={t("player.roomCalendarTitle")}
                tabIndex={0}
                style={
                  {
                    "--meeting-scroll-distance": `${scheduleScrollDistance}px`,
                  } as CSSProperties
                }
              >
                <div
                  className={`layout-calendar__track${
                    scheduleScrollDistance > 0 ? " is-animated" : ""
                  }`}
                >
                  {meetings.map(renderMeeting)}
                </div>
              </div>
            )
          ) : (
            <p className="layout-calendar__empty" role="status">
              {dedicatedCalendar && roomScheduleSelection?.dateKey === null
                ? t("player.roomCalendarNoUpcomingDay")
                : t("player.roomCalendarEmpty")}
            </p>
          )}
          {dedicatedCalendar && !loading && !unavailable && meetings.length ? (
            <footer className="layout-calendar__card-note">
              {t("player.roomCalendarNote", { time: formattedTime })}
            </footer>
          ) : null}
        </div>
        {dedicatedCalendar ? (
          <footer className="layout-calendar__screen-footer">
            <span>
              {calendarLocation ? (
                <>
                  <img src={arrowUpRightIcon} width="16" height="16" alt="" />
                  {calendarLocation}
                </>
              ) : null}
            </span>
          </footer>
        ) : null}
      </section>
    )
  }

  return (
    <div className="layout-calendar">
      {meetings.length ? (
        meetings.map((meeting) => (
          <article
            className={`layout-calendar__meeting${
              meeting.cancelled ? " is-cancelled" : ""
            }`}
            key={meeting.id}
          >
            <time>
              {dateTime(meeting.startsAt, activeLocale, timeZone || undefined)}
              {" – "}
              {dateTime(meeting.endsAt, activeLocale, timeZone || undefined)}
            </time>
            <strong className={meeting.cancelled ? "is-cancelled" : undefined}>
              {meeting.title}
            </strong>
            {meeting.cancelled ? (
              <span className="layout-calendar__status">
                {t("player.roomCalendarState.cancelled")}
              </span>
            ) : null}
            {meeting.room ? <span>{meeting.room}</span> : null}
            {meeting.place ? <span>{meeting.place}</span> : null}
          </article>
        ))
      ) : (
        <p className="layout-calendar__empty">{t("player.calendarEmpty")}</p>
      )}
    </div>
  )
}

function dayKey(value: Date, timeZone?: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      ...(timeZone ? { timeZone } : {}),
    }).format(value)
  } catch {
    return value.toLocaleDateString("en-CA")
  }
}

function dateLabel(
  value: Date,
  locale: string,
  timeZone?: string,
  dateStyle: Intl.DateTimeFormatOptions["dateStyle"] = "short",
) {
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle,
      ...(timeZone ? { timeZone } : {}),
    }).format(value)
  } catch {
    return value.toLocaleDateString(locale)
  }
}

function playlistItems(context: unknown, playlistId: unknown) {
  if (typeof playlistId !== "string" || !isRecord(context)) return []
  const playlist = recordList(context.playlists).find(
    (item) => item.id === playlistId,
  )
  const items = recordData(playlist ?? {}).items
  return Array.isArray(items)
    ? items
        .filter(
          (item): item is Record<string, unknown> =>
            isRecord(item) &&
            (typeof item.url === "string" || typeof item.assetId === "string"),
        )
        .sort(
          (left, right) => Number(left.order ?? 0) - Number(right.order ?? 0),
        )
    : []
}

function MediaWidget({
  config,
  context,
  name,
  playback,
  t,
  previewMode = false,
  previewMediaLabel,
  previewTextEdit,
}: {
  config: Record<string, unknown>
  context: unknown
  name: string
  playback: PlayerBroadcastSettings
  t: Translate
  previewMode?: boolean
  previewMediaLabel?: string
  previewTextEdit?: (key: string, value: string) => void
}) {
  const items = useMemo<Record<string, unknown>[]>(
    () =>
      typeof config.url === "string"
        ? [{ url: config.url, order: 0 }]
        : typeof config.assetId === "string"
          ? [{ assetId: config.assetId, order: 0 }]
          : playlistItems(context, config.playlistId),
    [config.assetId, config.playlistId, config.url, context],
  )
  const [itemIndex, setItemIndex] = useState(0)
  const [assetUrl, setAssetUrl] = useState("")
  const [assetMimeType, setAssetMimeType] = useState("")
  const [assetFailed, setAssetFailed] = useState(false)
  const activeItem = items[itemIndex % Math.max(items.length, 1)]
  const durationSeconds = configuredNumber(
    activeItem?.durationSeconds,
    playback.defaultItemDurationSeconds,
    1,
    86_400,
  )
  const itemTransition = activeItem?.transition
  const transitionEffect =
    itemTransition === "cut"
      ? "none"
      : itemTransition === "fade" ||
          itemTransition === "slide" ||
          itemTransition === "wipe" ||
          itemTransition === "zoom"
        ? itemTransition
        : playback.transitionEffect
  const itemTransitionDuration = activeItem?.transitionDurationSeconds
  const transitionDurationMs =
    typeof itemTransitionDuration === "number" &&
    Number.isFinite(itemTransitionDuration) &&
    itemTransitionDuration >= 0 &&
    itemTransitionDuration <= 10
      ? itemTransitionDuration * 1000
      : playback.transitionDurationMs
  const assetId =
    activeItem && typeof activeItem.assetId === "string"
      ? activeItem.assetId
      : ""
  const url =
    activeItem && typeof activeItem.url === "string" ? activeItem.url : ""
  const externalSource = classifyExternalMediaUrl(url)

  useEffect(() => {
    if (previewMode) return
    if (items.length < 2) return
    const timer = window.setInterval(
      () => setItemIndex((index) => (index + 1) % items.length),
      durationSeconds * 1000,
    )
    return () => window.clearInterval(timer)
  }, [durationSeconds, itemIndex, items.length, previewMode])

  useEffect(() => {
    if (previewMode) {
      setAssetUrl("")
      setAssetMimeType("")
      setAssetFailed(false)
      return
    }
    if (!assetId) {
      setAssetUrl("")
      setAssetMimeType("")
      setAssetFailed(false)
      return
    }
    let active = true
    let objectUrl = ""
    setAssetFailed(false)
    void getMediaAsset(assetId)
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setAssetUrl(objectUrl)
        setAssetMimeType(blob.type)
      })
      .catch(() => {
        if (active) {
          setAssetUrl("")
          setAssetMimeType("")
          setAssetFailed(true)
        }
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [assetId, previewMode])

  const previewSource = displayText(config.previewSource)
  if (previewMode || previewSource) {
    const previewPlaylist = recordList(
      isRecord(context) ? context.playlists : undefined,
    ).find((playlist) => playlist.id === config.playlistId)
    const previewImage =
      previewSource ||
      (externalSource?.kind === "image" ? externalSource.url : "")
    const previewTitle =
      displayText(config.previewLabel) ||
      displayText(previewPlaylist?.name) ||
      previewMediaLabel ||
      name
    return (
      <figure className="layout-media__preview" aria-label={name}>
        {previewImage ? (
          <img src={previewImage} alt="" />
        ) : (
          <span className="layout-media__preview-icon" aria-hidden="true">
            ▶
          </span>
        )}
        <figcaption>
          <strong>{previewTitle}</strong>
          <small>
            {config.playlistId || config.assetId || url
              ? t("player.mediaPreviewOnly")
              : t("player.mediaUnconfigured")}
          </small>
        </figcaption>
      </figure>
    )
  }
  const source = externalSource
  const transitionClass =
    transitionEffect === "none"
      ? ""
      : ` layout-media-transition--${transitionEffect}`
  const transitionStyle = { animationDuration: `${transitionDurationMs}ms` }
  if (assetId && assetUrl)
    return (
      <div
        key={itemIndex}
        className={`layout-media-transition${transitionClass}`}
        style={transitionStyle}
      >
        <AssetMedia source={assetUrl} mimeType={assetMimeType} name={name} />
      </div>
    )
  if (source?.kind === "image") {
    return (
      <div
        key={itemIndex}
        className={`layout-media-transition${transitionClass}`}
        style={transitionStyle}
      >
        <img className="layout-media" src={source.url} alt={name} />
      </div>
    )
  }
  if (source?.kind === "video") {
    return (
      <div
        key={itemIndex}
        className={`layout-media-transition${transitionClass}`}
        style={transitionStyle}
      >
        <video
          className="layout-media"
          src={source.url}
          autoPlay
          muted
          loop
          playsInline
        />
      </div>
    )
  }
  if (source?.kind === "embed") {
    return (
      <div
        key={itemIndex}
        className={`layout-media-transition${transitionClass}`}
        style={transitionStyle}
      >
        <iframe
          className="layout-media"
          src={source.url}
          title={name}
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
        />
      </div>
    )
  }
  const hasPlaylist = typeof config.playlistId === "string"
  return (
    <p className="layout-media__empty">
      {items.length === 0
        ? hasPlaylist
          ? t("player.playlistMediaEmpty")
          : t("player.mediaUnconfigured")
        : assetId
          ? assetFailed
            ? t("player.mediaUnavailable")
            : t("player.mediaLoading")
          : t("player.mediaSourceUnsupported")}
    </p>
  )
}

function AssetMedia({
  source,
  mimeType,
  name,
}: {
  source: string
  mimeType: string
  name: string
}) {
  return mimeType.startsWith("video/") ? (
    <video
      className="layout-media"
      src={source}
      autoPlay
      muted
      loop
      playsInline
    />
  ) : mimeType.startsWith("audio/") ? (
    <audio className="layout-media" src={source} autoPlay controls />
  ) : (
    <img className="layout-media" src={source} alt={name} />
  )
}

function WeatherWidget({
  config,
  context,
  locale,
  t,
  previewMode,
  unavailableLabelKey = "player.weatherFailed",
  showUnavailableIcon = false,
  lowVision = false,
}: {
  config: Record<string, unknown>
  context: unknown
  locale: string
  t: Translate
  previewMode: boolean
  unavailableLabelKey?: string
  showUnavailableIcon?: boolean
  lowVision?: boolean
}) {
  const latitude =
    typeof config.latitude === "number" &&
    Number.isFinite(config.latitude) &&
    config.latitude >= -90 &&
    config.latitude <= 90
      ? config.latitude
      : null
  const longitude =
    typeof config.longitude === "number" &&
    Number.isFinite(config.longitude) &&
    config.longitude >= -180 &&
    config.longitude <= 180
      ? config.longitude
      : null
  const weatherReports =
    isRecord(context) && Array.isArray(context.weather)
      ? context.weather.filter(isRecord)
      : []
  const weatherReport =
    latitude !== null && longitude !== null
      ? weatherReports.find(
          (report) =>
            typeof report.latitude === "number" &&
            typeof report.longitude === "number" &&
            report.latitude.toFixed(4) === latitude.toFixed(4) &&
            report.longitude.toFixed(4) === longitude.toFixed(4),
        )
      : weatherReports[0]
  const weather = parseCurrentWeather(weatherReport)
  const status = previewMode
    ? "preview"
    : weather
      ? weatherReport?.stale === true
        ? "stale"
        : "ready"
      : "error"

  if (previewMode) {
    return (
      <div className="layout-weather">
        {showUnavailableIcon ? (
          <span
            className="layout-calendar__weather-placeholder"
            aria-hidden="true"
          >
            <Cloud
              className={`layout-weather__icon layout-weather__placeholder-icon${
                lowVision ? " is-low-vision" : ""
              }`}
            />
          </span>
        ) : null}
        <span className="layout-weather__status" role="status">
          {showUnavailableIcon
            ? t(unavailableLabelKey)
            : t("player.weatherPreview")}
        </span>
      </div>
    )
  }
  if (!weather) {
    return (
      <div className="layout-weather">
        {showUnavailableIcon ? (
          <span
            className="layout-calendar__weather-placeholder"
            aria-hidden="true"
          >
            <Cloud
              className={`layout-weather__icon layout-weather__placeholder-icon${
                lowVision ? " is-low-vision" : ""
              }`}
            />
          </span>
        ) : null}
        <span
          className="layout-weather__status"
          role="status"
          aria-live="polite"
        >
          {t(unavailableLabelKey)}
        </span>
      </div>
    )
  }

  const Icon =
    weather.condition === "clear"
      ? Sun
      : weather.condition === "partlyCloudy"
        ? CloudSun
        : weather.condition === "cloudy"
          ? Cloud
          : weather.condition === "fog"
            ? CloudFog
            : weather.condition === "drizzle"
              ? CloudDrizzle
              : weather.condition === "rain" || weather.condition === "showers"
                ? CloudRain
                : weather.condition === "snow" ||
                    weather.condition === "snowShowers"
                  ? CloudSnow
                  : weather.condition === "thunderstorm"
                    ? CloudLightning
                    : Cloud
  const temperature = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(weather.temperature)
  const conditionLabel = t(`player.weatherConditions.${weather.condition}`)
  const accessibilityLabel = `${conditionLabel}, ${temperature}°C`

  return (
    <div className={`layout-weather${status === "stale" ? " is-stale" : ""}`}>
      <div role="img" aria-label={accessibilityLabel}>
        <Icon className="layout-weather__icon" aria-hidden="true" />
        <strong>{temperature}°C</strong>
      </div>
      {status === "stale" ? (
        <span className="layout-weather__status" aria-live="polite">
          {t("player.weatherStale")}
        </span>
      ) : null}
    </div>
  )
}

function LogoBannerWidget({
  config,
  context,
  name,
  previewMode,
}: {
  config: Record<string, unknown>
  context: unknown
  name: string
  previewMode: boolean
}) {
  const [activeIndex, setActiveIndex] = useState(0)
  const [assetUrl, setAssetUrl] = useState("")
  const banner =
    isRecord(context) && isRecord(context.logoBanner) ? context.logoBanner : {}
  const logos = Array.isArray(banner.logos)
    ? banner.logos.filter(
        (logo): logo is Record<string, unknown> =>
          isRecord(logo) && typeof logo.assetId === "string",
      )
    : []
  const configured = banner.enabled === true && logos.length > 0
  const previewLogoUrl =
    typeof config.logoUrl === "string" && /^https?:\/\//i.test(config.logoUrl)
      ? config.logoUrl
      : ""
  const enabled =
    config.enabled !== false && (configured || (previewMode && previewLogoUrl))
  const activeLogo = configured ? logos[activeIndex % logos.length] : undefined
  const assetId =
    activeLogo && typeof activeLogo.assetId === "string"
      ? activeLogo.assetId
      : ""
  const durationSeconds =
    typeof config.durationSeconds === "number" &&
    Number.isFinite(config.durationSeconds)
      ? Math.min(120, Math.max(2, config.durationSeconds))
      : 8

  useEffect(() => {
    setActiveIndex((index) => (logos.length ? index % logos.length : 0))
  }, [logos.length])

  useEffect(() => {
    if (!enabled || previewMode || logos.length < 2) return
    const timer = window.setInterval(
      () => setActiveIndex((index) => (index + 1) % logos.length),
      durationSeconds * 1000,
    )
    return () => window.clearInterval(timer)
  }, [durationSeconds, enabled, logos.length, previewMode])

  useEffect(() => {
    if (!enabled || previewMode || !assetId) {
      setAssetUrl("")
      return
    }
    let active = true
    let objectUrl = ""
    void getMediaAsset(assetId)
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setAssetUrl(objectUrl)
      })
      .catch(() => {
        if (active) setAssetUrl("")
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [assetId, enabled, previewMode])

  if (!enabled) return null
  const logoUrl = previewMode ? previewLogoUrl : assetUrl
  return (
    <div className="layout-banner">
      {logoUrl ? (
        <img
          className="layout-banner__image"
          key={logoUrl}
          src={logoUrl}
          alt=""
        />
      ) : null}
      {previewMode ? <strong>{displayText(config.text) || name}</strong> : null}
    </div>
  )
}

function LogoBannerTicker({
  context,
  theme,
  previewMode,
}: {
  context: unknown
  theme: PlayerDisplaySettings["theme"]
  previewMode: boolean
}) {
  const banner =
    isRecord(context) && isRecord(context.logoBanner) ? context.logoBanner : {}
  const logos = Array.isArray(banner.logos)
    ? banner.logos
        .filter(
          (logo): logo is Record<string, unknown> =>
            isRecord(logo) && typeof logo.assetId === "string",
        )
        .sort(
          (left, right) =>
            Number(left.position || 0) - Number(right.position || 0),
        )
    : []
  const enabled = banner.enabled === true && logos.length > 0
  const previewLogos = logos.filter(
    (logo) => typeof logo.previewName === "string" && logo.previewName.trim(),
  )
  const assetIds = logos.map((logo) => String(logo.assetId))
  const assetKey = assetIds.join("\n")
  const [assets, setAssets] = useState<LogoBannerAsset[]>([])
  const [viewport, setViewport] = useState<HTMLElement | null>(null)
  const [sequence, setSequence] = useState<HTMLDivElement | null>(null)
  const [logoMeasurements, setLogoMeasurements] = useState({
    sequenceWidth: 0,
    viewportWidth: 0,
  })

  useEffect(() => {
    if (!enabled || previewMode) {
      setAssets([])
      return
    }
    let active = true
    const objectUrls: string[] = []
    void Promise.all(
      assetIds.map(async (assetId) => {
        try {
          const blob = await getMediaAsset(assetId)
          const url = URL.createObjectURL(blob)
          objectUrls.push(url)
          return { assetId, url }
        } catch (error) {
          if (active) {
            logPlayer(
              "warning",
              "player.logo-banner",
              "Impossible de charger un logo configuré.",
              error,
            )
          }
          return null
        }
      }),
    ).then((loadedAssets) => {
      if (!active) {
        objectUrls.forEach((url) => URL.revokeObjectURL(url))
        return
      }
      setAssets(
        loadedAssets.filter(
          (asset): asset is LogoBannerAsset => asset !== null,
        ),
      )
    })
    return () => {
      active = false
      objectUrls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [assetKey, enabled, previewMode])

  const visibleLogos = logos.filter((logo) => {
    const assetLoaded = assets.some(
      (asset) => asset.assetId === String(logo.assetId),
    )
    return assetLoaded || previewLogos.includes(logo)
  })
  useClientLayoutEffect(() => {
    if (!visibleLogos.length) {
      setLogoMeasurements({ sequenceWidth: 0, viewportWidth: 0 })
      return
    }
    if (!viewport || !sequence) return
    return observeLogoBannerTicker(viewport, sequence, (measurements) => {
      setLogoMeasurements((current) =>
        current.sequenceWidth === measurements.sequenceWidth &&
        current.viewportWidth === measurements.viewportWidth
          ? current
          : measurements,
      )
    })
  }, [assetKey, enabled, previewMode, sequence, viewport, visibleLogos.length])
  if (!enabled || (assets.length === 0 && previewLogos.length === 0))
    return null
  const { scrolling, sequenceCopies } = getLogoBannerTickerState(
    logoMeasurements.sequenceWidth,
    logoMeasurements.viewportWidth,
  )
  const caption = typeof banner.caption === "string" ? banner.caption : ""

  return (
    <div
      className={`player-logo-banner-stack player-logo-banner-stack--${theme}`}
    >
      <aside
        ref={setViewport}
        className={`player-logo-banner player-logo-banner--${theme}`}
        aria-hidden="true"
      >
        <div
          className={`player-logo-banner__track${
            scrolling ? " is-scrolling" : ""
          }`}
          style={
            {
              "--logo-scroll-distance": `${logoMeasurements.sequenceWidth}px`,
            } as CSSProperties
          }
        >
          {Array.from({ length: sequenceCopies }, (_, copy) => (
            <div
              ref={copy === 0 ? setSequence : undefined}
              className="player-logo-banner__sequence"
              aria-hidden={copy > 0 ? "true" : undefined}
              key={copy}
            >
              {visibleLogos.map((logo, index) => {
                const asset = assets.find(
                  (item) => item.assetId === String(logo.assetId),
                )
                const previewName =
                  typeof logo.previewName === "string"
                    ? logo.previewName
                    : undefined
                const previewMark =
                  typeof logo.previewMark === "string"
                    ? logo.previewMark
                    : previewName?.slice(0, 1)

                return (
                  <span
                    className="player-logo-banner__item"
                    key={`${logo.assetId}-${index}`}
                  >
                    {asset ? (
                      <img src={asset.url} alt="" />
                    ) : previewMark ? (
                      <span className="player-logo-banner__mark">
                        {previewMark}
                      </span>
                    ) : null}
                    {previewName ? (
                      <span className="player-logo-banner__name">
                        {previewName}
                      </span>
                    ) : null}
                  </span>
                )
              })}
            </div>
          ))}
        </div>
      </aside>
      {caption.trim() ? (
        <div
          className="player-logo-banner__caption"
          dangerouslySetInnerHTML={{ __html: renderMarkdown(caption) }}
        />
      ) : null}
    </div>
  )
}

function WayfindingWidget({
  config,
  context,
  t,
}: {
  config: Record<string, unknown>
  context: unknown
  t: Translate
}) {
  if (config.currentLocation === true) {
    const runtimeContext = isRecord(context) ? context : {}
    const runtimeScreen = isRecord(runtimeContext.screen)
      ? runtimeContext.screen
      : {}
    const runtimeScreenData = isRecord(runtimeScreen.data)
      ? runtimeScreen.data
      : {}
    const rooms = new Map(
      recordList(runtimeContext.rooms).map((room) => [room.id, room]),
    )
    const room =
      typeof runtimeScreenData.roomId === "string"
        ? rooms.get(runtimeScreenData.roomId)
        : undefined
    const roomData = room ? recordData(room) : {}
    const roomName =
      displayText(room?.name) || displayText(runtimeContext.locationName)
    const roomNumber = displayText(roomData.number)
    const roomFloor = displayText(roomData.floor)
    const roomLocation = displayText(roomData.location)
    const floorName =
      roomFloor ||
      roomLocation ||
      displayText(runtimeContext.locationDetail) ||
      roomName
    const secondaryLocation =
      roomFloor && roomLocation !== roomFloor ? roomLocation : ""
    return (
      <div
        className="layout-wayfinding layout-wayfinding--current"
        aria-label={
          roomName
            ? `${t("player.wayfindingCurrentLocation")}: ${roomName}, ${floorName}`
            : t("player.wayfindingLocationUnavailable")
        }
      >
        <span className="layout-wayfinding__eyebrow">
          {roomName
            ? `${t("player.wayfindingCurrentLocation")} · ${roomName}`
            : t("player.wayfindingCurrentLocation")}
        </span>
        <strong className="layout-wayfinding__current-floor">
          {floorName || t("player.wayfindingLocationUnavailable")}
        </strong>
        {roomNumber || secondaryLocation ? (
          <span className="layout-wayfinding__details">
            {[roomNumber ? `#${roomNumber}` : "", secondaryLocation]
              .filter(Boolean)
              .join(" · ")}
          </span>
        ) : null}
      </div>
    )
  }

  const direction =
    config.direction === "left" ||
    config.direction === "up" ||
    config.direction === "down"
      ? config.direction
      : "right"
  const arrows = { left: "←", up: "↑", right: "→", down: "↓" }
  const rooms = new Map(
    recordList(isRecord(context) ? context.rooms : undefined).map((room) => [
      room.id,
      room,
    ]),
  )
  const room =
    typeof config.roomId === "string" ? rooms.get(config.roomId) : undefined
  const roomData = room ? recordData(room) : {}
  const roomName = displayText(room?.name)
  const roomNumber = displayText(roomData.number)
  const roomLocation = displayText(roomData.location)
  const label = room
    ? [roomName, roomNumber ? `#${roomNumber}` : "", roomLocation]
        .filter(Boolean)
        .join(" · ")
    : t("player.wayfindingRoomUnavailable")
  const directionLabel = t(`player.wayfindingDirection.${direction}`)

  return (
    <div
      className="layout-wayfinding"
      aria-label={`${label} · ${directionLabel}`}
    >
      <span className="layout-wayfinding__arrow" aria-hidden="true">
        {arrows[direction]}
      </span>
      <strong>{roomName || label}</strong>
      {roomNumber || roomLocation ? (
        <span className="layout-wayfinding__details">
          {[roomNumber ? `#${roomNumber}` : "", roomLocation]
            .filter(Boolean)
            .join(" · ")}
        </span>
      ) : null}
    </div>
  )
}

function WidgetContent({
  widget,
  context,
  now,
  playback,
  locale,
  t,
  previewMode,
  previewMediaLabel,
  calendarOnly = false,
  lowVision = false,
  hideCalendarDateTime = false,
  previewTextEdit,
}: {
  widget: Widget
  context: unknown
  now: Date
  playback: PlayerBroadcastSettings
  locale: string
  t: Translate
  previewMode: boolean
  previewMediaLabel?: string
  calendarOnly?: boolean
  lowVision?: boolean
  hideCalendarDateTime?: boolean
  previewTextEdit?: (key: string, value: string) => void
}) {
  switch (widget.type) {
    case "clock":
      return <ClockWidget config={widget.config} now={now} />
    case "date":
      return (
        <DateWidget config={widget.config} now={now} fallbackLocale={locale} />
      )
    case "text":
      return (
        <TextWidget
          config={widget.config}
          name={widget.name}
          previewMode={previewMode}
          previewTextEdit={previewTextEdit}
          lowVision={lowVision}
          t={t}
        />
      )
    case "calendar":
      return (
        <CalendarWidget
          config={widget.config}
          context={context}
          now={now}
          activeLocale={locale}
          t={t}
          standalone={calendarOnly}
          lowVision={lowVision}
          previewMode={previewMode}
          hideInlineDateTime={hideCalendarDateTime}
        />
      )
    case "media":
      return (
        <MediaWidget
          config={widget.config}
          context={context}
          name={widget.name}
          playback={playback}
          t={t}
          previewMode={previewMode}
          previewMediaLabel={previewMediaLabel}
        />
      )
    case "weather":
      return (
        <WeatherWidget
          config={widget.config}
          context={context}
          locale={locale}
          t={t}
          previewMode={previewMode}
        />
      )
    case "logo-banner":
      return (
        <LogoBannerWidget
          config={widget.config}
          context={context}
          name={widget.name}
          previewMode={previewMode}
        />
      )
    case "wayfinding":
      return <WayfindingWidget config={widget.config} context={context} t={t} />
  }
}

export function LayoutRenderer({
  layout,
  context,
  now,
  playback = defaultBroadcastSettings,
  displaySettings,
  locale,
  t,
  previewMode = false,
  previewMediaLabel,
  previewTextEdit,
}: {
  layout: unknown
  context: unknown
  now: Date
  playback?: PlayerBroadcastSettings
  displaySettings?: PlayerDisplaySettings
  locale: string
  t: Translate
  previewMode?: boolean
  previewMediaLabel?: string
  previewTextEdit?: (key: string, value: string) => void
}) {
  const [viewportSize, setViewportSize] = useState(readViewportSize)
  useEffect(() => {
    const updateViewportSize = () => setViewportSize(readViewportSize())
    window.addEventListener("resize", updateViewportSize)
    window.addEventListener("orientationchange", updateViewportSize)
    return () => {
      window.removeEventListener("resize", updateViewportSize)
      window.removeEventListener("orientationchange", updateViewportSize)
    }
  }, [])

  const screenSettings = displaySettings ?? {
    lowVision: false,
    theme: "dark" as const,
    logoBanner: false,
  }
  const runtimeContext = isRecord(context) ? context : {}
  const logoBanner = isRecord(runtimeContext.logoBanner)
    ? runtimeContext.logoBanner
    : {}
  const configuredLogos = Array.isArray(logoBanner.logos)
    ? logoBanner.logos.filter(
        (logo): logo is Record<string, unknown> =>
          isRecord(logo) &&
          typeof logo.assetId === "string" &&
          Boolean(logo.assetId.trim()),
      )
    : []
  const hasConfiguredLogoBanner =
    logoBanner.enabled === true && configuredLogos.length > 0
  const runtimeScreen = isRecord(runtimeContext.screen)
    ? runtimeContext.screen
    : {}
  const runtimeScreenData = isRecord(runtimeScreen.data)
    ? runtimeScreen.data
    : {}
  const screenRoom = recordList(runtimeContext.rooms).find(
    (room) => room.id === runtimeScreenData.roomId,
  )
  const screenRoomData = screenRoom ? recordData(screenRoom) : {}
  const locationName =
    displayText(runtimeContext.locationName) || displayText(screenRoom?.name)
  const locationDetail =
    displayText(runtimeContext.locationDetail) ||
    displayText(screenRoomData.location) ||
    displayText(screenRoomData.floor)
  const displayTheme = effectiveDisplayTheme(screenSettings, layout)
  const data = layoutData(layout)
  const lowVisionSetting =
    screenSettings.lowVision || data?.displayTemplate === "low-vision"
  if (!data) {
    return (
      <div className="layout-display" data-display-theme={displayTheme}>
        <section
          className={`layout-empty${lowVisionSetting ? " is-low-vision" : ""}`}
          data-display-theme={displayTheme}
          aria-label={t("player.screenContent")}
        >
          {previewMode ? t("player.noPublishedContent") : null}
        </section>
        {!previewMode &&
        screenSettings.logoBanner &&
        hasConfiguredLogoBanner ? (
          <LogoBannerTicker
            context={context}
            theme={displayTheme}
            previewMode={false}
          />
        ) : null}
      </div>
    )
  }
  const landscape = viewportSize.width >= viewportSize.height
  const widgets = getLayoutWidgets(layout, landscape)
  const flowMode = data.layoutMode === "flow"
  const calendarOnly =
    !previewMode && widgets.length === 1 && widgets[0]?.type === "calendar"
  const mediaOnly =
    isMediaOnlyLayout(layout) &&
    widgets.length === 1 &&
    widgets[0]?.type === "media"
  const mixedFlow = flowMode ? mixedPlayerFlowRoles(widgets) : null
  const mixedFlowRoles = mixedFlow?.roles ?? null
  const hasScreenChrome = Boolean(
    flowMode && mixedFlow && !mediaOnly && !calendarOnly,
  )
  const hasWelcomeInformation =
    mixedFlow?.name === "welcome" &&
    widgets.filter((widget) => widget.type === "text").length > 1
  const hasWayfindingScreenMeta =
    mixedFlow?.name === "wayfinding" &&
    widgets.length === 1 &&
    widgets[0]?.type === "wayfinding"
  const hasScreenMeta =
    hasWayfindingScreenMeta ||
    (hasScreenChrome &&
      [
        "welcome",
        "news",
        "today-schedule",
        "wayfinding",
        "next-event",
        "important-cancelled-event",
      ].includes(mixedFlow?.name ?? ""))
  const screenTitleWidget = hasScreenMeta
    ? (widgets.find(
        (widget) =>
          widget.type === "text" &&
          ["headline", "welcome"].includes(
            mixedFlowRoles?.get(widget.id) ?? "",
          ),
      ) ?? widgets.find((widget) => widget.type === "text"))
    : undefined
  const screenClockWidget = hasScreenMeta
    ? widgets.find((widget) => widget.type === "clock")
    : undefined
  const screenDateWidget = hasScreenMeta
    ? widgets.find((widget) => widget.type === "date")
    : undefined
  const screenWeatherWidget =
    hasScreenMeta && mixedFlow?.name === "welcome"
      ? widgets.find((widget) => widget.type === "weather")
      : undefined
  const screenTitleCard = isRecord(screenTitleWidget?.config.card)
    ? screenTitleWidget.config.card
    : {}
  const configuredScreenTitle = displayText(screenTitleWidget?.config.text)
  const configuredCardTitle = displayText(screenTitleCard.title)
  const screenTitle = visibleText(configuredScreenTitle)
    ? configuredScreenTitle
    : visibleText(configuredCardTitle)
      ? configuredCardTitle
      : mixedFlow?.name === "wayfinding"
        ? t("player.wayfindingTitle")
        : ""
  const screenHeaderWidgetIds = new Set(
    [
      screenTitleWidget?.id,
      screenClockWidget?.id,
      screenDateWidget?.id,
      screenWeatherWidget?.id,
    ].filter((id): id is string => typeof id === "string"),
  )
  const resolution = isRecord(data.resolution) ? data.resolution : {}
  const sourceWidth =
    typeof resolution.width === "number" && resolution.width > 0
      ? resolution.width
      : 1920
  const sourceHeight =
    typeof resolution.height === "number" && resolution.height > 0
      ? resolution.height
      : 1080
  const adaptToViewport = !previewMode
  const layoutFormat = adaptToViewport
    ? viewportSize.width >= viewportSize.height
      ? "landscape"
      : "portrait"
    : data.format === "portrait"
      ? "portrait"
      : "landscape"
  const showLogoBanner =
    hasConfiguredLogoBanner &&
    (!previewMode
      ? screenSettings.logoBanner
      : mixedFlow?.name === "room-calendar")
  const width = adaptToViewport ? viewportSize.width : sourceWidth
  const height = adaptToViewport ? viewportSize.height : sourceHeight
  const lowVision = lowVisionSetting || data.displayTemplate === "low-vision"
  const renderWidgets = previewMode
    ? widgets
    : widgets.filter((widget) => widget.type !== "logo-banner")
  const stageWidgets = renderWidgets.filter(
    (widget) =>
      !hasScreenMeta ||
      (!screenHeaderWidgetIds.has(widget.id) &&
        widget.type !== "clock" &&
        widget.type !== "date"),
  )
  const flowColumnCount = layoutFormat === "portrait" ? 4 : 12
  const visibleStageWidgetCount = stageWidgets.filter(
    (widget) => !widgetIsEmpty(widget),
  ).length
  const flowReflow =
    !previewMode &&
    hasScreenChrome &&
    stageWidgets.some((widget) => widgetIsEmpty(widget))

  return (
    <div
      className={`layout-display layout-renderer-preview${
        lowVision ? " is-low-vision" : ""
      }${hasScreenChrome ? " has-screen-chrome" : ""}${
        hasScreenMeta ? " has-screen-meta" : ""
      }${hasWayfindingScreenMeta ? " has-wayfinding-screen-meta" : ""}${
        showLogoBanner ? " has-logo-banner" : ""
      }`}
      data-format={layoutFormat}
      data-display-theme={displayTheme}
      data-flow-composition={mixedFlow?.name}
    >
      {hasScreenMeta ? (
        <div className="layout-screen-meta">
          <div
            className={`layout-screen-meta__identity${
              mixedFlow?.name === "wayfinding" ? " is-wayfinding" : ""
            }`}
          >
            {mixedFlow?.name === "wayfinding" ? (
              <div className="layout-screen-meta__brand-row">
                <img
                  className="layout-screen-meta__symbol"
                  src={kioskSymbol}
                  alt=""
                  aria-hidden="true"
                />
                {locationName ? (
                  <strong className="layout-screen-meta__location-name">
                    {locationName}
                  </strong>
                ) : null}
                {locationDetail ? (
                  <span className="layout-screen-meta__location-detail">
                    {locationDetail}
                  </span>
                ) : null}
              </div>
            ) : (
              <>
                {locationName ? (
                  <strong className="layout-screen-meta__location-name">
                    {locationName}
                  </strong>
                ) : null}
                {locationDetail ? (
                  <span className="layout-screen-meta__location-detail">
                    {locationDetail}
                  </span>
                ) : null}
              </>
            )}
            {screenTitle || (previewMode && screenTitleWidget) ? (
              <h1
                className="layout-screen-meta__title"
                data-widget-id={screenTitleWidget?.id}
                data-flow-role={
                  screenTitleWidget
                    ? mixedFlowRoles?.get(screenTitleWidget.id)
                    : undefined
                }
                contentEditable={previewMode ? true : undefined}
                suppressContentEditableWarning
                onBlur={(event) => {
                  const key = screenTitleWidget?.config.editableBlockKey
                  if (typeof key === "string")
                    previewTextEdit?.(
                      key,
                      event.currentTarget.textContent ?? "",
                    )
                }}
              >
                {screenTitle}
              </h1>
            ) : null}
          </div>
          <div className="layout-screen-meta__extras">
            {screenWeatherWidget ? (
              <div
                className="layout-screen-meta__weather"
                data-widget-id={screenWeatherWidget.id}
                data-flow-role={mixedFlowRoles?.get(screenWeatherWidget.id)}
              >
                <WidgetContent
                  widget={screenWeatherWidget}
                  context={context}
                  now={now}
                  playback={playback}
                  locale={locale}
                  t={t}
                  previewMode={previewMode}
                  previewMediaLabel={previewMediaLabel}
                />
              </div>
            ) : null}
            <div className="layout-screen-meta__datetime">
              <div
                className="layout-screen-meta__date"
                data-widget-id={screenDateWidget?.id}
                data-flow-role={
                  screenDateWidget
                    ? mixedFlowRoles?.get(screenDateWidget.id)
                    : undefined
                }
              >
                {screenDateWidget ? (
                  <WidgetContent
                    widget={screenDateWidget}
                    context={context}
                    now={now}
                    playback={playback}
                    locale={locale}
                    t={t}
                    previewMode={previewMode}
                    previewMediaLabel={previewMediaLabel}
                  />
                ) : (
                  <time className="layout-date">
                    {dateLabel(now, locale, undefined, "full")}
                  </time>
                )}
              </div>
              <div
                className="layout-screen-meta__clock"
                data-widget-id={screenClockWidget?.id}
                data-flow-role={
                  screenClockWidget
                    ? mixedFlowRoles?.get(screenClockWidget.id)
                    : undefined
                }
              >
                {screenClockWidget ? (
                  <WidgetContent
                    widget={screenClockWidget}
                    context={context}
                    now={now}
                    playback={playback}
                    locale={locale}
                    t={t}
                    previewMode={previewMode}
                    previewMediaLabel={previewMediaLabel}
                  />
                ) : (
                  <time className="layout-clock">{dateTime(now, locale)}</time>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
      <section
        className={`layout-stage${lowVision ? " is-low-vision" : ""}${
          flowMode ? " is-flow" : ""
        }${mediaOnly ? " is-media-only" : ""}`}
        data-layout-mode={flowMode ? "flow" : "freeform"}
        data-layout-composition={mediaOnly ? "media-only" : undefined}
        data-flow-composition={mixedFlow?.name}
        data-flow-has-weather={
          mixedFlow
            ? String(widgets.some((widget) => widget.type === "weather"))
            : undefined
        }
        data-flow-has-information={
          mixedFlow?.name === "welcome"
            ? String(hasWelcomeInformation)
            : undefined
        }
        data-flow-wayfinding-only={hasWayfindingScreenMeta ? "true" : undefined}
        data-flow-reflow={flowReflow ? "true" : undefined}
        data-calendar-only={calendarOnly ? "true" : undefined}
        data-display-theme={displayTheme}
        aria-label={
          displayText(isRecord(layout) ? layout.name : "") ||
          t("player.screenLayout")
        }
        style={
          {
            aspectRatio: `${width} / ${height}`,
            ...(displayTheme === "dark"
              ? { background: safeBackground(data.background) }
              : {}),
            "--layout-aspect": width / height,
            ...(flowReflow
              ? {
                  "--flow-grid-columns": `repeat(${flowColumnCount}, minmax(0, 1fr))`,
                }
              : {}),
          } as CSSProperties
        }
      >
        {stageWidgets.map((widget) => {
          const empty = widgetIsEmpty(widget)
          const configuredSpan =
            typeof widget.columnSpan === "number" &&
            Number.isFinite(widget.columnSpan)
              ? Math.min(12, Math.max(1, Math.trunc(widget.columnSpan)))
              : 12
          const flowColumnSpan =
            visibleStageWidgetCount === 1
              ? flowColumnCount
              : layoutFormat === "portrait"
                ? Math.min(4, Math.max(1, Math.ceil(configuredSpan / 3)))
                : configuredSpan
          return (
            <article
              className={`layout-widget layout-widget--${widget.type}${
                widget.lowVision || lowVision ? " is-low-vision" : ""
              }`}
              data-widget-id={widget.id}
              data-column-span={widget.columnSpan || 12}
              data-flow-role={mixedFlowRoles?.get(widget.id)}
              data-flow-slot={
                typeof widget.config.layoutSlot === "string"
                  ? widget.config.layoutSlot
                  : undefined
              }
              data-flow-empty={String(empty && !previewMode)}
              data-calendar-mode={
                widget.type === "calendar" &&
                typeof widget.config.displayMode === "string"
                  ? widget.config.displayMode
                  : undefined
              }
              aria-label={widget.name}
              key={widget.id}
              style={
                flowMode
                  ? {
                      order: widget.flowOrder ?? widget.zIndex ?? 0,
                      zIndex: widget.flowOrder ?? widget.zIndex ?? 0,
                      ...(flowReflow
                        ? { "--flow-column-span": flowColumnSpan }
                        : {}),
                    } as CSSProperties
                  : {
                      left: `${widget.x}%`,
                      top: `${widget.y}%`,
                      width: `${widget.width}%`,
                      height: `${widget.height}%`,
                      zIndex: widget.zIndex ?? 0,
                    }
              }
            >
              <WidgetContent
                widget={widget}
                context={context}
                now={now}
                playback={playback}
                locale={locale}
                t={t}
                previewMode={previewMode}
                previewMediaLabel={previewMediaLabel}
                previewTextEdit={previewTextEdit}
                calendarOnly={calendarOnly}
                hideCalendarDateTime={mixedFlow?.name === "today-schedule"}
                lowVision={lowVision || widget.lowVision}
              />
            </article>
          )
        })}
      </section>
      {showLogoBanner ? (
        <LogoBannerTicker
          context={context}
          theme={displayTheme}
          previewMode={previewMode}
        />
      ) : null}
    </div>
  )
}
