import { useEffect, useState } from "react"
import { ArrowLeft, ArrowUpRight, Check, LayoutTemplate, LockKeyhole, Plus, Send, Trash2 } from "lucide-react"
import {
  ApiError,
  useAdminApi,
  type ApiRecord,
  type RetiredLayoutCleanupSummary,
} from "../api/adminApi"
import { randomUuid } from "../utils/randomUuid"
import {
  normalizeScreenDisplaySettings,
  type PlayerDisplaySettings,
} from "../../clients/player/src/layout-renderer"
import { useLocale } from "../../localization/react"
import { Badge, Button, Card, Field, Input, Notice, Select, Text, useDialogs } from "./ui"
import { LayoutRendererPreview } from "./LayoutRendererPreview"
import {
  createLockedPresetData,
  layoutCataloguePresets,
  type LayoutCataloguePreset,
  type LayoutCataloguePresetId,
} from "./layoutCataloguePresets"
import "./LayoutCatalogue.css"

type SavedLayout = {
  id: string
  name: string
  data: Record<string, unknown>
  publishedAt: string | null
  version?: number
}

type RoomRecord = ApiRecord & { data?: ApiRecord }

async function loadAll(
  api: ReturnType<typeof useAdminApi>,
  domain: string,
  signal?: AbortSignal,
) {
  const items: ApiRecord[] = []
  let page = 1
  let total = 0
  do {
    const result = await api.query(domain, { page, signal })
    items.push(...result.items)
    total = result.total
    page += 1
  } while (items.length < total && page <= 1000)
  return items
}

const isRecord = (value: unknown): value is ApiRecord =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value)

function readSavedLayout(record: ApiRecord): SavedLayout | null {
  if (typeof record.id !== "string" || typeof record.name !== "string") return null
  return {
    id: record.id,
    name: record.name,
    data: isRecord(record.data) ? record.data : {},
    publishedAt: typeof record.publishedAt === "string" ? record.publishedAt : null,
    ...(typeof record.version === "number" ? { version: record.version } : {}),
  }
}

function previewWidgetLabel(type: string, t: (key: string) => string) {
  const key = `admin.canvas.widgetTypes.${type === "logo-banner" ? "logoBanner" : type}`
  return t(key)
}

function ScreenAssignmentSelector({
  screens,
  selectedScreenIds,
  onChange,
  unavailable,
  t,
}: {
  screens: ApiRecord[]
  selectedScreenIds: string[]
  onChange: (ids: string[]) => void
  unavailable: boolean
  t: (key: string) => string
}) {
  return (
    <fieldset className="layout-catalogue__screen-assignment">
      <legend>{t("admin.layoutCatalogue.screensLabel")}</legend>
      <p>{t("admin.layoutCatalogue.screensHelp")}</p>
      {unavailable ? (
        <p role="status">{t("admin.layoutCatalogue.screensUnavailable")}</p>
      ) : screens.length === 0 ? (
        <p role="status">{t("admin.layoutCatalogue.noScreens")}</p>
      ) : (
        <div className="layout-catalogue__screen-list">
          {screens.map((screen) => {
            if (typeof screen.id !== "string" || typeof screen.name !== "string") return null
            const checked = selectedScreenIds.includes(screen.id)
            return (
              <label key={screen.id}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    onChange(
                      checked
                        ? selectedScreenIds.filter((id) => id !== screen.id)
                        : [...selectedScreenIds, screen.id as string],
                    )
                  }
                />
                <span>{screen.name}</span>
              </label>
            )
          })}
        </div>
      )}
    </fieldset>
  )
}

