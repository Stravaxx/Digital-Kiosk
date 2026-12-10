import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import {
  LayoutRenderer,
  type PlayerDisplaySettings,
} from "../../clients/player/src/layout-renderer"
import {
  createLockedPresetData,
  type LayoutCataloguePreset,
} from "./layoutCataloguePresets"
import "../../clients/player/src/layout-renderer-shared.css"
import "./LayoutRendererPreview.css"
import "./LayoutComposition.css"

const useClientLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect

const defaultPreviewDisplaySettings: PlayerDisplaySettings = {
  lowVision: false,
  theme: "dark",
  logoBanner: false,
}

export function layoutPreviewScale(
  width: number,
  height: number,
  format: "landscape" | "portrait",
) {
  const screenWidth = format === "portrait" ? 1080 : 1920
  const screenHeight = format === "portrait" ? 1920 : 1080
  if (width <= 0 || height <= 0) return 0
  return Math.min(width / screenWidth, height / screenHeight)
}

export function buildLayoutPreviewData(
  preset: LayoutCataloguePreset,
  format: "landscape" | "portrait",
  content: Record<string, string>,
  _t: (key: string) => string,
) {
  let nextId = 0
  return createLockedPresetData(preset.id, format, content, () => {
    nextId += 1
    return `preview-${nextId}`
  })
}

export function LayoutRendererPreview({
  preset,
  layoutData,
  layoutName,
  format,
  content,
  locale,
  rooms,
  playlists = [],
  meetings = [],
  meetingsLoading = false,
  meetingsUnavailable = false,
  screen,
  logoBanner,
  displaySettings,
  now,
  t,
  onTextEdit,
}: {
  preset?: LayoutCataloguePreset
  layoutData?: Record<string, unknown>
  layoutName?: string
  format: "landscape" | "portrait"
  content: Record<string, string>
  locale: string
  rooms: Record<string, unknown>[]
  playlists?: Record<string, unknown>[]
  meetings?: Record<string, unknown>[]
  meetingsLoading?: boolean
  meetingsUnavailable?: boolean
  screen?: Record<string, unknown>
  logoBanner?: Record<string, unknown>
  displaySettings?: PlayerDisplaySettings
  now?: Date
  t: (
    key: string,
    params?: Record<string, string | number>,
  ) => string
  onTextEdit?: (key: string, value: string) => void
}) {
  const previewNow = now ?? new Date()
  const previewRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  const canvasWidth = format === "portrait" ? 1080 : 1920
  const canvasHeight = format === "portrait" ? 1920 : 1080
  const data = useMemo(
    () =>
      layoutData ??
      (preset ? buildLayoutPreviewData(preset, format, content, t) : {}),
    [content, format, layoutData, preset, t],
  )
  const screenData =
    screen && typeof screen.data === "object" && screen.data !== null
      ? (screen.data as Record<string, unknown>)
      : {}
  const previewLogoBanner =
    logoBanner ??
    (typeof screenData.logoBanner === "object" &&
    screenData.logoBanner !== null
      ? (screenData.logoBanner as Record<string, unknown>)
      : undefined)
  const layout = useMemo(
    () => ({
      name: layoutName ?? (preset ? t(preset.titleKey) : ""),
      data,
    }),
    [data, layoutName, preset, t],
  )
  useClientLayoutEffect(() => {
    const frame = previewRef.current
    if (!frame) return
    const updateScale = () => {
      const nextScale = layoutPreviewScale(
        frame.clientWidth,
        frame.clientHeight,
        format,
      )
      setScale((current) =>
        Math.abs(current - nextScale) < 0.0001 ? current : nextScale,
      )
    }

    updateScale()
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateScale)
      return () => window.removeEventListener("resize", updateScale)
    }
    const observer = new ResizeObserver(updateScale)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [format])

  return (
    <div
      ref={previewRef}
      className="layout-renderer-preview"
      data-format={format}
      aria-label={t(
        layoutData
          ? "admin.layoutCatalogue.savedPreview"
          : "admin.layoutCatalogue.lockedPreview",
      )}
    >
      <div
        className="layout-renderer-preview__canvas"
        style={{
          width: canvasWidth,
          height: canvasHeight,
          transform: `scale(${scale})`,
          visibility: scale ? "visible" : "hidden",
        }}
      >
        <LayoutRenderer
          layout={layout}
          context={{
            rooms,
            playlists,
            meetings,
            meetingsLoading,
            meetingsUnavailable,
            ...(screen ? { screen } : {}),
            ...(previewLogoBanner ? { logoBanner: previewLogoBanner } : {}),
          }}
          now={previewNow}
          displaySettings={displaySettings ?? defaultPreviewDisplaySettings}
          locale={locale}
          t={t}
          previewMode
          previewTextEdit={onTextEdit}
          previewMediaLabel={t("admin.layoutCatalogue.playlistLabel")}
        />
      </div>
    </div>
  )
}
