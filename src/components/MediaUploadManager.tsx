import { useId, useRef, useState } from "react"
import { ImagePlus, RotateCcw, X } from "lucide-react"
import { useAdminApi, type ApiRecord } from "../api/adminApi"
import { randomUuid } from "../utils/randomUuid"
import { formatHumanBytes } from "./settingsUtils"
import { useLocale } from "../../localization/react"
import { Button, Modal, Notice, Text } from "./ui"
import { createMediaUploadLimiter } from "./mediaUploadLimiter"

type TransferState = "queued" | "uploading" | "complete" | "failed" | "cancelled"

type Transfer = {
  id: string
  file: File
  state: TransferState
  loaded: number
  total: number
  startedAt?: number
  error?: string
}

const maxConcurrentTransfers = 3

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainingSeconds = seconds % 60
  const padded = (value: number) => String(value).padStart(2, "0")
  return hours
    ? `${hours}:${padded(minutes)}:${padded(remainingSeconds)}`
    : `${minutes}:${padded(remainingSeconds)}`
}

export function MediaUploadManager({
  canWrite,
  onUploaded,
}: {
  canWrite: boolean
  onUploaded: () => void
}) {
  const api = useAdminApi()
  const { t } = useLocale()
  const uploadHelpId = useId()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const controllers = useRef(new Map<string, AbortController>())
  const cancelledIds = useRef(new Set<string>())
  const [uploadLimiter] = useState(() =>
    createMediaUploadLimiter(maxConcurrentTransfers),
  )
  const preflightCount = useRef(0)
  const [open, setOpen] = useState(false)
  const [preflighting, setPreflighting] = useState(false)
  const [transfers, setTransfers] = useState<Transfer[]>([])
  const [error, setError] = useState("")

  function updateTransfer(id: string, update: Partial<Transfer>) {
    setTransfers((current) =>
      current.map((transfer) =>
        transfer.id === id ? { ...transfer, ...update } : transfer,
      ),
    )
  }

  function removeTransfer(id: string) {
    controllers.current.get(id)?.abort()
    controllers.current.delete(id)
    cancelledIds.current.delete(id)
    setTransfers((current) => current.filter((transfer) => transfer.id !== id))
  }

  function cancelTransfer(transfer: Transfer) {
    if (transfer.state === "queued") {
      cancelledIds.current.add(transfer.id)
      updateTransfer(transfer.id, { state: "cancelled" })
      return
    }
    if (transfer.state === "uploading") {
      controllers.current.get(transfer.id)?.abort()
    } else {
      removeTransfer(transfer.id)
    }
  }

  function retryTransfer(transfer: Transfer) {
    removeTransfer(transfer.id)
    void uploadFiles([transfer.file])
  }

  async function uploadFiles(files: FileList | File[] | null) {
    const selected = Array.from(files || [])
    if (!selected.length) return
    setError("")
    if (selected.length > 20) {
      setError(t("admin.generic.uploads.maximumFiles"))
      return
    }
    if (!canWrite) {
      setError(t("admin.generic.uploads.writePermission"))
      return
    }
    preflightCount.current += 1
    setPreflighting(true)
    setOpen(false)
    const items = selected.map((file) => ({
      id: randomUuid(),
      file,
      state: "queued" as const,
      loaded: 0,
      total: file.size,
    }))
    setTransfers((current) => [...current, ...items])
    try {
      const stats = await api.storageStats()
      if (
        !isNumber(stats.usedBytes) ||
        !isNumber(stats.quotaBytes) ||
        !isNumber(stats.maxUploadBytes)
      ) {
        throw new Error(t("admin.generic.uploads.storageUnavailable"))
      }
      const tooLarge = items.find(
        ({ file }) => file.size > Number(stats.maxUploadBytes),
      )
      if (tooLarge) {
        throw new Error(
          t("admin.generic.uploads.fileTooLarge", {
            name: tooLarge.file.name,
            limit: formatHumanBytes(Number(stats.maxUploadBytes)),
          }),
        )
      }
      const requestedBytes = items.reduce((total, item) => total + item.file.size, 0)
      if (Number(stats.usedBytes) + requestedBytes > Number(stats.quotaBytes)) {
        throw new Error(
          t("admin.generic.uploads.insufficientStorage", {
            requested: formatHumanBytes(requestedBytes),
            available: formatHumanBytes(
              Math.max(0, Number(stats.quotaBytes) - Number(stats.usedBytes)),
            ),
          }),
        )
      }
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : t("admin.generic.uploads.preflightFailedFallback")
      setError(message)
      setTransfers((current) =>
        current.map((transfer) =>
          items.some((item) => item.id === transfer.id)
            ? { ...transfer, state: "failed", error: message }
            : transfer,
        ),
      )
      finishPreflight()
      return
    }

    finishPreflight()
    let nextIndex = 0
    const worker = async () => {
      while (nextIndex < items.length) {
        const item = items[nextIndex]
        nextIndex += 1
        if (!item) continue
        const releaseUploadSlot = await uploadLimiter.acquire()
        if (cancelledIds.current.has(item.id)) {
          releaseUploadSlot()
          continue
        }
        const controller = new AbortController()
        controllers.current.set(item.id, controller)
        const startedAt = Date.now()
        updateTransfer(item.id, { state: "uploading", startedAt })
        try {
          await api.uploadAssetWithProgress(
            item.file,
            controller.signal,
            (loaded, total) =>
              updateTransfer(item.id, { loaded, total }),
          )
          updateTransfer(item.id, {
            state: "complete",
            loaded: item.file.size,
            total: item.file.size,
          })
          window.setTimeout(() => removeTransfer(item.id), 2200)
        } catch (cause) {
          const cancelled = controller.signal.aborted
          updateTransfer(item.id, {
            state: cancelled ? "cancelled" : "failed",
            error:
              cancelled
                ? undefined
                : cause instanceof Error
                  ? cause.message
                  : t("admin.generic.uploads.transferFailed"),
          })
        } finally {
          controllers.current.delete(item.id)
          releaseUploadSlot()
        }
      }
    }
    await Promise.all(
      Array.from(
        { length: Math.min(maxConcurrentTransfers, items.length) },
        () => worker(),
      ),
    )
    if (items.some((item) => !cancelledIds.current.has(item.id))) onUploaded()
  }

  function formatEta(transfer: Transfer) {
    if (
      transfer.state !== "uploading" ||
      !transfer.startedAt ||
      transfer.loaded <= 0 ||
      transfer.total <= transfer.loaded
    ) {
      return ""
    }
    const secondsElapsed = Math.max(1, (Date.now() - transfer.startedAt) / 1000)
    const bytesPerSecond = transfer.loaded / secondsElapsed
    const secondsRemaining = Math.ceil(
      (transfer.total - transfer.loaded) / bytesPerSecond,
    )
    return t("admin.generic.uploads.eta", {
      duration: formatDuration(secondsRemaining),
    })
  }

  function transferStateLabel(state: TransferState) {
    return t(`admin.generic.uploads.states.${state}`)
  }

  function finishPreflight() {
    preflightCount.current = Math.max(0, preflightCount.current - 1)
    setPreflighting(preflightCount.current > 0)
  }

  return (
    <>
      <Button
        variant="primary"
        icon={<ImagePlus aria-hidden="true" />}
        disabled={!canWrite || preflighting}
        data-tour="media-import"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        {t("admin.generic.import")}
      </Button>
      {open ? (
        <Modal
          title={t("admin.generic.uploads.title")}
          onClose={() => setOpen(false)}
        >
          <div className="media-upload-dialog stack">
            <div className="media-upload-dialog__intro">
              <span className="media-upload-dialog__icon" aria-hidden="true">
                <ImagePlus />
              </span>
              <Text id={uploadHelpId}>{t("admin.generic.uploads.help")}</Text>
            </div>
            {error ? (
              <Notice
                tone="danger"
                title={t("admin.generic.uploads.preflightFailed")}
              >
                {error}
              </Notice>
            ) : null}
            <input
              ref={inputRef}
              className="sr-only"
              type="file"
              accept="image/*,video/*,audio/*,application/pdf"
              multiple
              tabIndex={-1}
              aria-hidden="true"
              disabled={!canWrite || preflighting}
              onChange={(event) => {
                void uploadFiles(event.target.files)
                event.target.value = ""
              }}
            />
            <Button
              className="media-upload-dialog__choose"
              variant="secondary"
              icon={<ImagePlus aria-hidden="true" />}
              disabled={!canWrite || preflighting}
              aria-describedby={uploadHelpId}
              onClick={() => inputRef.current?.click()}
            >
              {t("admin.generic.chooseMedia")}
            </Button>
          </div>
        </Modal>
      ) : null}
      {transfers.length ? (
        <section
          className="transfer-manager"
          aria-label={t("admin.generic.uploads.title")}
          role="region"
        >
          <div className="transfer-manager__header">
            <Text as="h2">{t("admin.generic.uploads.title")}</Text>
            <span className="transfer-manager__count" aria-hidden="true">
              {transfers.length}
            </span>
          </div>
          <ul className="transfer-manager__list">
            {transfers.map((transfer) => {
              const eta = formatEta(transfer)
              const progress =
                transfer.state === "complete"
                  ? 100
                  : transfer.total > 0
                    ? Math.min(
                        100,
                        Math.round((transfer.loaded / transfer.total) * 100),
                      )
                    : 0
              const cancellable =
                transfer.state === "queued" || transfer.state === "uploading"
              return (
                <li
                  className={`transfer-manager__item transfer-manager__item--${transfer.state}`}
                  key={transfer.id}
                >
                  <div className="transfer-manager__file">
                    <span>
                      <strong>{transfer.file.name}</strong>
                      <small className="transfer-manager__meta">
                        <span>{formatHumanBytes(transfer.file.size)}</span>
                        <span
                          className="transfer-manager__state"
                          aria-live="polite"
                          aria-atomic="true"
                        >
                          {transferStateLabel(transfer.state)}
                        </span>
                        {eta ? ` · ${eta}` : ""}
                      </small>
                      {transfer.error ? (
                        <small
                          className="transfer-manager__error"
                          role="alert"
                        >
                          {transfer.error}
                        </small>
                      ) : null}
                    </span>
                    {transfer.state === "failed" ? (
                      <Button
                        className="transfer-manager__retry"
                        variant="secondary"
                        icon={<RotateCcw aria-hidden="true" />}
                        aria-label={t("admin.generic.uploads.retryTransfer", {
                          name: transfer.file.name,
                        })}
                        disabled={!canWrite || preflighting}
                        onClick={() => retryTransfer(transfer)}
                      >
                        {t("admin.generic.uploads.retry")}
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      aria-label={t(
                        cancellable
                          ? "admin.generic.uploads.cancel"
                          : "admin.generic.uploads.dismiss",
                        { name: transfer.file.name },
                      )}
                      onClick={() => cancelTransfer(transfer)}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="transfer-manager__progress">
                    <progress
                      max={100}
                      value={progress}
                      aria-label={t("admin.generic.uploads.progress", {
                        name: transfer.file.name,
                        percent: progress,
                      })}
                    />
                    <span aria-hidden="true">{progress}%</span>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}
    </>
  )
}
