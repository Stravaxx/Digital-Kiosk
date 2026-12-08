import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowDown, ArrowUp, ImagePlus } from "lucide-react"
import { useAdminApi, type ApiRecord } from "../api/adminApi"
import { useLocale } from "../../localization/react"
import { Button, Card, Notice, Text } from "./ui"
import { MarkdownPreview } from "./MarkdownPreview"
import "./LogoBannerSettings.css"

function record(value: unknown): ApiRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as ApiRecord
    : {}
}

function imageAssets(value: ApiRecord[]) {
  return value.filter((asset) =>
    asset.status === "ready" &&
    typeof asset.mime === "string" &&
    asset.mime.startsWith("image/"),
  )
}

function assetName(asset: ApiRecord) {
  return typeof asset.originalName === "string"
    ? asset.originalName
    : String(asset.name || asset.id)
}

export function LogoBannerSettings({
  canWrite,
  canReadMedia,
  canImportMedia,
}: {
  canWrite: boolean
  canReadMedia: boolean
  canImportMedia: boolean
}) {
  const api = useAdminApi()
  const { t } = useLocale()
  const fileInput = useRef<HTMLInputElement | null>(null)
  const [assets, setAssets] = useState<ApiRecord[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [enabled, setEnabled] = useState(false)
  const [caption, setCaption] = useState("")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [reload, setReload] = useState(0)

  const load = useCallback(async (signal?: AbortSignal) => {
    const [setting, media] = await Promise.all([
      api.getSystemSetting("instance.general", signal),
      canReadMedia
        ? api.query("media", { page: 1, signal })
        : Promise.resolve(null),
    ])
    if (signal?.aborted) return

    const general = record(setting.value)
    const logoBanner = record(general.logoBanner)
    const configuredLogos = Array.isArray(logoBanner.logos)
      ? logoBanner.logos
          .map((item) => record(item))
          .filter((item) => typeof item.assetId === "string")
          .sort((left, right) => Number(left.position || 0) - Number(right.position || 0))
      : []
    setEnabled(logoBanner.enabled === true)
    setCaption(
      typeof logoBanner.caption === "string"
        ? logoBanner.caption.slice(0, 2000)
        : "",
    )
    setSelectedIds(configuredLogos.map((item) => String(item.assetId)))

    const allAssets = media ? [...media.items] : []
    let page = 2
    while (media && allAssets.length < media.total && page <= 100) {
      const next = await api.query("media", { page, signal })
      if (signal?.aborted) return
      allAssets.push(...next.items)
      if (!next.items.length) break
      page += 1
    }
    setAssets(imageAssets(allAssets))
  }, [api, canReadMedia])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError("")
    void load(controller.signal)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : t("admin.settings.logoBanner.loadFailed"))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [load, reload, t])

  function toggleLogo(assetId: string, checked: boolean) {
    setSelectedIds((current) =>
      checked
        ? current.includes(assetId) || current.length >= 50
          ? current
          : [...current, assetId]
        : current.filter((id) => id !== assetId),
    )
  }

  function moveLogo(index: number, direction: -1 | 1) {
    setSelectedIds((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  async function importImages(files: FileList | null) {
    if (!canWrite || !canImportMedia) {
      setError(t("admin.settings.logoBanner.importPermissionRequired"))
      return
    }
    const selectedFiles = Array.from(files || [])
    const images = selectedFiles.filter((file) => file.type.startsWith("image/"))
    if (images.length !== selectedFiles.length) {
      setError(t("admin.settings.logoBanner.unsupportedFiles"))
      return
    }
    if (!images.length) {
      setError(t("admin.settings.logoBanner.chooseImages"))
      return
    }
    if (selectedIds.length + images.length > 50) {
      setError(t("admin.settings.logoBanner.maximumLogos"))
      return
    }
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const uploaded = await api.uploadAssets(images)
      const uploadedIds = uploaded.map((asset) => String(asset.id || ""))
      if (
        uploaded.length !== images.length ||
        uploadedIds.some((id) => !id)
      ) {
        throw new Error(t("admin.settings.logoBanner.importIncomplete"))
      }
      setAssets((current) => [
        ...current,
        ...imageAssets(uploaded).filter(
          (asset) => !current.some((item) => item.id === asset.id),
        ),
      ])
      setSelectedIds((current) => [
        ...current,
        ...uploadedIds
          .filter((id) => !current.includes(id))
          .slice(0, Math.max(0, 50 - current.length)),
      ])
      setMessage(t("admin.settings.logoBanner.imported", { count: uploaded.length }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("admin.settings.logoBanner.importFailed"))
    } finally {
      setBusy(false)
      if (fileInput.current) fileInput.current.value = ""
    }
  }

  async function save() {
    if (!canWrite) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const current = await api.getSystemSetting("instance.general")
      const general = record(current.value)
      await api.saveSystemSetting("instance.general", {
        instanceName: typeof general.instanceName === "string" ? general.instanceName : "",
        locale: general.locale === "en" ? "en" : "fr",
        timeZone: typeof general.timeZone === "string" ? general.timeZone : "",
        logoBanner: {
          enabled,
          caption,
          logos: selectedIds.map((assetId, position) => ({ assetId, position })),
        },
      })
      setMessage(t("admin.settings.logoBanner.saved"))
      setReload((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("admin.settings.logoBanner.saveFailed"))
    } finally {
      setBusy(false)
    }
  }

  const selectedAssets = selectedIds.map((id) => assets.find((asset) => String(asset.id) === id))

  return (
    <Card title={t("admin.settings.logoBanner.title")}>
      <div className="stack">
        <Text>{t("admin.settings.logoBanner.description")}</Text>
        {error ? <Notice tone="danger" title={t("admin.settings.logoBanner.operationFailed")}>{error}</Notice> : null}
        {message ? <Notice tone="success" title={t("admin.settings.logoBanner.done")}>{message}</Notice> : null}
        {!canWrite ? (
          <Notice tone="neutral" title={t("admin.settings.readOnlyTitle")}>
            {t("admin.settings.logoBanner.readOnly")}
          </Notice>
        ) : null}
        <label className="settings-checkbox">
          <input
            type="checkbox"
            checked={enabled}
            disabled={!canWrite || busy || loading}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          <span>{t("admin.settings.logoBanner.enable")}</span>
        </label>
        <div className="field">
          <label className="field__label" htmlFor="logo-banner-caption">
            {t("admin.settings.logoBanner.caption")}
          </label>
          <textarea
            id="logo-banner-caption"
            className="logo-banner-caption-input"
            maxLength={2000}
            value={caption}
            disabled={!canWrite || busy || loading}
            onChange={(event) => setCaption(event.target.value)}
          />
          <Text>{t("admin.settings.logoBanner.captionHelp")}</Text>
          <MarkdownPreview
            content={caption}
            label={t("admin.settings.logoBanner.captionPreview")}
            emptyMessage={t("admin.settings.logoBanner.captionEmpty")}
          />
        </div>
        <input
          ref={fileInput}
          className="sr-only"
          type="file"
          accept="image/*"
          multiple
          disabled={!canWrite || !canImportMedia || busy}
          onChange={(event) => void importImages(event.target.files)}
        />
        <div className="button-row">
          <Button
            type="button"
            variant="secondary"
            icon={<ImagePlus aria-hidden="true" />}
            disabled={!canWrite || !canImportMedia || busy}
            onClick={() => fileInput.current?.click()}
          >
            {t("admin.settings.logoBanner.importFromComputer")}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!canWrite || busy || loading}
            onClick={() => void save()}
          >
            {busy ? t("admin.settings.saving") : t("admin.settings.save")}
          </Button>
        </div>
        {loading ? (
          <Text>{t("admin.settings.logoBanner.loading")}</Text>
        ) : (
          <>
            <fieldset className="logo-banner-library" disabled={!canWrite || busy}>
              <legend>{t("admin.settings.logoBanner.library")}</legend>
              {!canReadMedia ? (
                <Notice
                  tone="neutral"
                  title={t("admin.settings.readOnlyTitle")}
                >
                  {t("admin.settings.logoBanner.libraryPermissionRequired")}
                </Notice>
              ) : null}
              {assets.length ? (
                assets.map((asset) => {
                  const id = String(asset.id)
                  return (
                    <label className="settings-checkbox" key={id}>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(id)}
                        onChange={(event) =>
                          toggleLogo(id, event.target.checked)
                        }
                      />
                      <span>{assetName(asset)}</span>
                    </label>
                  )
                })
              ) : (
                <Text>{t("admin.settings.logoBanner.noImages")}</Text>
              )}
            </fieldset>
            <section aria-label={t("admin.settings.logoBanner.order")}>
              <Text as="h3">{t("admin.settings.logoBanner.order")}</Text>
              {selectedIds.length ? (
                <ol className="logo-banner-order">
                  {selectedIds.map((id, index) => {
                    const selectedAsset = selectedAssets[index]
                    const name = selectedAsset ? assetName(selectedAsset) : id
                    return (
                      <li key={`${id}-${index}`}>
                        <span>
                          <strong>{name}</strong>
                          {" · "}
                          {t("admin.settings.logoBanner.position", {
                            position: index + 1,
                          })}
                        </span>
                        <span className="button-row">
                          <Button
                            variant="ghost"
                            aria-label={t("admin.settings.logoBanner.moveUp", {
                              name,
                            })}
                            disabled={index === 0 || !canWrite || busy}
                            onClick={() => moveLogo(index, -1)}
                          >
                            <ArrowUp aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            aria-label={t("admin.settings.logoBanner.moveDown", {
                              name,
                            })}
                            disabled={
                              index === selectedIds.length - 1 ||
                              !canWrite ||
                              busy
                            }
                            onClick={() => moveLogo(index, 1)}
                          >
                            <ArrowDown aria-hidden="true" />
                          </Button>
                        </span>
                      </li>
                    )
                  })}
                </ol>
              ) : (
                <Text>{t("admin.settings.logoBanner.emptyOrder")}</Text>
              )}
            </section>
          </>
        )}
      </div>
    </Card>
  )
}