export function LayoutCatalogue() {
  const api = useAdminApi()
  const { locale, t } = useLocale()
  const { confirm } = useDialogs()
  const [layouts, setLayouts] = useState<SavedLayout[]>([])
  const [playlists, setPlaylists] = useState<ApiRecord[]>([])
  const [rooms, setRooms] = useState<RoomRecord[]>([])
  const [meetings, setMeetings] = useState<ApiRecord[]>([])
  const [screens, setScreens] = useState<ApiRecord[]>([])
  const [selectedScreenIds, setSelectedScreenIds] = useState<string[]>([])
  const [roomsUnavailable, setRoomsUnavailable] = useState(false)
  const [screenLoadFailed, setScreenLoadFailed] = useState(false)
  const [playlistsUnavailable, setPlaylistsUnavailable] = useState(false)
  const [meetingsUnavailable, setMeetingsUnavailable] = useState(false)
  const [meetingsLoading, setMeetingsLoading] = useState(true)
  const [cleanupSummary, setCleanupSummary] =
    useState<RetiredLayoutCleanupSummary | null>(null)
  const [cleanupLoading, setCleanupLoading] = useState(true)
  const [cleanupError, setCleanupError] = useState("")
  const [cleaningUp, setCleaningUp] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [selectedPreset, setSelectedPreset] = useState<LayoutCataloguePreset | null>(null)
  const [selectedLayout, setSelectedLayout] = useState<SavedLayout | null>(null)
  const [name, setName] = useState("")
  const [format, setFormat] = useState<"landscape" | "portrait">("landscape")
  const [content, setContent] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [publishingId, setPublishingId] = useState("")
  const [deletingId, setDeletingId] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    loadAll(api, "layouts", controller.signal)
      .then((records) => {
        setLayouts(
          records
            .map(readSavedLayout)
            .filter((layout): layout is SavedLayout => layout !== null),
        )
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setError(caught instanceof Error ? caught.message : t("admin.layoutCatalogue.loadFailed"))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    loadAll(api, "playlists", controller.signal)
      .then(setPlaylists)
      .catch(() => {
        if (!controller.signal.aborted) setPlaylistsUnavailable(true)
      })
    loadAll(api, "rooms", controller.signal)
      .then((records) => {
        if (!controller.signal.aborted) setRooms(records.filter(isRecord) as RoomRecord[])
      })
      .catch(() => {
        if (!controller.signal.aborted) setRoomsUnavailable(true)
      })
    loadAll(api, "meetings", controller.signal)
      .then((records) => {
        if (!controller.signal.aborted) setMeetings(records.filter(isRecord))
      })
      .catch(() => {
        if (!controller.signal.aborted) setMeetingsUnavailable(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setMeetingsLoading(false)
      })
    loadAll(api, "screens", controller.signal)
      .then((records) => {
        if (!controller.signal.aborted) setScreens(records)
      })
      .catch(() => {
        if (!controller.signal.aborted) setScreenLoadFailed(true)
      })
    api.retiredLayoutCleanupSummary(controller.signal)
      .then((summary) => {
        if (!controller.signal.aborted) setCleanupSummary(summary)
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setCleanupError(
            caught instanceof Error
              ? caught.message
              : t("admin.layoutCatalogue.cleanupSummaryFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setCleanupLoading(false)
      })
    return () => controller.abort()
  }, [api, t])

  const hasMediaSlot = selectedPreset?.widgets.some((item) => item.type === "media") ?? false
  const hasWayfindingSlot =
    selectedPreset?.widgets.some((item) => item.type === "wayfinding") ?? false
  const previewScreen = screens.find(
    (screen) =>
      typeof screen.id === "string" &&
      screen.id === selectedScreenIds[0] &&
      typeof screen.name === "string",
  )
  const previewDisplaySettings: PlayerDisplaySettings | undefined = previewScreen
    ? normalizeScreenDisplaySettings(previewScreen)
    : undefined

  function choosePreset(preset: LayoutCataloguePreset) {
    setSelectedPreset(preset)
    setSelectedLayout(null)
    setName("")
    setContent({})
    setSelectedScreenIds([])
    setError("")
    setMessage("")
  }

  async function saveDraft() {
    if (!selectedPreset || !name.trim()) {
      setError(t("admin.layoutCatalogue.nameRequired"))
      return
    }
    if (selectedPreset.id === "wayfinding") {
      if (roomsUnavailable) {
        setError(t("admin.layoutCatalogue.roomsUnavailable"))
        return
      }
      if (
        [1, 2, 3, 4].some(
          (number) =>
            !content[`destinationRoomId${number}`] ||
            !rooms.some(
              (room) =>
                typeof room.id === "string" &&
                room.id === content[`destinationRoomId${number}`],
            ),
        )
      ) {
        setError(t("admin.layoutCatalogue.roomRequired"))
        return
      }
    }
    setSaving(true)
    setError("")
    setMessage("")
    try {
      const data = createLockedPresetData(
        selectedPreset.id as LayoutCataloguePresetId,
        format,
        content,
        () => randomUuid(),
      )
      const response = await api.create("layouts", { name: name.trim(), data })
      const record = isRecord(response.record) ? response.record : response
      const saved = readSavedLayout(record)
      if (!saved) throw new Error(t("admin.layoutCatalogue.invalidSaveResponse"))
      setLayouts((current) => [saved, ...current.filter((item) => item.id !== saved.id)])
      setSelectedPreset(null)
      setSelectedLayout(saved)
      setMessage(t("admin.layoutCatalogue.saved"))
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : t("admin.layoutCatalogue.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  async function publish(layout: SavedLayout) {
    if (deletingId) return
    if (selectedScreenIds.length === 0) {
      setError(t("admin.layoutCatalogue.screensRequired"))
      return
    }
    setPublishingId(layout.id)
    setError("")
    setMessage("")
    let assigned = 0
    let publishedSuccessfully = false
    try {
      const response = await api.publishLayout(layout.id)
      publishedSuccessfully = true
      const updated = readSavedLayout(isRecord(response.record) ? response.record : response)
      const publishedLayout = updated ?? {
        ...layout,
        publishedAt: new Date().toISOString(),
      }
      if (updated) {
        setLayouts((current) => current.map((item) => item.id === updated.id ? updated : item))
        setSelectedLayout(updated)
      } else {
        setLayouts((current) => current.map((item) => item.id === layout.id ? publishedLayout : item))
        setSelectedLayout((current) => current?.id === layout.id ? publishedLayout : current)
      }
      for (const screenId of selectedScreenIds) {
        const screen = screens.find((item) => item.id === screenId)
        if (!screen || typeof screen.name !== "string") {
          throw new Error(t("admin.layoutCatalogue.assignmentScreenMissing"))
        }
        const data = isRecord(screen.data) ? screen.data : {}
        await api.update("screens", screenId, {
          id: screenId,
          name: screen.name,
          ...(typeof data.roomId === "string" ? { roomId: data.roomId } : {}),
          ...(data.format === "landscape" || data.format === "portrait" ? { format: data.format } : {}),
          ...(isRecord(data.resolution) ? { resolution: data.resolution } : {}),
          ...(isRecord(data.displaySettings) ? { displaySettings: data.displaySettings } : {}),
          layoutId: layout.id,
        })
        setScreens((current) =>
          current.map((item) =>
            item.id === screenId
              ? {
                  ...item,
                  data: {
                    ...(isRecord(item.data) ? item.data : {}),
                    layoutId: layout.id,
                  },
                }
              : item,
          ),
        )
        assigned += 1
      }
      setMessage(t("admin.layoutCatalogue.publishedAndAssigned", { count: assigned }))
    } catch (caught) {
      const detail = caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : t("admin.layoutCatalogue.publishFailed")
      setError(
        publishedSuccessfully
          ? t("admin.layoutCatalogue.assignmentFailed", {
              assigned,
              total: selectedScreenIds.length,
              detail,
            })
          : detail,
      )
    } finally {
      setPublishingId("")
    }
  }

  async function deleteLayout(layout: SavedLayout) {
    if (saving || publishingId || deletingId) return
    if (
      !(await confirm(
        t("admin.layoutCatalogue.confirmDelete", { name: layout.name }),
      ))
    ) {
      return
    }
    setDeletingId(layout.id)
    setError("")
    setMessage("")
    try {
      await api.remove("layouts", layout.id)
      setLayouts((current) => current.filter((item) => item.id !== layout.id))
      setScreens((current) =>
        current.map((screen) => {
          if (!isRecord(screen.data) || screen.data.layoutId !== layout.id) {
            return screen
          }
          return {
            ...screen,
            data: {
              ...screen.data,
              layoutId: null,
              currentLayoutId: null,
            },
          }
        }),
      )
      setSelectedLayout(null)
      setSelectedScreenIds([])
      setMessage(t("admin.layoutCatalogue.deleted"))
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : t("admin.layoutCatalogue.deleteFailed"),
      )
    } finally {
      setDeletingId("")
    }
  }

  async function cleanupRetiredLayouts() {
    if (
      !cleanupSummary ||
      cleanupSummary.layoutCount === 0 ||
      saving ||
      publishingId ||
      deletingId ||
      cleaningUp
    ) {
      return
    }
    const affectedLayouts = cleanupSummary.layouts
      .map((layout) => {
        const screens = layout.screenNames.length
          ? layout.screenNames.join(", ")
          : t("admin.layoutCatalogue.cleanupNoScreens")
        return `${layout.name} — ${screens}`
      })
      .join("\n")
    if (
      !(await confirm(
        t("admin.layoutCatalogue.cleanupConfirm", {
          layoutCount: cleanupSummary.layoutCount,
          screenCount: cleanupSummary.screenCount,
          affectedLayouts,
        }),
      ))
    ) {
      return
    }

    setCleaningUp(true)
    setCleanupError("")
    setError("")
    setMessage("")
    try {
      const expectedIds = new Set(cleanupSummary.layouts.map(({ id }) => id))
      const result = await api.cleanupRetiredLayouts(
        cleanupSummary.layouts.map(({ id, version }) => ({ id, version })),
        cleanupSummary.screens.map(({ id, version }) => ({ id, version })),
      )
      const removedIds = new Set(result.removedIds)
      if (
        result.removedCount !== expectedIds.size ||
        removedIds.size !== expectedIds.size ||
        [...expectedIds].some((id) => !removedIds.has(id))
      ) {
        throw new Error(t("admin.layoutCatalogue.cleanupInvalidResponse"))
      }

      setLayouts((current) =>
        current.filter((layout) => !removedIds.has(layout.id)),
      )
      setScreens((current) =>
        current.map((screen) => {
          if (!isRecord(screen.data)) return screen
          const layoutId =
            typeof screen.data.layoutId === "string"
              ? screen.data.layoutId
              : ""
          const currentLayoutId =
            typeof screen.data.currentLayoutId === "string"
              ? screen.data.currentLayoutId
              : ""
          if (!removedIds.has(layoutId) && !removedIds.has(currentLayoutId)) {
            return screen
          }
          return {
            ...screen,
            data: {
              ...screen.data,
              ...(removedIds.has(layoutId) ? { layoutId: null } : {}),
              ...(removedIds.has(currentLayoutId)
                ? { currentLayoutId: null }
                : {}),
            },
          }
        }),
      )
      setCleanupSummary({
        layouts: [],
        screens: [],
        layoutCount: 0,
        screenCount: 0,
      })
      setMessage(
        t("admin.layoutCatalogue.cleanupComplete", {
          layoutCount: result.removedCount,
          screenCount: result.unassignedScreenCount,
        }),
      )
    } catch (caught) {
      let detail =
        caught instanceof Error
          ? caught.message
          : t("admin.layoutCatalogue.cleanupFailed")
      if (caught instanceof ApiError && caught.kind === "conflict") {
        try {
          setCleanupSummary(await api.retiredLayoutCleanupSummary())
        } catch (refreshError) {
          detail = `${detail} ${t("admin.layoutCatalogue.cleanupRefreshFailed", {
            detail:
              refreshError instanceof Error
                ? refreshError.message
                : t("admin.layoutCatalogue.cleanupSummaryFailed"),
          })}`
        }
      }
      setCleanupError(detail)
    } finally {
      setCleaningUp(false)
    }
  }

  function openSavedLayout(layout: SavedLayout) {
    setSelectedLayout(layout)
    setSelectedScreenIds(
      screens
        .filter((screen) => {
          const data = isRecord(screen.data) ? screen.data : {}
          return screen.id && data.layoutId === layout.id
        })
        .map((screen) => String(screen.id)),
    )
    setError("")
    setMessage("")
  }

  function returnToCatalogue() {
    setSelectedPreset(null)
    setSelectedLayout(null)
    setSelectedScreenIds([])
    setError("")
    setMessage("")
  }

  return (
    <main className="layout-catalogue">
      <header className="layout-catalogue__header">
        <div>
          <Text as="span" className="layout-catalogue__eyebrow">{t("admin.layoutCatalogue.eyebrow")}</Text>
          <Text as="h1">{t("admin.layoutCatalogue.title")}</Text>
          <Text className="layout-catalogue__lead">{t("admin.layoutCatalogue.description")}</Text>
        </div>
        <Badge tone="accent"><LockKeyhole aria-hidden="true" />{t("admin.layoutCatalogue.lockedBadge")}</Badge>
      </header>

      {error ? <Notice tone="danger" title={t("admin.layoutCatalogue.errorTitle")}>{error}</Notice> : null}
      {message ? <Notice tone="success" title={t("admin.layoutCatalogue.statusTitle")}>{message}</Notice> : null}

      {selectedPreset ? (
        <div className="layout-catalogue__workspace">
          <Button className="layout-catalogue__back" icon={<ArrowLeft aria-hidden="true" />} onClick={returnToCatalogue}>
            {t("admin.layoutCatalogue.backToCatalogue")}
          </Button>
          <div className="layout-catalogue__editor-grid">
            <Card className="layout-catalogue__editor-card">
              <div className="layout-catalogue__section-heading">
                <div>
                  <Text as="h2">{t(selectedPreset.titleKey)}</Text>
                  <Text>{t(selectedPreset.descriptionKey)}</Text>
                </div>
                <Badge><LockKeyhole aria-hidden="true" />{t("admin.layoutCatalogue.structureLocked")}</Badge>
              </div>
              <div className="layout-catalogue__fields">
                <Field label={t("admin.layoutCatalogue.nameLabel")}>
                  <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={180} required />
                </Field>
                <Field label={t("admin.layoutCatalogue.formatLabel")}>
                  <Select value={format} onChange={(event) => setFormat(event.target.value as "landscape" | "portrait")}>
                    <option value="landscape">{t("admin.canvas.landscape")}</option>
                    <option value="portrait">{t("admin.canvas.portrait")}</option>
                  </Select>
                </Field>
                {hasMediaSlot ? (
                  <Field label={t("admin.layoutCatalogue.playlistLabel")} hint={t("admin.layoutCatalogue.playlistHelp")}>
                    <Select
                      value={content.mediaPlaylistId ?? ""}
                      onChange={(event) => setContent((current) => ({ ...current, mediaPlaylistId: event.target.value }))}
                    >
                      <option value="">{t("admin.layoutCatalogue.noPlaylist")}</option>
                      {playlists.map((playlist) => (
                        <option key={String(playlist.id)} value={String(playlist.id)}>
                          {String(playlist.name || playlist.id)}
                        </option>
                      ))}
                    </Select>
                    {playlistsUnavailable ? <Text className="layout-catalogue__hint">{t("admin.layoutCatalogue.playlistsUnavailable")}</Text> : null}
                  </Field>
                ) : null}
                {hasWayfindingSlot ? (
                  <>
                    <Field label={t("admin.layoutCatalogue.currentLocationLabel")} hint={t("admin.layoutCatalogue.currentLocationHelp")}>
                      {previewScreen ? (
                        <Text className="layout-catalogue__hint">
                          {(() => {
                            const screenData = isRecord(previewScreen.data)
                              ? previewScreen.data
                              : {}
                            const currentRoom = rooms.find((room) =>
                              typeof room.id === "string" &&
                              room.id === screenData.roomId,
                            )
                            if (!currentRoom) return t("admin.layoutCatalogue.currentLocationUnavailable")
                            const roomData = isRecord(currentRoom.data)
                              ? currentRoom.data
                              : {}
                            return [
                              typeof currentRoom.name === "string" ? currentRoom.name : "",
                              typeof roomData.location === "string" ? roomData.location : "",
                              typeof roomData.floor === "string" ? roomData.floor : "",
                            ].filter(Boolean).join(" · ")
                          })()}
                        </Text>
                      ) : (
                        <Text className="layout-catalogue__hint">
                          {t("admin.layoutCatalogue.currentLocationUnavailable")}
                        </Text>
                      )}
                    </Field>
                    {[1, 2, 3, 4].map((number) => (
                      <div className="layout-catalogue__wayfinding-destination" key={number}>
                        <Field label={t("admin.layoutCatalogue.destinationLabel", { number })}>
                          {roomsUnavailable ? (
                            <Text role="status" className="layout-catalogue__hint">
                              {t("admin.layoutCatalogue.roomsUnavailable")}
                            </Text>
                          ) : rooms.length === 0 ? (
                            <Text role="status" className="layout-catalogue__hint">
                              {t("admin.layoutCatalogue.noRooms")}
                            </Text>
                          ) : (
                            <Select
                              value={content[`destinationRoomId${number}`] ?? ""}
                              onChange={(event) =>
                                setContent((current) => ({
                                  ...current,
                                  [`destinationRoomId${number}`]: event.target.value,
                                }))
                              }
                            >
                              <option value="">{t("admin.layoutCatalogue.selectRoom")}</option>
                              {rooms.map((room) => (
                                <option key={String(room.id)} value={String(room.id)}>
                                  {String(room.name || room.id)}
                                </option>
                              ))}
                            </Select>
                          )}
                        </Field>
                        <Field label={t("admin.layoutCatalogue.directionLabel")} hint={t("admin.layoutCatalogue.directionHelp")}>
                          <Select
                            value={content[`destinationDirection${number}`] ?? "right"}
                            onChange={(event) =>
                              setContent((current) => ({
                                ...current,
                                [`destinationDirection${number}`]: event.target.value,
                              }))
                            }
                          >
                            {(["left", "up", "right", "down"] as const).map((direction) => (
                              <option key={direction} value={direction}>
                                {t(`admin.layoutCatalogue.directions.${direction}`)}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </div>
                    ))}
                  </>
                ) : null}
                <ScreenAssignmentSelector
                  screens={screens}
                  selectedScreenIds={selectedScreenIds}
                  onChange={setSelectedScreenIds}
                  unavailable={screenLoadFailed}
                  t={t}
                />
                {roomsUnavailable ? (
                  <Text role="status" className="layout-catalogue__hint">
                    {t("admin.layoutCatalogue.roomDetailsUnavailable")}
                  </Text>
                ) : null}
              </div>
              <div className="layout-catalogue__actions">
                <Button variant="primary" icon={<Check aria-hidden="true" />} onClick={() => void saveDraft()} disabled={saving}>
                  {saving ? t("admin.layoutCatalogue.saving") : t("admin.layoutCatalogue.saveDraft")}
                </Button>
                <Text className="layout-catalogue__hint">{t("admin.layoutCatalogue.lockedHelp")}</Text>
              </div>
            </Card>
            <Card className="layout-catalogue__preview-card" title={t("admin.layoutCatalogue.previewTitle")}>
              <LayoutRendererPreview
                preset={selectedPreset}
                format={format}
                content={content}
                onTextEdit={(key, value) =>
                  setContent((current) => ({ ...current, [key]: value }))
                }
                locale={locale}
                rooms={rooms}
                playlists={playlists}
                meetings={meetings}
                meetingsLoading={meetingsLoading}
                meetingsUnavailable={meetingsUnavailable}
                screen={previewScreen}
                displaySettings={previewDisplaySettings}
                t={t}
              />
              <div className="layout-catalogue__preview-caption">
                <LockKeyhole aria-hidden="true" />
                <Text>{t("admin.layoutCatalogue.lockedPreview")}</Text>
                {previewScreen ? (
                  <Text>
                    {t("admin.layoutCatalogue.previewScreen")}: {String(previewScreen.name)}
                  </Text>
                ) : null}
              </div>
            </Card>
          </div>
        </div>
      ) : selectedLayout ? (
        <div className="layout-catalogue__workspace">
          <Button className="layout-catalogue__back" icon={<ArrowLeft aria-hidden="true" />} onClick={returnToCatalogue}>
            {t("admin.layoutCatalogue.backToCatalogue")}
          </Button>
          <Card className="layout-catalogue__saved-detail">
            <div className="layout-catalogue__section-heading">
              <div>
                <Text as="h2">{selectedLayout.name}</Text>
                {selectedLayout.data.layoutMode === "flow" ? null : (
                  <Text>{t("admin.layoutCatalogue.legacyNotice")}</Text>
                )}
              </div>
              <Badge tone={selectedLayout.publishedAt ? "success" : "warning"}>
                {selectedLayout.publishedAt ? t("admin.layoutCatalogue.publishedBadge") : t("admin.layoutCatalogue.draftBadge")}
              </Badge>
            </div>
            <div className="layout-catalogue__legacy-meta">
              <span>{t("admin.layoutCatalogue.formatLabel")}: {selectedLayout.data.format === "portrait" ? t("admin.canvas.portrait") : t("admin.canvas.landscape")}</span>
              <span>{t("admin.layoutCatalogue.widgetCount", { count: Array.isArray(selectedLayout.data.widgets) ? selectedLayout.data.widgets.length : 0 })}</span>
            </div>
            <ScreenAssignmentSelector
              screens={screens}
              selectedScreenIds={selectedScreenIds}
              onChange={setSelectedScreenIds}
              unavailable={screenLoadFailed}
              t={t}
            />
            <div className="layout-catalogue__legacy-widgets">
              <Text as="h3">{t("admin.layoutCatalogue.savedStructure")}</Text>
              {Array.isArray(selectedLayout.data.widgets) && selectedLayout.data.widgets.length ? (
                <ul>
                  {selectedLayout.data.widgets.map((item, index) => {
                    if (!isRecord(item)) return null
                    const config = isRecord(item.config) ? item.config : {}
                    const type = typeof item.type === "string" ? item.type : ""
                    const label = type
                      ? previewWidgetLabel(type, t)
                      : t("admin.layoutCatalogue.unknownWidget")
                    const contentValue =
                      typeof config.text === "string"
                        ? config.text
                        : typeof config.heading === "string"
                          ? config.heading
                          : typeof config.playlistId === "string"
                            ? t("admin.layoutCatalogue.playlistConfigured")
                            : ""
                    return (
                      <li key={typeof item.id === "string" ? item.id : `${type}-${index}`}>
                        <strong>{typeof item.name === "string" ? item.name : label}</strong>
                        <span>{label}</span>
                        {contentValue ? <p>{contentValue}</p> : null}
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <Text>{t("admin.layoutCatalogue.noSavedWidgets")}</Text>
              )}
            </div>
            <div className="layout-catalogue__actions">
              <Button variant="primary" icon={<Send aria-hidden="true" />} onClick={() => void publish(selectedLayout)} disabled={Boolean(publishingId) || Boolean(deletingId) || screenLoadFailed || screens.length === 0}>
                {publishingId === selectedLayout.id ? t("admin.layoutCatalogue.publishing") : t("admin.layoutCatalogue.publish")}
              </Button>
              <Button
                variant="danger"
                icon={<Trash2 aria-hidden="true" />}
                onClick={() => void deleteLayout(selectedLayout)}
                disabled={Boolean(publishingId) || Boolean(deletingId)}
              >
                {deletingId === selectedLayout.id
                  ? t("admin.layoutCatalogue.deleting")
                  : t("admin.layoutCatalogue.delete")}
              </Button>
              <Text className="layout-catalogue__hint">{t("admin.layoutCatalogue.legacyPublishHelp")}</Text>
            </div>
          </Card>
        </div>
      ) : (
        <>
          <section aria-labelledby="layout-preset-heading">
            <div className="layout-catalogue__section-title">
              <div>
                <Text as="h2" id="layout-preset-heading">{t("admin.layoutCatalogue.choosePreset")}</Text>
                <Text>{t("admin.layoutCatalogue.choosePresetHelp")}</Text>
              </div>
            </div>
            <div className="layout-catalogue__preset-grid">
              {layoutCataloguePresets.map((preset) => (
                <button className="layout-catalogue__preset" key={preset.id} onClick={() => choosePreset(preset)}>
                  <div className="layout-catalogue__preset-art">
                    <LayoutTemplate aria-hidden="true" />
                    <span className="layout-catalogue__preset-count">{t("admin.layoutCatalogue.widgetCount", { count: preset.widgets.length })}</span>
                  </div>
                  <span className="layout-catalogue__preset-title">{t(preset.titleKey)}</span>
                  <span className="layout-catalogue__preset-description">{t(preset.descriptionKey)}</span>
                  <span className="layout-catalogue__preset-footer"><LockKeyhole aria-hidden="true" />{t("admin.layoutCatalogue.structureLocked")} <ArrowUpRight aria-hidden="true" /></span>
                </button>
              ))}
            </div>
          </section>

          {cleanupLoading ? (
            <Text role="status">{t("common.loading")}</Text>
          ) : cleanupError ? (
            <Notice
              tone="danger"
              title={t("admin.layoutCatalogue.cleanupSummaryTitle")}
            >
              {cleanupError}
            </Notice>
          ) : cleanupSummary && cleanupSummary.layoutCount > 0 ? (
            <section
              className="layout-catalogue__cleanup"
              aria-labelledby="layout-cleanup-heading"
            >
              <div>
                <Text as="h2" id="layout-cleanup-heading">
                  {t("admin.layoutCatalogue.cleanupTitle")}
                </Text>
                <Text>
                  {t("admin.layoutCatalogue.cleanupHelp", {
                    layoutCount: cleanupSummary.layoutCount,
                    screenCount: cleanupSummary.screenCount,
                  })}
                </Text>
              </div>
              <ul className="layout-catalogue__cleanup-list">
                {cleanupSummary.layouts.map((layout) => (
                  <li key={layout.id}>
                    <strong>{layout.name}</strong>
                    <span>
                      {layout.screenNames.length
                        ? t("admin.layoutCatalogue.cleanupAssignedScreens", {
                            screens: layout.screenNames.join(", "),
                          })
                        : t("admin.layoutCatalogue.cleanupNoScreens")}
                    </span>
                  </li>
                ))}
              </ul>
              <Button
                variant="danger"
                icon={<Trash2 aria-hidden="true" />}
                onClick={() => void cleanupRetiredLayouts()}
                disabled={cleaningUp || Boolean(publishingId) || Boolean(deletingId)}
              >
                {cleaningUp
                  ? t("admin.layoutCatalogue.cleanupInProgress")
                  : t("admin.layoutCatalogue.cleanupAction")}
              </Button>
            </section>
          ) : null}

          <section className="layout-catalogue__saved-section" aria-labelledby="layout-saved-heading">
            <div className="layout-catalogue__section-title">
              <div>
                <Text as="h2" id="layout-saved-heading">{t("admin.layoutCatalogue.savedLayouts")}</Text>
                <Text>{t("admin.layoutCatalogue.savedLayoutsHelp")}</Text>
              </div>
            </div>
            {loading ? <Text>{t("common.loading")}</Text> : layouts.length ? (
              <div className="layout-catalogue__saved-list">
                {layouts.map((layout) => (
                  <button className="layout-catalogue__saved-row" key={layout.id} onClick={() => openSavedLayout(layout)}>
                    <span className="layout-catalogue__saved-icon"><LayoutTemplate aria-hidden="true" /></span>
                    <span className="layout-catalogue__saved-copy">
                      <strong>{layout.name}</strong>
                      <small>{layout.data.format === "portrait" ? t("admin.canvas.portrait") : t("admin.canvas.landscape")} · {t("admin.layoutCatalogue.widgetCount", { count: Array.isArray(layout.data.widgets) ? layout.data.widgets.length : 0 })}</small>
                    </span>
                    <Badge tone={layout.publishedAt ? "success" : "warning"}>{layout.publishedAt ? t("admin.layoutCatalogue.publishedBadge") : t("admin.layoutCatalogue.draftBadge")}</Badge>
                    <ArrowUpRight aria-hidden="true" className="layout-catalogue__row-arrow" />
                  </button>
                ))}
              </div>
            ) : (
              <div className="layout-catalogue__empty">
                <Plus aria-hidden="true" />
                <Text>{t("admin.layoutCatalogue.emptyLayouts")}</Text>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  )
}
