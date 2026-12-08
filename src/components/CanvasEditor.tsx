import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react"
import { useBlocker } from "react-router-dom"
import {
  Eye,
  EyeOff,
  Layers3,
  Lock,
  Maximize2,
  MoreHorizontal,
  Plus,
  Redo2,
  Undo2,
  Unlock,
  X,
} from "lucide-react"
import { classifyExternalMediaUrl } from "../../packages/contracts/src/media-source.js"
import { ApiError, useAdminApi, type ApiRecord } from "../api/adminApi"
import { randomUuid } from "../utils/randomUuid"
import { useLocale } from "../../localization/react"
import {
  Badge,
  Button,
  Field,
  IconButton,
  Input,
  Notice,
  Select,
  Text,
  Textarea,
  useDialogs,
} from "./ui"
import {
  findCanvasPosition,
  reflowWidgets,
  canvasSizeLimits,
  snapCanvasCoordinate,
  toggleSelection,
  validCanvasBox,
} from "./canvasGeometry"
import { autoSaveRetryDelay, isAutoSaveRetryable } from "./canvasAutosave"
import {
  createBuiltInLayoutPresets,
  type LayoutComposition,
  type LayoutDisplayTemplate,
  type LayoutMode,
} from "./layoutPresets"
import {
  searchWeatherCities,
  type WeatherCity,
} from "./weatherLocations"

type WidgetType = "clock" | "date" | "text" | "calendar" | "media" | "weather" | "logo-banner"

type CanvasWidget = {
  id: string
  type: WidgetType
  name: string
  x: number
  y: number
  width: number
  height: number
  zIndex: number
  flowOrder?: number
  columnSpan?: 3 | 4 | 6 | 12
  lowVision: boolean
  locked?: boolean
  hidden?: boolean
  config: Record<string, unknown>
}

type CanvasLayout = {
  id: string
  name: string
  format: "landscape" | "portrait"
  layoutMode: LayoutMode
  displayTemplate: LayoutDisplayTemplate
  screenComposition: LayoutComposition
  widgets: CanvasWidget[]
  landscapeWidgets?: CanvasWidget[]
  publishedAt?: string | null
  version?: number
  publishedVersion?: number | null
}

type EditorSnapshot = {
  id: string
  name: string
  format: CanvasLayout["format"]
  layoutMode: LayoutMode
  displayTemplate: LayoutDisplayTemplate
  screenComposition: LayoutComposition
  widgets: CanvasWidget[]
  landscapeWidgets: CanvasWidget[]
}

const widgetTypes: WidgetType[] = [
  "clock",
  "date",
  "text",
  "calendar",
  "media",
  "weather",
  "logo-banner",
]

const widgetLabelKeys: Record<WidgetType, string> = {
  clock: "clock",
  date: "date",
  text: "text",
  calendar: "calendar",
  media: "media",
  weather: "weather",
  "logo-banner": "logoBanner",
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function recordData(record: ApiRecord) {
  return isRecord(record.data) ? record.data : {}
}

function validWidget(item: unknown): item is CanvasWidget {
  return (
    isRecord(item) &&
    typeof item.id === "string" &&
    widgetTypes.includes(item.type as WidgetType) &&
    typeof item.name === "string" &&
    typeof item.x === "number" &&
    typeof item.y === "number" &&
    typeof item.width === "number" &&
    typeof item.height === "number" &&
    typeof item.zIndex === "number" &&
    isRecord(item.config)
  )
}

function readWidgets(value: unknown): CanvasWidget[] {
  return Array.isArray(value)
    ? value.filter(validWidget).map((widget) => ({
        ...widget,
        lowVision: widget.lowVision === true,
        locked: widget.locked === true,
        hidden: widget.hidden === true,
      }))
    : []
}

function normalizeWidgets(widgets: CanvasWidget[]): CanvasWidget[] {
  const placed: CanvasWidget[] = []
  for (const widget of [...widgets].sort(
    (left, right) => left.zIndex - right.zIndex,
  )) {
    const limits = canvasSizeLimits(widget)
    const width = Math.min(
      limits.maxWidth,
      Math.max(limits.minWidth, widget.width),
    )
    const height = Math.min(
      limits.maxHeight,
      Math.max(limits.minHeight, widget.height),
    )
    const normalized = {
      ...widget,
      x: Math.max(0, Math.min(100 - width, widget.x)),
      y: Math.max(0, Math.min(100 - height, widget.y)),
      width,
      height,
    }
    const position = findCanvasPosition(normalized, placed)
    if (!position) return reflowWidgets(widgets, 1, "landscape")
    placed.push(position)
  }
  return placed
}

function readLayout(record: ApiRecord): CanvasLayout | null {
  if (typeof record.id !== "string" || typeof record.name !== "string")
    return null
  const data = isRecord(record.data) ? record.data : {}
  const layoutMode = data.layoutMode === "flow" ? "flow" : "freeform"
  const readComposition = (value: unknown) => {
    const items = readWidgets(value)
    return layoutMode === "flow"
      ? items.map((widget, index) => ({
          ...widget,
          flowOrder:
            Number.isInteger(widget.flowOrder) && Number(widget.flowOrder) >= 0
              ? Number(widget.flowOrder)
              : index,
          columnSpan: [3, 4, 6, 12].includes(Number(widget.columnSpan))
            ? (Number(widget.columnSpan) as 3 | 4 | 6 | 12)
            : 12,
        }))
      : normalizeWidgets(items)
  }
  return {
    id: record.id,
    name: record.name,
    format: data.format === "portrait" ? "portrait" : "landscape",
    layoutMode,
    displayTemplate:
      data.displayTemplate === "low-vision" ? "low-vision" : "classic",
    screenComposition:
      data.screenComposition === "mixed" ? "mixed" : "calendar",
    widgets: readComposition(data.widgets),
    landscapeWidgets: readComposition(data.landscapeWidgets),
    publishedAt:
      typeof record.publishedAt === "string" ? record.publishedAt : null,
    version: typeof record.version === "number" ? record.version : undefined,
    publishedVersion:
      typeof record.publishedVersion === "number"
        ? record.publishedVersion
        : null,
  }
}

function selectedIds(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : []
}

function formatPreviewClock(config: Record<string, unknown>, fallbackLocale: string) {
  try {
    return new Intl.DateTimeFormat(
      typeof config.locale === "string" ? config.locale : fallbackLocale,
      {
        hour: "2-digit",
        minute: "2-digit",
        ...(typeof config.timeZone === "string"
          ? { timeZone: config.timeZone }
          : {}),
        ...(config.hourCycle === "h12" || config.hourCycle === "h23"
          ? { hourCycle: config.hourCycle }
          : {}),
      },
    ).format(new Date())
  } catch {
    return new Date().toLocaleTimeString(fallbackLocale, {
      hour: "2-digit",
      minute: "2-digit",
    })
  }
}

function WidgetPreview({ widget }: { widget: CanvasWidget }) {
  const { locale, t } = useLocale()
  const config = widget.config
  if (widget.type === "clock") {
    return (
      <span className="canvas-preview-clock">
        {formatPreviewClock(config, locale)}
      </span>
    )
  }
  if (widget.type === "date") {
    try {
      return (
        <span className="canvas-preview-date">
          {new Intl.DateTimeFormat(
            typeof config.locale === "string" ? config.locale : locale,
            {
              dateStyle:
                config.dateStyle === "long" ||
                config.dateStyle === "medium" ||
                config.dateStyle === "short"
                  ? config.dateStyle
                  : "full",
              ...(typeof config.timeZone === "string"
                ? { timeZone: config.timeZone }
                : {}),
            },
          ).format(new Date())}
        </span>
      )
    } catch {
      return <span className="canvas-preview-date">{new Date().toLocaleDateString(locale)}</span>
    }
  }
  if (widget.type === "text")
    return (
      <span className="canvas-preview-text">
        {String(config.text || t("admin.canvas.preview.message"))}
      </span>
    )
  if (widget.type === "calendar")
    return (
      <span className="canvas-preview-agenda">
        <b>{t("admin.canvas.preview.upcoming")}</b>
        <span>09:30 · {t("admin.canvas.preview.teamMeeting")}</span>
        <span>11:00 · {t("admin.canvas.preview.projectMeeting")}</span>
      </span>
    )
  if (widget.type === "media") {
    const source = classifyExternalMediaUrl(config.url)
    if (source?.kind === "image")
      return <img className="canvas-preview-media" src={source.url} alt="" />
    if (source?.kind === "video")
      return (
        <video
          className="canvas-preview-media"
          src={source.url}
          muted
          playsInline
          preload="metadata"
        />
      )
    return (
      <span className="canvas-preview-media-label">
        {source?.kind === "embed"
          ? t("admin.canvas.preview.player", { provider: source.provider })
          : `${t("admin.canvas.preview.media")} · ${String(config.playlistId ? t("admin.canvas.preview.playlistSelected") : t("admin.canvas.preview.mediaToConfigure"))}`}
      </span>
    )
  }
  if (widget.type === "weather")
    return (
      <span className="canvas-preview-weather">
        <span>
          {String(config.location || t("admin.canvas.preview.noCity"))}
        </span>
        <small>{t("admin.canvas.preview.weather")}</small>
      </span>
    )
  return (
    <span className="canvas-preview-banner">
      {typeof config.logoUrl === "string" && config.logoUrl ? (
        <img src={config.logoUrl} alt="" />
      ) : null}
      <span>
        <b>{String(config.heading || t("admin.canvas.preview.welcome"))}</b>
        <small>
          {String(config.bannerText || t("admin.canvas.preview.news"))}
        </small>
      </span>
    </span>
  )
}

export function CanvasEditor() {
  const api = useAdminApi()
  const { locale, t } = useLocale()
  const { confirm } = useDialogs()
  const [layouts, setLayouts] = useState<CanvasLayout[]>([])
  const [templates, setTemplates] = useState<CanvasLayout[]>(() =>
    createBuiltInLayoutPresets(),
  )
  const [templateLoadError, setTemplateLoadError] = useState("")
  const [loadingLayouts, setLoadingLayouts] = useState(true)
  const [rooms, setRooms] = useState<ApiRecord[]>([])
  const [playlists, setPlaylists] = useState<ApiRecord[]>([])
  const [loadingPlaylists, setLoadingPlaylists] = useState(true)
  const [groups, setGroups] = useState<ApiRecord[]>([])
  const [loadingGroups, setLoadingGroups] = useState(true)
  const [expandedGroupIds, setExpandedGroupIds] = useState<string[]>([])
  const [groupLoadError, setGroupLoadError] = useState("")
  const [playlistLoadError, setPlaylistLoadError] = useState("")
  const [layoutId, setLayoutId] = useState("")
  const [layoutName, setLayoutName] = useState("")
  const [format, setFormat] = useState<CanvasLayout["format"]>("landscape")
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("freeform")
  const [displayTemplate, setDisplayTemplate] =
    useState<LayoutDisplayTemplate>("classic")
  const [screenComposition, setScreenComposition] =
    useState<LayoutComposition>("calendar")
  const [landscapeWidgets, setLandscapeWidgets] = useState<CanvasWidget[]>([])
  const [gridStep, setGridStep] = useState(5)
  const [widgets, setWidgets] = useState<CanvasWidget[]>([])
  const [selectedId, setSelectedId] = useState("")
  const [mobilePanel, setMobilePanel] = useState<
    "library" | "canvas" | "properties"
  >("canvas")
  const [libraryTab, setLibraryTab] = useState<"widgets" | "layers">("widgets")
  const [clipboardWidget, setClipboardWidget] = useState<CanvasWidget | null>(
    null,
  )
  const [preview, setPreview] = useState(false)
  const [previewWidth, setPreviewWidth] = useState<"wide" | "narrow">("wide")
  const [fullScreen, setFullScreen] = useState(false)
  const [menu, setMenu] = useState<[number, number] | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [saving, setSaving] = useState(false)
  const [saveConflict, setSaveConflict] = useState(false)
  const [autoSaveRetry, setAutoSaveRetry] = useState<{
    snapshot: string
    attempt: number
  } | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [citySearch, setCitySearch] = useState("")
  const [cityResults, setCityResults] = useState<WeatherCity[]>([])
  const [citySearchState, setCitySearchState] = useState<
    "idle" | "loading" | "results" | "empty" | "error"
  >("idle")
  const [activeCityIndex, setActiveCityIndex] = useState(0)
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const layoutBaseline = useRef("")
  const autoSaveAttempt = useRef("")
  const navigationPromptOpen = useRef(false)
  const history = useRef<string[]>([])
  const historyIndex = useRef(0)
  const historyCurrent = useRef("")
  const historyRestoring = useRef(false)
  const historyTimer = useRef<number | null>(null)
  const longPress = useRef<{
    timer: number
    pointerX: number
    pointerY: number
  } | null>(null)
  const gesture = useRef<{
    id: string
    mode: "move" | "resize"
    pointerX: number
    pointerY: number
    x: number
    y: number
    width: number
    height: number
  } | null>(null)
  const selected = widgets.find((widget) => widget.id === selectedId) || null
  const weatherWidgetSelected = selected?.type === "weather"
  const currentLayout = layouts.find((layout) => layout.id === layoutId)
  const currentSnapshot = JSON.stringify(historySnapshot())
  const hasUnsavedChanges =
    currentSnapshot !== layoutBaseline.current &&
    Boolean(layoutId || layoutName.trim() || widgets.length)
  const navigationBlocker = useBlocker(hasUnsavedChanges)

  useEffect(() => {
    if (!weatherWidgetSelected) {
      setCitySearch("")
      setCityResults([])
      setCitySearchState("idle")
      return
    }
    setCitySearch(String(selected.config.location || ""))
    setCityResults([])
    setCitySearchState("idle")
  }, [selected?.id, weatherWidgetSelected])

  useEffect(() => {
    const query = citySearch.trim()
    if (!weatherWidgetSelected || query.length < 2) {
      setCityResults([])
      setCitySearchState("idle")
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setCitySearchState("loading")
      void searchWeatherCities(
        query,
        locale.startsWith("en") ? "en" : "fr",
        controller.signal,
      )
        .then((results) => {
          if (controller.signal.aborted) return
          setCityResults(results)
          setActiveCityIndex(0)
          setCitySearchState(results.length ? "results" : "empty")
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setCityResults([])
            setCitySearchState("error")
          }
        })
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [citySearch, locale, weatherWidgetSelected])
  const hasUnpublishedDraft =
    Boolean(currentLayout?.publishedAt) &&
    currentLayout?.publishedVersion !== currentLayout?.version
  const orderedWidgets = [...widgets].sort(
    (left, right) => left.zIndex - right.zIndex,
  )
  const renderedWidgets = preview
    ? widgets.filter((widget) => !widget.hidden)
    : widgets
  const selectedLayerIndex = orderedWidgets.findIndex(
    (widget) => widget.id === selectedId,
  )

  function historySnapshot(): EditorSnapshot {
    return {
      id: layoutId,
      name: layoutName,
      format,
      layoutMode,
      displayTemplate,
      screenComposition,
      widgets,
      landscapeWidgets,
    }
  }

  function syncHistoryAvailability() {
    setCanUndo(historyIndex.current > 0)
    setCanRedo(historyIndex.current < history.current.length - 1)
  }

  function resetHistory(snapshot: EditorSnapshot) {
    if (historyTimer.current !== null) {
      window.clearTimeout(historyTimer.current)
      historyTimer.current = null
    }
    const serialized = JSON.stringify(snapshot)
    history.current = [serialized]
    historyIndex.current = 0
    historyCurrent.current = serialized
    historyRestoring.current = false
    syncHistoryAvailability()
  }

  function commitHistorySnapshot(snapshot: string) {
    if (!snapshot || snapshot === historyCurrent.current) return
    const next = history.current.slice(0, historyIndex.current + 1)
    next.push(snapshot)
    if (next.length > 100) next.shift()
    history.current = next
    historyIndex.current = next.length - 1
    historyCurrent.current = snapshot
    syncHistoryAvailability()
  }

  function applyHistorySnapshot(index: number) {
    const snapshot = history.current[index]
    if (!snapshot) return
    const value = JSON.parse(snapshot) as EditorSnapshot
    historyIndex.current = index
    historyCurrent.current = snapshot
    historyRestoring.current = true
    setLayoutId(value.id)
    setLayoutName(value.name)
    setFormat(value.format)
    setLayoutMode(value.layoutMode)
    setDisplayTemplate(value.displayTemplate)
    setScreenComposition(value.screenComposition)
    setWidgets(value.widgets)
    setLandscapeWidgets(value.landscapeWidgets)
    setSelectedId("")
    setMenu(null)
    setMessage("")
    syncHistoryAvailability()
  }

  function undo() {
    const snapshot = JSON.stringify(historySnapshot())
    if (historyTimer.current !== null) {
      window.clearTimeout(historyTimer.current)
      historyTimer.current = null
    }
    commitHistorySnapshot(snapshot)
    if (historyIndex.current > 0) {
      applyHistorySnapshot(historyIndex.current - 1)
    }
  }

  function redo() {
    if (historyTimer.current !== null) {
      window.clearTimeout(historyTimer.current)
      historyTimer.current = null
    }
    if (historyIndex.current < history.current.length - 1) {
      applyHistorySnapshot(historyIndex.current + 1)
    }
  }

  useEffect(() => {
    const mobileViewport = window.matchMedia("(max-width: 720px)")
    const syncMobilePanel = () => {
      setMobilePanel((current) => {
        if (mobileViewport.matches && current === "canvas") return "properties"
        if (!mobileViewport.matches && current === "properties") return "canvas"
        return current
      })
    }
    syncMobilePanel()
    mobileViewport.addEventListener("change", syncMobilePanel)
    return () => mobileViewport.removeEventListener("change", syncMobilePanel)
  }, [])

  useEffect(() => {
    const snapshot = JSON.stringify(historySnapshot())
    if (historyRestoring.current) {
      historyRestoring.current = false
      historyCurrent.current = snapshot
      return
    }
    if (!history.current.length) {
      resetHistory(JSON.parse(snapshot) as EditorSnapshot)
      return
    }
    if (snapshot === historyCurrent.current) return
    const timer = window.setTimeout(() => {
      historyTimer.current = null
      commitHistorySnapshot(snapshot)
    }, 350)
    historyTimer.current = timer
    return () => {
      window.clearTimeout(timer)
      if (historyTimer.current === timer) historyTimer.current = null
    }
  }, [
    layoutId,
    layoutName,
    format,
    layoutMode,
    displayTemplate,
    screenComposition,
    widgets,
    landscapeWidgets,
  ])

  useEffect(() => {
    if (
      !hasUnsavedChanges ||
      !layoutName.trim() ||
      loadingLayouts ||
      saving ||
      publishing
    )
      return
    const snapshot = JSON.stringify(historySnapshot())
    const retry =
      autoSaveRetry?.snapshot === snapshot ? autoSaveRetry : null
    if (autoSaveAttempt.current === snapshot && !retry) return
    const retryDelay = retry ? autoSaveRetryDelay(retry.attempt) : null
    if (retry && retryDelay === null) return
    const timer = window.setTimeout(() => {
      autoSaveAttempt.current = snapshot
      void saveLayout(true)
    }, retryDelay ?? 1200)
    return () => window.clearTimeout(timer)
  }, [
    layoutId,
    layoutName,
    format,
    layoutMode,
    displayTemplate,
    screenComposition,
    widgets,
    landscapeWidgets,
    autoSaveRetry,
    hasUnsavedChanges,
    loadingLayouts,
    saving,
    publishing,
  ])

  useEffect(() => {
    if (!hasUnsavedChanges) return
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", warnBeforeUnload)
    return () => window.removeEventListener("beforeunload", warnBeforeUnload)
  }, [hasUnsavedChanges])

  useEffect(() => {
    if (navigationBlocker.state !== "blocked") return
    if (navigationPromptOpen.current) return
    navigationPromptOpen.current = true
    void confirm(t("admin.canvas.confirmNavigateUnsaved"))
      .then((accepted) => {
        if (accepted) navigationBlocker.proceed()
        else navigationBlocker.reset()
      })
      .finally(() => {
        navigationPromptOpen.current = false
      })
  }, [confirm, navigationBlocker, t])

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      api.query("layouts", { signal: controller.signal }),
      api.query("rooms", { signal: controller.signal }),
    ])
      .then(([layoutPage, roomPage]) => {
        const available = layoutPage.items
          .map(readLayout)
          .filter((layout): layout is CanvasLayout => layout !== null)
        setLayouts(available)
        setRooms(roomPage.items)
        if (available[0]) selectLayout(available[0])
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            caught instanceof Error
              ? caught.message
              : t("admin.canvas.errors.layoutsLoadFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingLayouts(false)
      })
    api
      .query("templates", { signal: controller.signal })
      .then((templatePage) => {
        if (controller.signal.aborted) return
        setTemplates([
          ...createBuiltInLayoutPresets(),
          ...templatePage.items
            .map(readLayout)
            .filter((layout): layout is CanvasLayout => layout !== null),
        ])
        setTemplateLoadError("")
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setTemplateLoadError(
            caught instanceof Error
              ? caught.message
              : t("admin.canvas.errors.templatesLoadFailed"),
          )
        }
      })
    api
      .query("auth/groups", { signal: controller.signal })
      .then((groupPage) => {
        if (!controller.signal.aborted) setGroups(groupPage.items)
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setGroupLoadError(
            caught instanceof Error
              ? caught.message
              : t("admin.canvas.errors.groupsLoadFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingGroups(false)
      })
    api
      .query("playlists", { signal: controller.signal })
      .then((playlistPage) => {
        if (!controller.signal.aborted) setPlaylists(playlistPage.items)
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setPlaylistLoadError(
            caught instanceof Error
              ? caught.message
              : t("admin.canvas.errors.playlistsLoadFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingPlaylists(false)
      })
    return () => controller.abort()
  }, [api, t])

  function applyTemplate(template: CanvasLayout) {
    const widgetIds = new Map<string, string>()
    const cloneWidgets = (source: CanvasWidget[]) =>
      source.map((widget) => {
        const id = widgetIds.get(widget.id) || randomUuid()
        widgetIds.set(widget.id, id)
        return { ...widget, id, config: { ...widget.config } }
      })
    const nextWidgets = cloneWidgets(template.widgets)
    const nextLandscapeWidgets =
      template.format === "landscape"
        ? cloneWidgets(template.widgets)
        : template.landscapeWidgets?.length
          ? cloneWidgets(template.landscapeWidgets)
          : reflowWidgets(nextWidgets, 1, "landscape")
    if (
      nextWidgets.length &&
      nextLandscapeWidgets.length !== nextWidgets.length
    ) {
      setError(t("admin.canvas.errors.templateLandscapeUnsupported"))
      return
    }
    const nextName = t("admin.canvas.copyName", { name: template.name }).slice(
      0,
      180,
    )
    setLayoutId("")
    setLayoutName(nextName)
    setFormat(template.format)
    const templateMode = template.layoutMode || "freeform"
    setLayoutMode(templateMode)
    setDisplayTemplate(template.displayTemplate)
    setScreenComposition(template.screenComposition)
    const setCompositionMode = (source: CanvasWidget[]) =>
      templateMode === "flow"
        ? source.map((widget, flowOrder) => ({
            ...widget,
            flowOrder,
            columnSpan: widget.columnSpan || 12,
          }))
        : source
    setWidgets(setCompositionMode(nextWidgets))
    setLandscapeWidgets(setCompositionMode(nextLandscapeWidgets))
    setSelectedId("")
    setMenu(null)
    setError("")
    setMessage(
      t("admin.canvas.templateApplied", { name: template.name }),
    )
    layoutBaseline.current = JSON.stringify({
      id: "",
      name: "",
      format: "landscape",
      layoutMode: "freeform",
      displayTemplate: "classic",
      screenComposition: "calendar",
      widgets: [],
      landscapeWidgets: [],
    })
  }

  useEffect(() => {
    if (renaming) nameRef.current?.focus()
  }, [renaming])

  function selectLayout(layout: CanvasLayout | null) {
    setLayoutId(layout?.id || "")
    setLayoutName(layout?.name || "")
    setFormat(layout?.format || "landscape")
    setLayoutMode(layout?.layoutMode || "freeform")
    setDisplayTemplate(layout?.displayTemplate || "classic")
    setScreenComposition(layout?.screenComposition || "calendar")
    const loaded = layout?.widgets || []
    setWidgets(loaded)
    setLandscapeWidgets(
      layout?.landscapeWidgets?.length
        ? layout.landscapeWidgets
        : layout?.format === "portrait"
          ? loaded
          : loaded,
    )
    const snapshot: EditorSnapshot = {
      id: layout?.id || "",
      name: layout?.name || "",
      format: layout?.format || "landscape",
      layoutMode: layout?.layoutMode || "freeform",
      displayTemplate: layout?.displayTemplate || "classic",
      screenComposition: layout?.screenComposition || "calendar",
      widgets: loaded,
      landscapeWidgets: layout?.landscapeWidgets?.length
        ? layout.landscapeWidgets
        : loaded,
    }
    layoutBaseline.current = JSON.stringify(snapshot)
    resetHistory(snapshot)
    setSelectedId("")
    setMenu(null)
    setError("")
    setMessage("")
  }

  function toggleWidgetFlag(id: string, flag: "locked" | "hidden") {
    const widget = widgets.find((item) => item.id === id)
    if (!widget) return
    const value = !widget[flag]
    setWidgets((current) =>
      current.map((item) =>
        item.id === id ? { ...item, [flag]: value } : item,
      ),
    )
    setLandscapeWidgets((current) =>
      current.map((item) =>
        item.id === id ? { ...item, [flag]: value } : item,
      ),
    )
    setMessage("")
  }

  async function closeEditor() {
    const currentSnapshot = JSON.stringify({
      id: layoutId,
      name: layoutName,
      format,
      layoutMode,
      displayTemplate,
      screenComposition,
      widgets,
      landscapeWidgets,
    })
    if (
      currentSnapshot !== layoutBaseline.current &&
      !(await confirm(t("admin.canvas.confirmClose")))
    )
      return
    setFullScreen(false)
  }

  function patchWidget(id: string, changes: Partial<CanvasWidget>) {
    const previous = widgets.find((widget) => widget.id === id)
    if (!previous || previous.locked) return
    const limits = canvasSizeLimits(previous)
    const next = {
      ...previous,
      ...changes,
      x: Math.max(0, changes.x ?? previous.x),
      y: Math.max(0, changes.y ?? previous.y),
      width: Math.max(
        limits.minWidth,
        Math.min(limits.maxWidth, changes.width ?? previous.width),
      ),
      height: Math.max(
        limits.minHeight,
        Math.min(limits.maxHeight, changes.height ?? previous.height),
      ),
      config: changes.config
        ? { ...previous.config, ...changes.config }
        : previous.config,
    }

    next.x = Math.min(next.x, 100 - next.width)
    next.y = Math.min(next.y, 100 - next.height)
    const others = widgets.filter((widget) => widget.id !== id)
    const placed = findCanvasPosition(next, others, 2, 1)
    if (!placed) return
    Object.assign(next, placed)
    setWidgets((current) =>
      current.map((widget) => (widget.id === id ? next : widget)),
    )
    const updateSource = (source: CanvasWidget[]) =>
      source.map((widget) =>
        widget.id === id
          ? {
              ...widget,
              ...(changes.name !== undefined ? { name: changes.name } : {}),
              ...(changes.lowVision !== undefined
                ? { lowVision: changes.lowVision }
                : {}),
              ...(changes.locked !== undefined
                ? { locked: changes.locked }
                : {}),
              ...(changes.hidden !== undefined
                ? { hidden: changes.hidden }
                : {}),
              ...(changes.config
                ? { config: { ...widget.config, ...changes.config } }
                : {}),
              ...(format === "landscape"
                ? {
                    x: next.x,
                    y: next.y,
                    width: next.width,
                    height: next.height,
                  }
                : {}),
            }
          : widget,
      )
    setLandscapeWidgets(updateSource)
    setMessage("")
  }

  function selectWeatherCity(city: WeatherCity) {
    if (!selected || selected.type !== "weather") return
    patchWidget(selected.id, {
      config: {
        location: city.label,
        country: city.country,
        latitude: city.latitude,
        longitude: city.longitude,
        geocodingId: city.id,
        locationMode: "city",
      },
    })
    setCitySearch(city.label)
    setCityResults([])
    setCitySearchState("idle")
  }

  function changeFormat(nextFormat: CanvasLayout["format"]) {
    if (nextFormat === format) return
    if (nextFormat === "portrait") {
      const portraitWidgets = reflowWidgets(widgets, 1, "portrait")
      if (widgets.length && portraitWidgets.length !== widgets.length) {
        setError(t("admin.canvas.errors.widgetMinSize"))
        return
      }
      setLandscapeWidgets(widgets)
      setWidgets(portraitWidgets)
    } else {
      const nextWidgets = landscapeWidgets.length
        ? landscapeWidgets
        : reflowWidgets(widgets, 1, "landscape")
      if (widgets.length && nextWidgets.length !== widgets.length) {
        setError(
          "Les widgets ne peuvent pas tous tenir dans ce format avec leur taille minimale.",
        )
        return
      }
      setWidgets(nextWidgets)
    }
    setFormat(nextFormat)
    setSelectedId("")
    setMenu(null)
    setError("")
    setMessage("")
  }

  function addWidget(type: WidgetType) {
    if (widgets.length >= 100) {
      setError(t("admin.canvas.errors.widgetLimit"))
      return
    }
    const initialWidget: CanvasWidget = {
      id: randomUuid(),
      type,
      name:
        type === "text"
          ? t("admin.canvas.widgetTypes.text")
          : t(`admin.canvas.widgetTypes.${widgetLabelKeys[type]}`),
      x: 4,
      y: 4,
      width: type === "calendar" || type === "media" ? 34 : 25,
      height: type === "calendar" ? 28 : 20,
      zIndex: widgets.length,
      flowOrder: widgets.length,
      columnSpan: 12,
      lowVision: false,
      locked: false,
      hidden: false,
      config: {},
    }
    const widget =
      layoutMode === "flow"
        ? initialWidget
        : findCanvasPosition(initialWidget, widgets)
    if (!widget) {
      setError(t("admin.canvas.errors.noWidgetSpace"))
      return
    }
    const sourceWidget =
      format === "portrait"
        ? layoutMode === "flow"
          ? initialWidget
          : findCanvasPosition(initialWidget, landscapeWidgets)
        : widget
    if (!sourceWidget) {
      setError(t("admin.canvas.errors.noLandscapeWidgetSpace"))
      return
    }
    setWidgets((current) => [...current, widget])
    setLandscapeWidgets((current) => [...current, sourceWidget])
    setSelectedId(widget.id)
    setMobilePanel("properties")
    setMessage("")
  }

  async function removeWidget(id: string) {
    const widget = widgets.find((item) => item.id === id)
    if (
      !widget ||
      !(await confirm(
        t("admin.canvas.confirmDeleteWidget", { name: widget.name }),
      ))
    )
      return
    setWidgets((current) => current.filter((widget) => widget.id !== id))
    setLandscapeWidgets((current) =>
      current.filter((widget) => widget.id !== id),
    )
    setSelectedId("")
    setMenu(null)
  }

  function copyWidget(widget: CanvasWidget) {
    setClipboardWidget(structuredClone(widget))
    setMessage(t("admin.canvas.widgetCopied"))
  }

  function duplicateWidget(source: CanvasWidget) {
    if (widgets.length >= 100) {
      setError(t("admin.canvas.errors.widgetLimit"))
      return
    }

    const id = randomUuid()
    const name = t("admin.canvas.copyName", { name: source.name }).slice(0, 180)
    const nextWidget: CanvasWidget = {
      ...structuredClone(source),
      id,
      name,
      x: Math.min(100 - source.width, source.x + 3),
      y: Math.min(100 - source.height, source.y + 3),
      zIndex: Math.max(-1, ...widgets.map((widget) => widget.zIndex)) + 1,
      flowOrder:
        Math.max(
          -1,
          ...widgets.map((widget) => widget.flowOrder ?? widget.zIndex),
        ) + 1,
    }
    const placedWidget =
      layoutMode === "flow"
        ? nextWidget
        : findCanvasPosition(nextWidget, widgets)
    const landscapeSource =
      landscapeWidgets.find((widget) => widget.id === source.id) || source
    const landscapeCopy = {
      ...structuredClone(landscapeSource),
      id,
      name,
      x: Math.min(100 - landscapeSource.width, landscapeSource.x + 3),
      y: Math.min(100 - landscapeSource.height, landscapeSource.y + 3),
      zIndex:
        Math.max(-1, ...landscapeWidgets.map((widget) => widget.zIndex)) + 1,
      flowOrder:
        Math.max(
          -1,
          ...landscapeWidgets.map(
            (widget) => widget.flowOrder ?? widget.zIndex,
          ),
        ) + 1,
    }
    const placedLandscapeCopy =
      layoutMode === "flow"
        ? landscapeCopy
        : findCanvasPosition(landscapeCopy, landscapeWidgets)

    if (!placedWidget || !placedLandscapeCopy) {
      setError(t("admin.canvas.errors.noWidgetSpace"))
      return
    }

    setWidgets((current) => [...current, placedWidget])
    setLandscapeWidgets((current) => [...current, placedLandscapeCopy])
    setSelectedId(id)
    setMobilePanel("properties")
    setMenu(null)
    setError("")
    setMessage("")
  }

  function pasteWidget() {
    if (clipboardWidget) duplicateWidget(clipboardWidget)
  }

  function cutWidget(widget: CanvasWidget) {
    setClipboardWidget(structuredClone(widget))
    removeWidget(widget.id)
  }

  function contextMenuPosition(
    clientX: number,
    clientY: number,
  ): [number, number] {
    const bounds = stageRef.current?.getBoundingClientRect()
    if (!bounds) return [0, 0] as [number, number]
    const menuWidth = Math.min(192, bounds.width - 16)
    const menuHeight = Math.min(240, bounds.height - 16)
    return [
      Math.max(8, Math.min(clientX - bounds.left, bounds.width - menuWidth - 8)),
      Math.max(8, Math.min(clientY - bounds.top, bounds.height - menuHeight - 8)),
    ]
  }

  function cancelLongPress() {
    if (longPress.current) window.clearTimeout(longPress.current.timer)
    longPress.current = null
  }

  function handleWidgetPointerDown(
    event: PointerEvent<HTMLDivElement>,
    widget: CanvasWidget,
  ) {
    if (event.pointerType === "touch") {
      cancelLongPress()
      const pointerX = event.clientX
      const pointerY = event.clientY
      const timer = window.setTimeout(() => {
        setSelectedId(widget.id)
        setMenu(contextMenuPosition(pointerX, pointerY))
        longPress.current = null
      }, 550)
      longPress.current = { timer, pointerX, pointerY }
    }
    startGesture(event, widget, "move")
  }

  function handleStagePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    setSelectedId("")
    setMenu(null)
    if (event.pointerType !== "touch") return

    cancelLongPress()
    const pointerX = event.clientX
    const pointerY = event.clientY
    const timer = window.setTimeout(() => {
      setSelectedId("")
      setMenu(contextMenuPosition(pointerX, pointerY))
      longPress.current = null
    }, 550)
    longPress.current = { timer, pointerX, pointerY }
  }

  function moveLayer(id: string, destination: "front" | "back") {
    const ordered = [...widgets].sort(
      (left, right) => left.zIndex - right.zIndex,
    )
    const index = ordered.findIndex((widget) => widget.id === id)
    if (index < 0) return
    const [widget] = ordered.splice(index, 1)
    ordered.splice(destination === "front" ? ordered.length : 0, 0, widget)
    const layered = ordered.map((item, zIndex) => ({ ...item, zIndex }))
    setWidgets(layered)
    setLandscapeWidgets((source) =>
      source.map((item) => ({
        ...item,
        zIndex:
          layered.find((candidate) => candidate.id === item.id)?.zIndex ??
          item.zIndex,
      })),
    )
    setMessage("")
  }

  function moveFlowOrder(id: string, direction: -1 | 1) {
    const ordered = [...widgets].sort(
      (left, right) => (left.flowOrder ?? left.zIndex) - (right.flowOrder ?? right.zIndex),
    )
    const index = ordered.findIndex((widget) => widget.id === id)
    const target = index + direction
    if (index < 0 || target < 0 || target >= ordered.length) return
    ;[ordered[index], ordered[target]] = [ordered[target], ordered[index]]
    const orderById = new Map(
      ordered.map((widget, flowOrder) => [widget.id, flowOrder]),
    )
    setWidgets((current) =>
      current.map((widget) => ({
        ...widget,
        flowOrder: orderById.get(widget.id) ?? widget.flowOrder ?? widget.zIndex,
      })),
    )
    setLandscapeWidgets((current) =>
      current.map((widget) => ({
        ...widget,
        flowOrder: orderById.get(widget.id) ?? widget.flowOrder ?? widget.zIndex,
      })),
    )
    setMessage("")
  }

  function setWidgetColumnSpan(id: string, value: string) {
    const columnSpan = Number(value) as 3 | 4 | 6 | 12
    if (![3, 4, 6, 12].includes(columnSpan)) return
    setWidgets((current) =>
      current.map((widget) =>
        widget.id === id ? { ...widget, columnSpan } : widget,
      ),
    )
    setLandscapeWidgets((current) =>
      current.map((widget) =>
        widget.id === id ? { ...widget, columnSpan } : widget,
      ),
    )
    setMessage("")
  }

  function startGesture(
    event: PointerEvent<HTMLElement>,
    widget: CanvasWidget,
    mode: "move" | "resize",
  ) {
    if (
      preview ||
      layoutMode === "flow" ||
      widget.locked ||
      event.button !== 0 ||
      !stageRef.current
    )
      return
    event.preventDefault()
    event.stopPropagation()
    setSelectedId(widget.id)
    const bounds = stageRef.current.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    stageRef.current.setPointerCapture(event.pointerId)
    gesture.current = {
      id: widget.id,
      mode,
      pointerX: event.clientX,
      pointerY: event.clientY,
      x: widget.x,
      y: widget.y,
      width: widget.width,
      height: widget.height,
    }
  }

  function updateGesture(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current
    const bounds = stageRef.current?.getBoundingClientRect()
    if (!current || !bounds?.width || !bounds.height) return
    const dx = ((event.clientX - current.pointerX) / bounds.width) * 100
    const dy = ((event.clientY - current.pointerY) / bounds.height) * 100
    if (current.mode === "move") {
      const position = {
        x: snapCanvasCoordinate(current.x + dx, current.width, gridStep),
        y: snapCanvasCoordinate(current.y + dy, current.height, gridStep),
      }
      patchWidget(current.id, {
        ...position,
      })
    } else {
      const widget = widgets.find((item) => item.id === current.id)
      if (!widget) return
      const limits = canvasSizeLimits(widget)
      patchWidget(current.id, {
        width: Math.min(
          limits.maxWidth,
          100 - current.x,
          Math.max(
            limits.minWidth,
            snapCanvasCoordinate(
              current.width + dx,
              current.x,
              gridStep,
              limits.minWidth,
            ),
          ),
        ),
        height: Math.min(
          limits.maxHeight,
          100 - current.y,
          Math.max(
            limits.minHeight,
            snapCanvasCoordinate(
              current.height + dy,
              current.y,
              gridStep,
              limits.minHeight,
            ),
          ),
        ),
      })
    }
  }

  function setNumber(
    widget: CanvasWidget,
    key: "x" | "y" | "width" | "height",
    raw: string,
  ) {
    const value = Number(raw)
    if (!Number.isFinite(value)) return
    const limits = canvasSizeLimits(widget)
    const minimum =
      key === "width"
        ? limits.minWidth
        : key === "height"
          ? limits.minHeight
          : 0
    const maximum =
      key === "x"
        ? 100 - widget.width
        : key === "y"
          ? 100 - widget.height
          : key === "width"
            ? Math.min(limits.maxWidth, 100 - widget.x)
            : Math.min(limits.maxHeight, 100 - widget.y)
    const proposed = {
      [key]: Math.max(minimum, Math.min(maximum, value)),
    } as Partial<CanvasWidget>
    patchWidget(widget.id, proposed)
  }

  function handleWidgetKeyDown(
    event: KeyboardEvent<HTMLDivElement>,
    widget: CanvasWidget,
  ) {
    if (preview) return
    setSelectedId(widget.id)
    if (
      event.key === "ContextMenu" ||
      (event.shiftKey && event.key === "F10")
    ) {
      event.preventDefault()
      const widgetElement = event.currentTarget.getBoundingClientRect()
      const stage = stageRef.current?.getBoundingClientRect()
      if (stage) {
        setMenu(
          contextMenuPosition(
            widgetElement.left + 12,
            widgetElement.top + 12,
          ),
        )
      }
      return
    }
    if (widget.locked) return
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault()
      removeWidget(widget.id)
      return
    }
    if (layoutMode === "flow") return
    const step = (gridStep || 1) * (event.shiftKey ? 5 : 1)
    const resizeHandleFocused =
      event.target instanceof HTMLElement &&
      event.target.classList.contains("canvas-widget__resize")
    if (
      (event.altKey || resizeHandleFocused) &&
      ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
    ) {
      event.preventDefault()
      const limits = canvasSizeLimits(widget)
      const resizeStep = step
      const sizeChange =
        event.key === "ArrowLeft"
          ? { width: widget.width - resizeStep }
          : event.key === "ArrowRight"
            ? { width: widget.width + resizeStep }
            : event.key === "ArrowUp"
              ? { height: widget.height - resizeStep }
              : { height: widget.height + resizeStep }
      patchWidget(widget.id, {
        width: Math.max(
          limits.minWidth,
          Math.min(
            limits.maxWidth,
            100 - widget.x,
            sizeChange.width ?? widget.width,
          ),
        ),
        height: Math.max(
          limits.minHeight,
          Math.min(
            limits.maxHeight,
            100 - widget.y,
            sizeChange.height ?? widget.height,
          ),
        ),
      })
      return
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault()
      patchWidget(widget.id, {
        x: snapCanvasCoordinate(widget.x - step, widget.width, gridStep),
      })
    } else if (event.key === "ArrowRight") {
      event.preventDefault()
      patchWidget(widget.id, {
        x: snapCanvasCoordinate(widget.x + step, widget.width, gridStep),
      })
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      patchWidget(widget.id, {
        y: snapCanvasCoordinate(widget.y - step, widget.height, gridStep),
      })
    } else if (event.key === "ArrowDown") {
      event.preventDefault()
      patchWidget(widget.id, {
        y: snapCanvasCoordinate(widget.y + step, widget.height, gridStep),
      })
    }
  }

  async function saveLayout(
    automatic = false,
    saveAsCopy = false,
  ): Promise<string | null> {
    if (!layoutName.trim()) {
      setError(t("admin.canvas.errors.layoutNameRequired"))
      return null
    }
    const nameToSave = saveAsCopy
      ? `${layoutName.trim()}${t("admin.canvas.copySuffix")}`
      : layoutName.trim()
    const idToSave = saveAsCopy ? "" : layoutId
    setSaving(true)
    setError("")
    setMessage("")
    setSaveConflict(false)
    try {
      if (
        layoutMode === "freeform" &&
        (widgets.some((widget) => !validCanvasBox(widget, widgets)) ||
          landscapeWidgets.some((widget) =>
            !validCanvasBox(widget, landscapeWidgets),
          ))
      ) {
        setError(t("admin.canvas.errors.widgetBounds"))
        return null
      }
      const response = await api.create("layouts", {
        ...(idToSave
          ? {
              id: idToSave,
              ...(currentLayout?.version !== undefined
                ? { version: currentLayout.version }
                : {}),
            }
          : {}),
        name: nameToSave,
        data: {
          schemaVersion: 1,
          format,
          layoutMode,
          displayTemplate,
          screenComposition,
          resolution:
            format === "portrait"
              ? { width: 1080, height: 1920 }
              : { width: 1920, height: 1080 },
          widgets,
          ...(format === "portrait" ? { landscapeWidgets } : {}),
          state: "draft",
        },
      })
      const record = isRecord(response.record) ? response.record : response
      const layout = readLayout(record)
      if (!layout)
        throw new Error(t("admin.canvas.errors.invalidSaveResponse"))
      setLayouts((current) => [
        layout,
        ...current.filter((item) => item.id !== layout.id),
      ])
      setLayoutName(nameToSave)
      setLayoutId(layout.id)
      setAutoSaveRetry(null)
      layoutBaseline.current = JSON.stringify({
        id: layout.id,
        name: layout.name,
        format,
        layoutMode,
        displayTemplate,
        screenComposition,
        widgets,
        landscapeWidgets,
      })
      setError("")
      setMessage(
        t(
          automatic
            ? "admin.canvas.autoSaved"
            : "admin.canvas.saved",
        ),
      )
      return layout.id
    } catch (caught) {
      setAutoSaveRetry(null)
      if (
        caught instanceof ApiError &&
        caught.code === "RESOURCE_VERSION_CONFLICT"
      ) {
        setSaveConflict(true)
        setError(t("admin.canvas.errors.versionConflict"))
        return null
      }
      if (
        automatic &&
        caught instanceof ApiError &&
        isAutoSaveRetryable(caught.kind)
      ) {
        const snapshot = JSON.stringify({
          id: layoutId,
          name: layoutName,
          format,
          layoutMode,
          displayTemplate,
          screenComposition,
          widgets,
          landscapeWidgets,
        })
        const previousAttempts =
          autoSaveRetry?.snapshot === snapshot ? autoSaveRetry.attempt : 0
        if (previousAttempts < 3) {
          setAutoSaveRetry({
            snapshot,
            attempt: previousAttempts + 1,
          })
        }
      }
      setError(
        caught instanceof Error
          ? caught.message
          : t("admin.canvas.errors.saveFailed"),
      )
      return null
    } finally {
      setSaving(false)
    }
  }

  async function publishLayout() {
    const id = await saveLayout()
    if (!id) return
    setPublishing(true)
    setError("")
    setMessage("")
    try {
      const record = await api.publishLayout(id)
      const publishedAt =
        typeof record.publishedAt === "string" ? record.publishedAt : null
      setLayouts((current) =>
        current.map((layout) =>
          layout.id === id
            ? {
                ...layout,
                publishedAt,
                version:
                  typeof record.version === "number"
                    ? record.version
                    : layout.version,
                publishedVersion:
                  typeof record.publishedVersion === "number"
                    ? record.publishedVersion
                    : layout.version,
              }
            : layout,
        ),
      )
      setMessage(t("admin.canvas.published"))
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : t("admin.canvas.errors.publishFailed"),
      )
    } finally {
      setPublishing(false)
    }
  }

  return (
    <section
      className={`canvas-editor ${
        fullScreen ? "canvas-editor--immersive" : ""
      }`}
      onKeyDown={(event) => {
        if (event.key === "Escape" && menu) {
          event.preventDefault()
          setMenu(null)
          return
        }
        if (
          event.target instanceof HTMLElement &&
          event.target.closest("input, textarea, select, [contenteditable='true']")
        )
          return
        if (!(event.metaKey || event.ctrlKey)) return
        const key = event.key.toLowerCase()
        const selectedWidget = widgets.find((widget) => widget.id === selectedId)
        if (key === "z") {
          event.preventDefault()
          if (event.shiftKey) redo()
          else undo()
          return
        }
        if (key === "y") {
          event.preventDefault()
          redo()
          return
        }
        if (!selectedWidget || preview) return
        if (key === "c") {
          event.preventDefault()
          copyWidget(selectedWidget)
        } else if (key === "x") {
          event.preventDefault()
          cutWidget(selectedWidget)
        } else if (key === "v") {
          if (!clipboardWidget) return
          event.preventDefault()
          pasteWidget()
        } else if (key === "d") {
          event.preventDefault()
          duplicateWidget(selectedWidget)
        }
      }}
    >
      <p
        className="canvas-editor__small-screen-notice"
        role="status"
        aria-live="polite"
      >
        {t("admin.canvas.smallScreenNotice")}
      </p>
      <header className="canvas-workspace-heading">
        <div className="canvas-workspace-heading__title">
          <span>{t("admin.nav.layouts")}</span>
          <span aria-hidden="true">/</span>
          <strong>{layoutName || t("admin.canvas.newLayout")}</strong>
        </div>
        <nav
          className="canvas-workspace-heading__nav"
          aria-label={t("admin.canvas.workspaceNavigation")}
        >
          <button
            type="button"
            aria-pressed={mobilePanel === "canvas"}
            className={mobilePanel === "canvas" ? "is-active" : ""}
            onClick={() => {
              setPreview(false)
              setMenu(null)
              setMobilePanel("canvas")
            }}
          >
            {t("admin.canvas.mobilePanels.canvas")}
          </button>
          <button
            type="button"
            aria-pressed={mobilePanel === "library" && libraryTab === "widgets"}
            className={
              mobilePanel === "library" && libraryTab === "widgets"
                ? "is-active"
                : ""
            }
            onClick={() => {
              setLibraryTab("widgets")
              setMobilePanel("library")
            }}
          >
            {t("admin.canvas.mobilePanels.library")}
          </button>
          <button
            type="button"
            aria-pressed={mobilePanel === "library" && libraryTab === "layers"}
            className={
              mobilePanel === "library" && libraryTab === "layers"
                ? "is-active"
                : ""
            }
            onClick={() => {
              setLibraryTab("layers")
              setMobilePanel("library")
            }}
          >
            <Layers3 aria-hidden="true" />
            {t("admin.canvas.layers")}
          </button>
        </nav>
        <div className="canvas-workspace-heading__meta">
          <span>{format === "portrait" ? "9:16" : "16:9"}</span>
          <span>{t("admin.canvas.widgetsCount", { count: widgets.length })}</span>
        </div>
      </header>
      <div className="canvas-toolbar">
        <div className="canvas-toolbar__status">
          <Badge
            tone={
              hasUnsavedChanges || hasUnpublishedDraft || !layoutId
                ? "warning"
                : "accent"
            }
          >
            {loadingLayouts
              ? t("admin.canvas.loadingLayouts")
              : saving
                ? t("admin.canvas.saving")
                : layoutId
                  ? hasUnsavedChanges
                    ? t("admin.canvas.unsavedChanges")
                    : hasUnpublishedDraft
                      ? t("admin.canvas.unpublishedDraft")
                      : currentLayout?.publishedAt
                        ? t("admin.canvas.layoutPublished")
                        : t("admin.canvas.layoutLoaded")
                  : layouts.length
                    ? t("admin.canvas.newLayout")
                    : t("admin.canvas.newLayoutNoTemplates")}
          </Badge>
        </div>
        <Text as="h2">{t("admin.canvas.editor")}</Text>
        <div className="button-row canvas-toolbar__actions">
          <Button
            variant="ghost"
            disabled={!canUndo || saving || publishing}
            onClick={undo}
            aria-label={t("admin.canvas.undo")}
            title={`${t("admin.canvas.undo")} · Ctrl/Cmd+Z`}
          >
            <Undo2 aria-hidden="true" />
            {t("admin.canvas.undo")}
          </Button>
          <Button
            variant="ghost"
            disabled={!canRedo || saving || publishing}
            onClick={redo}
            aria-label={t("admin.canvas.redo")}
            title={`${t("admin.canvas.redo")} · Ctrl/Cmd+Shift+Z`}
          >
            <Redo2 aria-hidden="true" />
            {t("admin.canvas.redo")}
          </Button>
          <Field label={t("admin.canvas.layout")}>
            <Select
              aria-label={t("admin.canvas.chooseLayout")}
              value={layoutId}
              onChange={async (event) => {
                const layout =
                  layouts.find((item) => item.id === event.target.value) || null
                const currentSnapshot = JSON.stringify({
                  id: layoutId,
                  name: layoutName,
                  format,
                  layoutMode,
                  displayTemplate,
                  screenComposition,
                  widgets,
                  landscapeWidgets,
                })
                if (
                  currentSnapshot !== layoutBaseline.current &&
                  !(await confirm(t("admin.canvas.confirmSwitchLayout")))
                ) {
                  event.target.value = layoutId
                  return
                }
                selectLayout(layout)
              }}
            >
              <option value="">{t("admin.canvas.newLayout")}</option>
              {layouts.map((layout) => (
                <option key={layout.id} value={layout.id}>
                  {layout.name}
                </option>
              ))}
            </Select>
          </Field>
          <Button
            variant="ghost"
            onClick={() =>
              setPreview((value) => {
                setMenu(null)
                return !value
              })
            }
          >
            {preview
              ? t("admin.canvas.resumeEditing")
              : t("admin.canvas.playerPreview")}
          </Button>
          {!fullScreen ? (
            <Button
              variant="secondary"
              icon={<Maximize2 aria-hidden="true" />}
              onClick={() => setFullScreen(true)}
            >
              {t("admin.canvas.fullScreen")}
            </Button>
          ) : null}
          {fullScreen ? (
            <IconButton
              label={t("admin.canvas.exitFullScreen")}
              onClick={closeEditor}
            >
              <X aria-hidden="true" />
            </IconButton>
          ) : null}
          <Button
            variant="secondary"
            disabled={saving || publishing || loadingLayouts}
            onClick={() => void saveLayout()}
          >
            {saving ? t("admin.canvas.saving") : t("common.save")}
          </Button>
          <Button
            variant="primary"
            disabled={saving || publishing || loadingLayouts}
            onClick={publishLayout}
          >
            {publishing ? t("admin.canvas.publishing") : t("admin.canvas.publish")}
          </Button>
        </div>
      </div>
      <details className="canvas-settings-disclosure">
        <summary>
          <span>{t("admin.canvas.layoutSettings")}</span>
          <span aria-hidden="true">⌄</span>
        </summary>
        <div className="canvas-toolbar canvas-toolbar--details">
        <Field label={t("admin.canvas.layoutName")}>
          <Input
            value={layoutName}
            onChange={(event) => setLayoutName(event.target.value)}
            placeholder={t("admin.canvas.nameComposition")}
          />
        </Field>
        <Field label={t("admin.canvas.format")}>
          <Select
            value={format}
            onChange={(event) =>
              changeFormat(
                event.target.value === "portrait" ? "portrait" : "landscape",
              )
            }
          >
            <option value="landscape">{t("admin.canvas.landscape")}</option>
            <option value="portrait">{t("admin.canvas.portrait")}</option>
          </Select>
        </Field>
        <Field label={t("admin.canvas.layoutMode")}>
          <Select
            value={layoutMode}
            onChange={(event) => {
              const nextMode =
                event.target.value === "flow" ? "flow" : "freeform"
              setLayoutMode(nextMode)
              if (nextMode === "flow") {
                const ordered = [...widgets].sort(
                  (left, right) => left.zIndex - right.zIndex,
                )
                const orders = new Map(
                  ordered.map((widget, index) => [widget.id, index]),
                )
                const withFlow = (source: CanvasWidget[]) =>
                  source.map((widget) => ({
                    ...widget,
                    flowOrder: orders.get(widget.id) ?? widget.zIndex,
                    columnSpan: widget.columnSpan || 12,
                  }))
                setWidgets(withFlow(widgets))
                setLandscapeWidgets(withFlow(landscapeWidgets))
              }
            }}
          >
            <option value="freeform">{t("admin.canvas.freeformMode")}</option>
            <option value="flow">{t("admin.canvas.responsiveFlowMode")}</option>
          </Select>
        </Field>
        <Field label={t("admin.canvas.displayStyle")}>
          <Select
            value={displayTemplate}
            onChange={(event) =>
              setDisplayTemplate(
                event.target.value === "low-vision" ? "low-vision" : "classic",
              )
            }
          >
            <option value="classic">{t("admin.canvas.classic")}</option>
            <option value="low-vision">{t("admin.canvas.lowVisionMode")}</option>
          </Select>
        </Field>
        <Field label={t("admin.canvas.composition")}>
          <Select
            value={screenComposition}
            onChange={(event) =>
              setScreenComposition(
                event.target.value === "mixed" ? "mixed" : "calendar",
              )
            }
          >
            <option value="calendar">{t("admin.canvas.roomCalendar")}</option>
            <option value="mixed">{t("admin.canvas.mixedComposition")}</option>
          </Select>
        </Field>
        <Field label={t("admin.canvas.applyTemplate")}>
          <Select
            value=""
            disabled={!templates.length}
            onChange={(event) => {
              const template = templates.find(
                (item) => item.id === event.target.value,
              )
              if (template) applyTemplate(template)
            }}
          >
            <option value="">
              {templates.length
                ? t("admin.canvas.chooseTemplate")
                : t("admin.canvas.noTemplates")}
            </option>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("admin.canvas.alignmentGrid")}>
          <Select
            value={gridStep}
            disabled={layoutMode === "flow"}
            onChange={(event) => setGridStep(Number(event.target.value))}
          >
            <option value="0">{t("admin.canvas.gridDisabled")}</option>
            <option value="1">{t("admin.canvas.gridFine")}</option>
            <option value="5">{t("admin.canvas.gridStandard")}</option>
            <option value="10">{t("admin.canvas.gridLarge")}</option>
          </Select>
        </Field>
        {preview ? (
          <Field label={t("admin.canvas.previewWidth")}>
            <Select
              value={previewWidth}
              onChange={(event) =>
                setPreviewWidth(
                  event.target.value === "narrow" ? "narrow" : "wide",
                )
              }
            >
              <option value="wide">{t("admin.canvas.widePreview")}</option>
              <option value="narrow">{t("admin.canvas.narrowPreview")}</option>
            </Select>
          </Field>
        ) : null}
        </div>
      </details>
      <nav
        className="canvas-mobile-nav"
        aria-label={t("admin.canvas.mobileNavigation")}
      >
        {(["properties", "widgets", "layers"] as const).map((panel) => (
          <Button
            key={panel}
            variant={
              (panel === "properties" && mobilePanel === "properties") ||
              (panel === "widgets" &&
                mobilePanel === "library" &&
                libraryTab === "widgets") ||
              (panel === "layers" &&
                mobilePanel === "library" &&
                libraryTab === "layers")
                ? "primary"
                : "secondary"
            }
            aria-pressed={
              (panel === "properties" && mobilePanel === "properties") ||
              (panel === "widgets" &&
                mobilePanel === "library" &&
                libraryTab === "widgets") ||
              (panel === "layers" &&
                mobilePanel === "library" &&
                libraryTab === "layers")
            }
            onClick={() => {
              if (panel === "properties") {
                setMobilePanel("properties")
                return
              }
              setLibraryTab(panel)
              setMobilePanel("library")
            }}
          >
            {panel === "properties"
              ? t("admin.canvas.mobilePanels.properties")
              : panel === "widgets"
                ? t("admin.canvas.mobilePanels.library")
                : t("admin.canvas.layers")}
          </Button>
        ))}
      </nav>
      {error || message ? (
        <div
          className="canvas-toast-region"
          role={error ? "alert" : "status"}
          aria-live={error ? "assertive" : "polite"}
        >
          {error ? (
            <Notice tone="danger" title={t("admin.canvas.error")}>
              {error}
              {saveConflict ? (
                <Button
                  variant="secondary"
                  disabled={saving || publishing}
                  onClick={() => void saveLayout(false, true)}
                >
                  {t("admin.canvas.saveConflictCopy")}
                </Button>
              ) : null}
            </Notice>
          ) : (
            <Notice tone="success" title={t("admin.canvas.done")}>
              {message}
            </Notice>
          )}
        </div>
      ) : null}
      {templateLoadError ? (
        <div className="canvas-toast-region" role="alert">
          <Notice tone="danger" title={t("admin.canvas.templatesUnavailable")}>
            {templateLoadError}
          </Notice>
        </div>
      ) : null}
      <div className={`canvas-layout canvas-layout--mobile-${mobilePanel}`}>
        <aside className="widget-library" id="canvas-widget-library">
          <div className="widget-library__heading">
            <Text as="h3">
              {libraryTab === "widgets"
                ? t("admin.canvas.addWidget")
                : t("admin.canvas.layers")}
            </Text>
            <span>{widgets.length}</span>
          </div>
          <div
            className="widget-library__tabs"
            role="group"
            aria-label={t("admin.canvas.libraryNavigation")}
          >
            <button
              id="canvas-library-widgets-tab"
              type="button"
              aria-pressed={libraryTab === "widgets"}
              aria-controls="canvas-library-content"
              className={libraryTab === "widgets" ? "is-active" : ""}
              onClick={() => setLibraryTab("widgets")}
            >
              <Plus aria-hidden="true" />
              {t("admin.canvas.mobilePanels.library")}
            </button>
            <button
              id="canvas-library-layers-tab"
              type="button"
              aria-pressed={libraryTab === "layers"}
              aria-controls="canvas-library-content"
              className={libraryTab === "layers" ? "is-active" : ""}
              onClick={() => setLibraryTab("layers")}
            >
              <Layers3 aria-hidden="true" />
              {t("admin.canvas.layers")}
            </button>
          </div>
          <div
            className="widget-library__content"
            id="canvas-library-content"
          >
            {libraryTab === "widgets" ? (
              <div className="widget-library__items">
                {widgetTypes.map((type) => (
                  <Button
                    key={type}
                    variant="ghost"
                    icon={<Plus aria-hidden="true" />}
                    disabled={widgets.length >= 100}
                    onClick={() => addWidget(type)}
                  >
                    {t(`admin.canvas.widgetTypes.${widgetLabelKeys[type]}`)}
                  </Button>
                ))}
              </div>
            ) : orderedWidgets.length ? (
              <ol className="canvas-layer-list">
                {[...orderedWidgets].reverse().map((widget) => (
                  <li key={widget.id}>
                    <button
                      type="button"
                      className={
                        selectedId === widget.id ? "is-selected" : ""
                      }
                      aria-current={selectedId === widget.id ? "true" : undefined}
                      onClick={() => {
                        setSelectedId(widget.id)
                        setMobilePanel("properties")
                      }}
                    >
                      <span className="canvas-layer-list__index">
                        {widget.zIndex + 1}
                      </span>
                      <span className="canvas-layer-list__name">
                        <strong>{widget.name}</strong>
                        <small>
                          {t(
                            `admin.canvas.widgetTypes.${widgetLabelKeys[widget.type]}`,
                          )}
                        </small>
                      </span>
                      {widget.hidden ? (
                        <EyeOff aria-label={t("admin.canvas.hidden")} />
                      ) : null}
                      {widget.locked ? (
                        <Lock aria-label={t("admin.canvas.widgetLocked")} />
                      ) : null}
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="canvas-layer-list__empty">
                {t("admin.canvas.emptyLayers")}
              </p>
            )}
          </div>
        </aside>
        <div
          id="canvas-composition"
          className={`canvas-stage ${
            preview && previewWidth === "narrow"
              ? "canvas-stage--narrow-preview"
              : ""
          }`}
        >
          <div
            ref={stageRef}
            className={`canvas-stage__screen ${
              preview ? "is-preview" : ""
            } canvas-stage__screen--${displayTemplate} ${
              layoutMode === "flow" ? "canvas-stage__screen--flow" : ""
            } ${
              preview && previewWidth === "narrow"
                ? "canvas-stage__screen--narrow-preview"
                : ""
            }`}
            data-display-template={displayTemplate}
            data-screen-composition={screenComposition}
            data-layout-mode={layoutMode}
            style={{
              aspectRatio:
                preview && previewWidth === "narrow"
                  ? "9 / 16"
                  : format === "portrait"
                    ? "9 / 16"
                    : "16 / 9",
              backgroundImage:
                gridStep > 0
                  ? "radial-gradient(var(--border) 1px, transparent 1px)"
                  : "none",
              backgroundSize:
                gridStep > 0 ? `${gridStep}% ${gridStep}%` : undefined,
            }}
            onPointerMove={(event) => {
              if (
                longPress.current &&
                Math.hypot(
                  event.clientX - longPress.current.pointerX,
                  event.clientY - longPress.current.pointerY,
                ) > 10
              ) {
                cancelLongPress()
              }
              updateGesture(event)
            }}
            onPointerUp={() => {
              cancelLongPress()
              gesture.current = null
            }}
            onPointerCancel={() => {
              cancelLongPress()
              gesture.current = null
            }}
            onPointerDown={handleStagePointerDown}
            onContextMenu={(event) => {
              if (event.target !== event.currentTarget || preview) return
              event.preventDefault()
              setSelectedId("")
              setMenu(contextMenuPosition(event.clientX, event.clientY))
            }}
          >
            {renderedWidgets.map((widget) => (
              <div
                key={widget.id}
                data-widget-id={widget.id}
                className={`canvas-widget canvas-widget--${widget.type} ${
                  widget.lowVision || displayTemplate === "low-vision"
                    ? "is-low-vision canvas-widget--low-vision"
                    : ""
                } ${selectedId === widget.id ? "is-selected" : ""} ${
                  widget.hidden ? "is-hidden" : ""
                } ${widget.locked ? "is-locked" : ""}`}
                style={{
                  ...(layoutMode === "flow"
                    ? {
                        gridColumn: `span ${
                          preview && previewWidth === "narrow"
                            ? widget.columnSpan === 12
                              ? 4
                              : widget.columnSpan === 6
                                ? 3
                                : widget.columnSpan === 4
                                  ? 2
                                  : 1
                            : widget.columnSpan || 12
                        }`,
                        order: widget.flowOrder ?? widget.zIndex,
                        zIndex: widget.flowOrder ?? widget.zIndex,
                      }
                    : {
                        left: `${widget.x}%`,
                        top: `${widget.y}%`,
                        width: `${widget.width}%`,
                        height: `${widget.height}%`,
                        zIndex: widget.zIndex,
                      }),
                }}
                role="group"
                aria-label={widget.name}
                aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown Delete"
                title={t("admin.canvas.moveResizeHelp")}
                tabIndex={preview ? -1 : 0}
                onClick={() => {
                  if (!preview) setSelectedId(widget.id)
                }}
                onPointerDown={(event) =>
                  handleWidgetPointerDown(event, widget)
                }
                onKeyDown={(event) => handleWidgetKeyDown(event, widget)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  if (preview) return
                  setSelectedId(widget.id)
                  const bounds = stageRef.current?.getBoundingClientRect()
                  if (bounds)
                    setMenu(
                      contextMenuPosition(event.clientX, event.clientY),
                    )
                }}
              >
                <WidgetPreview widget={widget} />
                {!preview && selectedId === widget.id ? (
                  <div className="canvas-widget__controls">
                    <button
                      type="button"
                      className={`canvas-widget__control ${
                        widget.hidden ? "is-on" : ""
                      }`}
                      aria-pressed={widget.hidden}
                      aria-label={
                        widget.hidden
                          ? t("admin.canvas.showWidget", { name: widget.name })
                          : t("admin.canvas.hideWidget", { name: widget.name })
                      }
                      onClick={(event) => {
                        event.stopPropagation()
                        toggleWidgetFlag(widget.id, "hidden")
                      }}
                      onPointerDown={(event) => event.stopPropagation()}
                      title={
                        widget.hidden
                          ? t("admin.canvas.show")
                          : t("admin.canvas.hide")
                      }
                    >
                      {widget.hidden ? (
                        <EyeOff aria-hidden="true" />
                      ) : (
                        <Eye aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      className={`canvas-widget__control ${
                        widget.locked ? "is-on" : ""
                      }`}
                      aria-pressed={widget.locked}
                      aria-label={
                        widget.locked
                          ? t("admin.canvas.unlockWidget", {
                              name: widget.name,
                            })
                          : t("admin.canvas.lockWidget", {
                              name: widget.name,
                            })
                      }
                      onClick={(event) => {
                        event.stopPropagation()
                        toggleWidgetFlag(widget.id, "locked")
                      }}
                      onPointerDown={(event) => event.stopPropagation()}
                      title={
                        widget.locked
                          ? t("admin.canvas.unlock")
                          : t("admin.canvas.lock")
                      }
                    >
                      {widget.locked ? (
                        <Lock aria-hidden="true" />
                      ) : (
                        <Unlock aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      className="canvas-widget__control"
                      aria-label={t("admin.canvas.moreActions", {
                        name: widget.name,
                      })}
                      onClick={(event) => {
                        event.stopPropagation()
                        const bounds =
                          event.currentTarget.parentElement?.parentElement?.getBoundingClientRect()
                        if (bounds)
                          setMenu(
                            contextMenuPosition(bounds.right, bounds.bottom),
                          )
                      }}
                      onPointerDown={(event) => event.stopPropagation()}
                      title={t("admin.canvas.moreActionsShort")}
                    >
                      <MoreHorizontal aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={widget.lowVision}
                      aria-label={`${
                        widget.lowVision
                          ? t("admin.canvas.disable")
                          : t("admin.canvas.enable")
                      } ${t("admin.canvas.lowVisionFor", { name: widget.name })}`}
                      className={`canvas-widget__vision-toggle ${
                        widget.lowVision ? "is-on" : ""
                      }`}
                      disabled={widget.locked}
                      onClick={(event) => {
                        event.stopPropagation()
                        patchWidget(widget.id, {
                          lowVision: !widget.lowVision,
                        })
                      }}
                      onPointerDown={(event) => event.stopPropagation()}
                      title={`${t("admin.canvas.lowVisionMode")} : ${
                        widget.lowVision
                          ? t("admin.canvas.enabled")
                          : t("admin.canvas.disabled")
                      }`}
                    >
                      <Eye aria-hidden="true" />
                      <span>{widget.lowVision ? "Aa+" : "Aa"}</span>
                    </button>
                  </div>
                ) : null}
                {widget.hidden && !preview ? (
                  <span className="canvas-widget__hidden-label">
                    {t("admin.canvas.hidden")}
                  </span>
                ) : null}
                {!preview && selectedId === widget.id && !widget.locked ? (
                  <button
                    type="button"
                    className="canvas-widget__resize"
                    aria-label={t("admin.canvas.resizeWidget", {
                      name: widget.name,
                    })}
                    onPointerDown={(event) =>
                      startGesture(event, widget, "resize")
                    }
                  />
                ) : null}
              </div>
            ))}
            {renderedWidgets.length === 0 ? (
              <div className="canvas-placeholder">
                <Text>{t("admin.canvas.emptyStage")}</Text>
              </div>
            ) : null}
            {menu && selected ? (
              <div
                className="canvas-context-menu"
                style={{ left: menu[0], top: menu[1] }}
                role="menu"
                onPointerDown={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(null)
                    setMobilePanel("properties")
                  }}
                >
                  {t("admin.canvas.edit")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => duplicateWidget(selected)}
                >
                  {t("admin.canvas.duplicate")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    copyWidget(selected)
                    setMenu(null)
                  }}
                >
                  {t("admin.canvas.copy")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => cutWidget(selected)}
                >
                  {t("admin.canvas.cut")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!clipboardWidget || widgets.length >= 100}
                  onClick={pasteWidget}
                >
                  {t("admin.canvas.paste")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    toggleWidgetFlag(selected.id, "locked")
                    setMenu(null)
                  }}
                >
                  {selected.locked
                    ? t("admin.canvas.unlock")
                    : t("admin.canvas.lock")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    toggleWidgetFlag(selected.id, "hidden")
                    setMenu(null)
                  }}
                >
                  {selected.hidden
                    ? t("admin.canvas.show")
                    : t("admin.canvas.hide")}
                </button>
                {layoutMode === "freeform" ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={
                        selected.locked ||
                        selectedLayerIndex === orderedWidgets.length - 1
                      }
                      onClick={() => {
                        moveLayer(selected.id, "front")
                        setMenu(null)
                      }}
                    >
                      {t("admin.canvas.bringForward")}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={selected.locked || selectedLayerIndex === 0}
                      onClick={() => {
                        moveLayer(selected.id, "back")
                        setMenu(null)
                      }}
                    >
                      {t("admin.canvas.sendBackward")}
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  disabled={selected.locked}
                  onClick={() => removeWidget(selected.id)}
                >
                  {t("admin.canvas.delete")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={selected.locked}
                  onClick={() => {
                    setMenu(null)
                    setRenaming(true)
                  }}
                >
                  {t("admin.canvas.rename")}
                </button>
              </div>
            ) : menu ? (
              <div
                className="canvas-context-menu"
                style={{ left: menu[0], top: menu[1] }}
                role="menu"
                aria-label={t("admin.canvas.emptyAreaActions")}
                onPointerDown={(event) => event.stopPropagation()}
              >
                {widgetTypes.map((type) => (
                  <button
                    key={type}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenu(null)
                      addWidget(type)
                    }}
                  >
                    {t(`admin.canvas.widgetTypes.${widgetLabelKeys[type]}`)}
                  </button>
                ))}
                <button
                  type="button"
                  role="menuitem"
                  disabled={!clipboardWidget || widgets.length >= 100}
                  onClick={pasteWidget}
                >
                  {t("admin.canvas.paste")}
                </button>
              </div>
            ) : null}
          </div>
        </div>
        <aside className="property-panel" id="canvas-widget-properties">
          <Text as="h3">{t("admin.canvas.properties")}</Text>
          {selected ? (
            <>
              <Field label={t("admin.canvas.widgetName")}>
                <Input
                  ref={nameRef}
                  autoFocus={renaming}
                  disabled={selected.locked}
                  value={selected.name}
                  onBlur={() => setRenaming(false)}
                  onChange={(event) =>
                    patchWidget(selected.id, { name: event.target.value })
                  }
                  placeholder={t("admin.canvas.enterName")}
                />
              </Field>
              <label className="canvas-switch-row">
                <span>{t("admin.canvas.lowVisionMode")}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={selected.lowVision}
                  disabled={selected.locked}
                  className={`slide-toggle ${
                    selected.lowVision ? "is-on" : "is-off"
                  }`}
                  onClick={() =>
                    patchWidget(selected.id, { lowVision: !selected.lowVision })
                  }
                >
                  <span className="slide-toggle__knob" />
                  <span>
                    {selected.lowVision
                      ? t("admin.canvas.enabled")
                      : t("admin.canvas.disabled")}
                  </span>
                </button>
              </label>
              {layoutMode === "freeform" ? (
                <>
                  <div className="property-grid">
                    {(["x", "y", "width", "height"] as const).map((key) => (
                      <Field
                        key={key}
                        label={
                          key === "x"
                            ? "X (%)"
                            : key === "y"
                              ? "Y (%)"
                              : key === "width"
                                ? t("admin.canvas.widthPercent")
                                : t("admin.canvas.heightPercent")
                        }
                      >
                        <Input
                          type="number"
                          min={
                            key === "width"
                              ? canvasSizeLimits(selected).minWidth
                              : key === "height"
                                ? canvasSizeLimits(selected).minHeight
                                : 0
                          }
                          max={
                            key === "width"
                              ? canvasSizeLimits(selected).maxWidth
                              : key === "height"
                                ? canvasSizeLimits(selected).maxHeight
                                : 100
                          }
                          value={selected[key]}
                          disabled={selected.locked}
                          onChange={(event) =>
                            setNumber(selected, key, event.target.value)
                          }
                        />
                      </Field>
                    ))}
                  </div>
                  <div className="canvas-layer-controls">
                    <Text>
                      {t("admin.canvas.layerCount", {
                        current: selectedLayerIndex + 1,
                        total: orderedWidgets.length,
                      })}
                    </Text>
                    <div className="button-row">
                      <Button
                        variant="secondary"
                        disabled={
                          selected.locked ||
                          selectedLayerIndex === orderedWidgets.length - 1
                        }
                        onClick={() => moveLayer(selected.id, "front")}
                      >
                        {t("admin.canvas.bringForward")}
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={selected.locked || selectedLayerIndex === 0}
                        onClick={() => moveLayer(selected.id, "back")}
                      >
                        {t("admin.canvas.sendBackward")}
                      </Button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="canvas-flow-controls">
                  <Field label={t("admin.canvas.columnSpan")}>
                    <Select
                      value={selected.columnSpan || 12}
                      disabled={selected.locked}
                      onChange={(event) =>
                        setWidgetColumnSpan(selected.id, event.target.value)
                      }
                    >
                      <option value="3">
                        {t("admin.canvas.columnSpanValue", { count: 3 })}
                      </option>
                      <option value="4">
                        {t("admin.canvas.columnSpanValue", { count: 4 })}
                      </option>
                      <option value="6">
                        {t("admin.canvas.columnSpanValue", { count: 6 })}
                      </option>
                      <option value="12">
                        {t("admin.canvas.columnSpanValue", { count: 12 })}
                      </option>
                    </Select>
                  </Field>
                  <div className="button-row">
                    <Button
                      variant="secondary"
                      disabled={
                        selected.locked ||
                        (selected.flowOrder ?? selectedLayerIndex) === 0
                      }
                      onClick={() => moveFlowOrder(selected.id, -1)}
                    >
                      {t("admin.canvas.moveEarlier")}
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={
                        selected.locked ||
                        (selected.flowOrder ?? selectedLayerIndex) ===
                          widgets.length - 1
                      }
                      onClick={() => moveFlowOrder(selected.id, 1)}
                    >
                      {t("admin.canvas.moveLater")}
                    </Button>
                  </div>
                </div>
              )}
              {selected.locked ? (
                <Notice tone="accent" title={t("admin.canvas.widgetLocked")}>
                  {t("admin.canvas.widgetLockedHelp")}
                </Notice>
              ) : null}
              {!selected.locked && selected.type === "text" ? (
                <>
                  <Field label={t("admin.canvas.markdownText")}>
                    <Textarea
                      value={
                        typeof selected.config.text === "string"
                          ? selected.config.text
                          : ""
                      }
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: { text: event.target.value },
                        })
                      }
                    />
                  </Field>
                  <Field label={t("admin.canvas.textSize")}>
                    <Input
                      type="number"
                      min="12"
                      max="96"
                      value={Number(selected.config.fontSize) || 24}
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: { fontSize: Number(event.target.value) },
                        })
                      }
                    />
                  </Field>
                  <Field label={t("admin.canvas.alignment")}>
                    <Select
                      value={String(selected.config.textAlign || "left")}
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: { textAlign: event.target.value },
                        })
                      }
                    >
                      <option value="left">{t("admin.canvas.alignLeft")}</option>
                      <option value="center">{t("admin.canvas.alignCenter")}</option>
                      <option value="right">{t("admin.canvas.alignRight")}</option>
                    </Select>
                  </Field>
                  <Field label={t("admin.canvas.textColor")}>
                    <Input
                      type="color"
                      value={
                        typeof selected.config.textColor === "string" &&
                        /^#[\da-f]{6}$/i.test(selected.config.textColor)
                          ? selected.config.textColor
                          : "#ffffff"
                      }
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: { textColor: event.target.value },
                        })
                      }
                    />
                  </Field>
                </>
              ) : null}
              {!selected.locked && selected.type === "logo-banner" ? (
                <>
                  <Field label={t("admin.canvas.bannerHeading")}>
                    <Input
                      maxLength={180}
                      value={String(selected.config.heading || "")}
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: { heading: event.target.value },
                        })
                      }
                      placeholder={t("admin.canvas.preview.welcome")}
                    />
                  </Field>
                  <Field label={t("admin.canvas.additionalText")}>
                    <Input
                      maxLength={180}
                      value={String(selected.config.bannerText || "")}
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: { bannerText: event.target.value },
                        })
                      }
                      placeholder={t("admin.canvas.preview.news")}
                    />
                  </Field>
                  <Field label={t("admin.canvas.logoUrl")}>
                    <Input
                      type="url"
                      value={String(selected.config.logoUrl || "")}
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: { logoUrl: event.target.value || undefined },
                        })
                      }
                      placeholder="https://…"
                    />
                  </Field>
                </>
              ) : null}
              {!selected.locked && selected.type === "clock" ? (
                <>
                  <Field label={t("admin.canvas.locale")}>
                    <Input
                      value={String(selected.config.locale || "")}
                      placeholder="fr-FR"
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: { locale: event.target.value || undefined },
                        })
                      }
                    />
                  </Field>
                  <Field label={t("admin.canvas.timeZone")}>
                    <Input
                      value={String(selected.config.timeZone || "")}
                      placeholder="Europe/Paris"
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: {
                            timeZone: event.target.value || undefined,
                          },
                        })
                      }
                    />
                  </Field>
                  <Field label={t("admin.canvas.timeFormat")}>
                    <Select
                      value={String(selected.config.hourCycle || "")}
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: {
                            hourCycle: event.target.value || undefined,
                          },
                        })
                      }
                    >
                      <option value="">{t("admin.canvas.deviceDefault")}</option>
                      <option value="h12">{t("admin.canvas.twelveHour")}</option>
                      <option value="h23">{t("admin.canvas.twentyFourHour")}</option>
                    </Select>
                  </Field>
                </>
              ) : null}
              {!selected.locked && selected.type === "date" ? (
                <>
                  <Field label={t("admin.canvas.locale")}>
                    <Input
                      value={String(selected.config.locale || "")}
                      placeholder="fr-FR"
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: { locale: event.target.value || undefined },
                        })
                      }
                    />
                  </Field>
                  <Field label={t("admin.canvas.timeZone")}>
                    <Input
                      value={String(selected.config.timeZone || "")}
                      placeholder="Europe/Paris"
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: { timeZone: event.target.value || undefined },
                        })
                      }
                    />
                  </Field>
                  <Field label={t("admin.canvas.dateFormat")}>
                    <Select
                      value={String(selected.config.dateStyle || "full")}
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: { dateStyle: event.target.value },
                        })
                      }
                    >
                      <option value="full">{t("admin.canvas.dateFull")}</option>
                      <option value="long">{t("admin.canvas.dateLong")}</option>
                      <option value="medium">{t("admin.canvas.dateMedium")}</option>
                      <option value="short">{t("admin.canvas.dateShort")}</option>
                    </Select>
                  </Field>
                </>
              ) : null}
              {!selected.locked && selected.type === "calendar" ? (
                <>
                  {groupLoadError ? (
                    <Notice tone="warning" title={t("admin.canvas.groupsUnavailable")}>
                      {groupLoadError}
                    </Notice>
                  ) : null}
                  {loadingGroups ? (
                    <Text className="muted">{t("admin.canvas.loadingGroups")}</Text>
                  ) : null}
                  <div className="room-selector-tree">
                    <Text as="h3">{t("admin.canvas.roomsAndGroups")}</Text>
                    <Text className="muted">
                      {t("admin.canvas.selectionHelp")}
                    </Text>
                    <ul
                      role="tree"
                      aria-label={t("admin.canvas.selectRoomsAndGroups")}
                    >
                      {groups.map((group) => {
                        const groupId = String(group.id)
                        const groupRoomList = rooms.filter(
                          (room) =>
                            Array.isArray(recordData(room).groupIds) &&
                            (recordData(room).groupIds as unknown[]).includes(
                              groupId,
                            ),
                        )
                        const groupIsExpanded =
                          expandedGroupIds.includes(groupId)
                        const selectedGroupIds = selectedIds(
                          selected.config.groupIds,
                        )
                        const selectedRoomIds =
                          selected.config.roomIds !== undefined
                            ? selectedIds(selected.config.roomIds)
                            : typeof selected.config.roomId === "string"
                              ? [selected.config.roomId]
                              : []
                        return (
                          <li
                            role="treeitem"
                            aria-expanded={groupIsExpanded}
                            key={groupId}
                          >
                            <div className="room-tree__group">
                              <button
                                type="button"
                                className="room-tree__expand"
                                aria-label={`${
                                  groupIsExpanded
                                    ? t("admin.canvas.collapse")
                                    : t("admin.canvas.expand")
                                } ${String(group.name || t("admin.canvas.group"))}`}
                                onClick={() =>
                                  setExpandedGroupIds((current) =>
                                    current.includes(groupId)
                                      ? current.filter((id) => id !== groupId)
                                      : [...current, groupId],
                                  )
                                }
                              >
                                {groupIsExpanded ? "⌄" : "›"}
                              </button>
                              <span>{String(group.name || groupId)}</span>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={selectedGroupIds.includes(
                                  groupId,
                                )}
                                className={`slide-toggle slide-toggle--compact ${
                                  selectedGroupIds.includes(groupId)
                                    ? "is-on"
                                    : "is-off"
                                }`}
                                onClick={() =>
                                  patchWidget(selected.id, {
                                    config: {
                                      groupIds: toggleSelection(
                                        selectedGroupIds,
                                        groupId,
                                      ),
                                    },
                                  })
                                }
                              >
                                <span className="slide-toggle__knob" />
                                <span>
                                  {selectedGroupIds.includes(groupId)
                                    ? t("admin.canvas.on")
                                    : t("admin.canvas.off")}
                                </span>
                              </button>
                            </div>
                            {groupIsExpanded ? (
                              <ul role="group" className="room-tree__children">
                                {groupRoomList.map((room) => {
                                  const roomId = String(room.id)
                                  const active =
                                    selectedRoomIds.includes(roomId)
                                  return (
                                    <li role="treeitem" key={roomId}>
                                      <span>{String(room.name || roomId)}</span>
                                      <button
                                        type="button"
                                        role="switch"
                                        aria-checked={active}
                                        className={`slide-toggle slide-toggle--compact ${
                                          active ? "is-on" : "is-off"
                                        }`}
                                        onClick={() =>
                                          patchWidget(selected.id, {
                                            config: {
                                              roomIds: toggleSelection(
                                                selectedRoomIds,
                                                roomId,
                                              ),
                                            },
                                          })
                                        }
                                      >
                                        <span className="slide-toggle__knob" />
                                        <span>
                                          {active
                                            ? t("admin.canvas.on")
                                            : t("admin.canvas.off")}
                                        </span>
                                      </button>
                                    </li>
                                  )
                                })}
                              </ul>
                            ) : null}
                          </li>
                        )
                      })}
                      <li role="treeitem" aria-expanded="true">
                        <div className="room-tree__group">
                          <span>{t("admin.canvas.roomsWithoutGroup")}</span>
                        </div>
                        <ul role="group" className="room-tree__children">
                          {rooms
                            .filter(
                              (room) =>
                                !Array.isArray(recordData(room).groupIds) ||
                                (recordData(room).groupIds as unknown[])
                                  .length === 0,
                            )
                            .map((room) => {
                              const roomId = String(room.id)
                              const selectedRoomIds =
                                selected.config.roomIds !== undefined
                                  ? selectedIds(selected.config.roomIds)
                                  : typeof selected.config.roomId === "string"
                                    ? [selected.config.roomId]
                                    : []
                              const active = selectedRoomIds.includes(roomId)
                              return (
                                <li role="treeitem" key={roomId}>
                                  <span>{String(room.name || roomId)}</span>
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={active}
                                    className={`slide-toggle slide-toggle--compact ${
                                      active ? "is-on" : "is-off"
                                    }`}
                                    onClick={() =>
                                      patchWidget(selected.id, {
                                        config: {
                                          roomIds: toggleSelection(
                                            selectedRoomIds,
                                            roomId,
                                          ),
                                        },
                                      })
                                    }
                                  >
                                    <span className="slide-toggle__knob" />
                                    <span>
                                      {active
                                        ? t("admin.canvas.on")
                                        : t("admin.canvas.off")}
                                    </span>
                                  </button>
                                </li>
                              )
                            })}
                        </ul>
                      </li>
                    </ul>
                  </div>
                  <Field label={t("admin.canvas.eventCount")}>
                    <Input
                      type="number"
                      min="1"
                      max="50"
                      value={Number(selected.config.maxEvents) || 6}
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: { maxEvents: Number(event.target.value) },
                        })
                      }
                    />
                  </Field>
                </>
              ) : null}
              {!selected.locked && selected.type === "media" ? (
                <>
                  {playlistLoadError ? (
                    <Notice tone="warning" title={t("admin.canvas.playlistsUnavailable")}>
                      {playlistLoadError}
                    </Notice>
                  ) : null}
                  {loadingPlaylists ? (
                    <Text className="muted">{t("admin.canvas.loadingPlaylists")}</Text>
                  ) : null}
                  <Field label={t("admin.canvas.playlist")}>
                    <Select
                      value={String(selected.config.playlistId || "")}
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: {
                            playlistId: event.target.value || undefined,
                            assetId: undefined,
                            url: undefined,
                          },
                        })
                      }
                    >
                      <option value="">{t("admin.canvas.noPlaylist")}</option>
                      {playlists.map((playlist) => (
                        <option
                          key={String(playlist.id)}
                          value={String(playlist.id)}
                        >
                          {String(playlist.name || playlist.id)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label={t("admin.canvas.fallbackMediaUrl")}
                    hint={t("admin.canvas.fallbackMediaHelp")}
                  >
                    <Input
                      type="url"
                      value={String(selected.config.url || "")}
                      placeholder="https://…"
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: {
                            url: event.target.value || undefined,
                            playlistId: undefined,
                          },
                        })
                      }
                    />
                  </Field>
                </>
              ) : null}
              {!selected.locked && selected.type === "weather" ? (
                <>
                  <Field label={t("admin.canvas.weatherLocation")}>
                    <Select
                      value={String(selected.config.locationMode || "city")}
                      onChange={(event) =>
                        patchWidget(selected.id, {
                          config: {
                            locationMode: event.target.value,
                            location:
                              undefined,
                            country: undefined,
                            latitude: undefined,
                            longitude: undefined,
                            geocodingId: undefined,
                          },
                        })
                      }
                    >
                      <option value="city">{t("admin.canvas.enteredCity")}</option>
                      <option value="device">{t("admin.canvas.playerPosition")}</option>
                    </Select>
                  </Field>
                  {selected.config.locationMode !== "device" ? (
                    <>
                      <Field
                        label={t("admin.canvas.city")}
                        hint={t("admin.canvas.citySearchHelp")}
                      >
                        <Input
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={cityResults.length > 0}
                        aria-controls="weather-city-results"
                        aria-activedescendant={
                          cityResults.length
                            ? `weather-city-option-${activeCityIndex}`
                            : undefined
                        }
                        autoComplete="off"
                        maxLength={120}
                        value={citySearch}
                        placeholder={t("admin.canvas.preview.paris")}
                        onKeyDown={(event) => {
                          if (event.key === "ArrowDown" && cityResults.length) {
                            event.preventDefault()
                            setActiveCityIndex(
                              (index) => (index + 1) % cityResults.length,
                            )
                          } else if (
                            event.key === "ArrowUp" &&
                            cityResults.length
                          ) {
                            event.preventDefault()
                            setActiveCityIndex(
                              (index) =>
                                (index - 1 + cityResults.length) %
                                cityResults.length,
                            )
                          } else if (
                            event.key === "Enter" &&
                            cityResults[activeCityIndex]
                          ) {
                            event.preventDefault()
                            selectWeatherCity(cityResults[activeCityIndex])
                          } else if (
                            event.key === "Escape" &&
                            cityResults.length
                          ) {
                            event.preventDefault()
                            setCityResults([])
                          }
                        }}
                        onChange={(event) => {
                          const value = event.target.value
                          setCitySearch(value)
                          setCityResults([])
                          setActiveCityIndex(0)
                          setCitySearchState(
                            value.trim().length >= 2 ? "loading" : "idle",
                          )
                          patchWidget(selected.id, {
                            config: {
                              location: undefined,
                              country: undefined,
                              latitude: undefined,
                              longitude: undefined,
                              geocodingId: undefined,
                            },
                          })
                        }}
                        />
                      </Field>
                    <div className="weather-city-picker">
                      {cityResults.length ? (
                        <div
                          className="weather-city-results"
                          id="weather-city-results"
                          role="listbox"
                          aria-label={t("admin.canvas.city")}
                        >
                          {cityResults.map((city, index) => (
                            <button
                              className="weather-city-result"
                              id={`weather-city-option-${index}`}
                              key={`${city.id}-${city.latitude}-${city.longitude}`}
                              type="button"
                              role="option"
                              aria-selected={index === activeCityIndex}
                              onMouseEnter={() => setActiveCityIndex(index)}
                              onClick={() => selectWeatherCity(city)}
                            >
                              {city.label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                      {citySearchState === "error" ? (
                        <span className="field__error" role="alert">
                          {t("admin.canvas.citySearchError")}
                        </span>
                      ) : null}
                      {citySearchState === "loading" ? (
                        <span className="field__hint" role="status">
                          {t("admin.canvas.citySearchLoading")}
                        </span>
                      ) : citySearchState === "empty" ? (
                        <span className="field__hint" role="status">
                          {t("admin.canvas.citySearchEmpty")}
                        </span>
                      ) : null}
                      {selected.config.location &&
                      typeof selected.config.latitude === "number" &&
                      typeof selected.config.longitude === "number" ? (
                        <span className="field__hint" role="status">
                          {t("admin.canvas.citySelected", {
                            city: String(selected.config.location),
                          })}
                        </span>
                      ) : null}
                    </div>
                    </>
                  ) : null}
                  <Notice tone="warning" title={t("admin.canvas.externalWeatherService")}>
                    {t("admin.canvas.weatherPrivacyNotice")}
                  </Notice>
                </>
              ) : null}
              <Button
                variant="danger"
                onClick={() => removeWidget(selected.id)}
              >
                {t("admin.canvas.deleteWidget")}
              </Button>
            </>
          ) : (
            <Text>{t("admin.canvas.selectWidgetHelp")}</Text>
          )}
        </aside>
      </div>
    </section>
  )
}
