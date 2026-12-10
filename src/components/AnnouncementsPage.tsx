import { useEffect, useMemo, useState, type FormEvent } from "react"
import { useAdminApi, type ApiRecord } from "../api/adminApi"
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  Notice,
  Select,
  Text,
  Textarea,
  useDialogs,
} from "./ui"
import { useLocale } from "../../localization/react"

type Priority = "normal" | "high" | "urgent"

type AnnouncementData = {
  title: string
  message: string
  priority: Priority
  startsAt: string
  endsAt: string
  screenIds: string[]
  groupIds: string[]
  enabled: boolean
}

export type AnnouncementLifecycleStatus =
  | "scheduled"
  | "active"
  | "paused"
  | "ended"

export function announcementLifecycleStatus(
  data: Pick<AnnouncementData, "startsAt" | "endsAt" | "enabled">,
  now: Date | number = Date.now(),
): AnnouncementLifecycleStatus {
  const currentTime = now instanceof Date ? now.getTime() : now
  const startsAt = Date.parse(data.startsAt)
  const endsAt = Date.parse(data.endsAt)
  if (Number.isFinite(endsAt) && endsAt <= currentTime) return "ended"
  if (!data.enabled) return "paused"
  if (!Number.isFinite(startsAt) || startsAt > currentTime) return "scheduled"
  return "active"
}

type AnnouncementRecord = ApiRecord & {
  id: string
  name: string
  version?: number
  data: AnnouncementData
  publishedData?: AnnouncementData | null
  publishedAt?: string | Date | null
}

type ScreenRecord = ApiRecord & {
  id: string
  name: string
}

type GroupRecord = ApiRecord & {
  id: string
  name: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function announcementRecord(value: ApiRecord): AnnouncementRecord | null {
  if (
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    !isRecord(value.data)
  ) {
    return null
  }
  const data = value.data
  if (
    typeof data.title !== "string" ||
    typeof data.message !== "string" ||
    typeof data.startsAt !== "string" ||
    typeof data.endsAt !== "string" ||
    !Array.isArray(data.screenIds) ||
    !data.screenIds.every((id) => typeof id === "string") ||
    (data.groupIds !== undefined &&
      (!Array.isArray(data.groupIds) ||
        !data.groupIds.every((id) => typeof id === "string"))) ||
    (data.priority !== undefined &&
      data.priority !== "normal" &&
      data.priority !== "high" &&
      data.priority !== "urgent") ||
    (data.enabled !== undefined && typeof data.enabled !== "boolean") ||
    (value.publishedData !== undefined &&
      value.publishedData !== null &&
      !isRecord(value.publishedData))
  ) {
    return null
  }
  return {
    ...value,
    id: value.id,
    name: value.name,
    data: {
      title: data.title,
      message: data.message,
      priority: (data.priority as Priority | undefined) || "normal",
      startsAt: data.startsAt,
      endsAt: data.endsAt,
      screenIds: data.screenIds as string[],
      groupIds: Array.isArray(data.groupIds)
        ? (data.groupIds as string[])
        : [],
      enabled: data.enabled !== false,
    },
    publishedData: isRecord(value.publishedData)
      ? (value.publishedData as unknown as AnnouncementData)
      : null,
  }
}

function toLocalDateTime(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ""
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}

function fromLocalDateTime(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : ""
}

export function immediateUrgentSchedule(now = new Date()) {
  const end = new Date(now.getTime() + 2 * 60 * 60_000)
  return {
    priority: "urgent" as const,
    startsAt: now.toISOString(),
    endsAt: end.toISOString(),
    enabled: true,
  }
}

function createDraft(): AnnouncementData {
  const now = new Date()
  const end = new Date(now.getTime() + 2 * 60 * 60_000)
  return {
    title: "",
    message: "",
    priority: "normal",
    startsAt: toLocalDateTime(now.toISOString()),
    endsAt: toLocalDateTime(end.toISOString()),
    screenIds: [],
    groupIds: [],
    enabled: true,
  }
}

export function AnnouncementsPage({ canWrite }: { canWrite: boolean }) {
  const api = useAdminApi()
  const { t, locale } = useLocale()
  const { confirm } = useDialogs()
  const [records, setRecords] = useState<AnnouncementRecord[]>([])
  const [screens, setScreens] = useState<ScreenRecord[]>([])
  const [groups, setGroups] = useState<GroupRecord[]>([])
  const [draft, setDraft] = useState<AnnouncementData>(createDraft)
  const [editingId, setEditingId] = useState("")
  const [preview, setPreview] = useState<AnnouncementRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [urgentSending, setUrgentSending] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")
  const [attempt, setAttempt] = useState(0)
  const [currentTime, setCurrentTime] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError("")
    async function loadAll(domain: string) {
      const allItems: ApiRecord[] = []
      let page = 1
      let total = 0
      do {
        const result = await api.query(domain, {
          page,
          signal: controller.signal,
        })
        allItems.push(...result.items)
        total = result.total
        page += 1
        if (page > 1000 && allItems.length < total) {
          throw new Error(t("admin.announcements.tooManyRecords"))
        }
      } while (allItems.length < total)
      return allItems
    }

    void Promise.all([
      loadAll("announcements"),
      loadAll("screens"),
      loadAll("groups"),
    ])
      .then(([announcementResult, screenResult, groupResult]) => {
        if (controller.signal.aborted) return
        const valid = announcementResult
          .map(announcementRecord)
          .filter((record): record is AnnouncementRecord => record !== null)
        if (valid.length !== announcementResult.length) {
          throw new Error(t("admin.announcements.invalidRecord"))
        }
        const validScreens = screenResult.filter(
          (screen): screen is ScreenRecord =>
            typeof screen.id === "string" &&
            typeof screen.name === "string",
        )
        if (validScreens.length !== screenResult.length) {
          throw new Error(t("admin.announcements.invalidScreens"))
        }
        const validGroups = groupResult.filter(
          (group): group is GroupRecord =>
            typeof group.id === "string" &&
            typeof group.name === "string",
        )
        if (validGroups.length !== groupResult.length) {
          throw new Error(t("admin.announcements.invalidGroups"))
        }
        setRecords(valid)
        setScreens(validScreens)
        setGroups(validGroups)
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : t("admin.announcements.loadFailed"))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [api, attempt, t])

  const screenNames = useMemo(
    () => new Map(screens.map((screen) => [screen.id, screen.name])),
    [screens],
  )
  const groupNames = useMemo(
    () => new Map(groups.map((group) => [group.id, group.name])),
    [groups],
  )

  function startEdit(record: AnnouncementRecord) {
    setEditingId(record.id)
    setDraft({
      ...record.data,
      startsAt: toLocalDateTime(record.data.startsAt),
      endsAt: toLocalDateTime(record.data.endsAt),
      screenIds: [...record.data.screenIds],
      groupIds: [...record.data.groupIds],
    })
    setError("")
    setSuccess("")
  }

  function resetEditor() {
    setEditingId("")
    setDraft(createDraft())
  }

  function toggleScreen(screenId: string) {
    setDraft((current) => ({
      ...current,
      screenIds: current.screenIds.includes(screenId)
        ? current.screenIds.filter((id) => id !== screenId)
        : [...current.screenIds, screenId],
    }))
  }

  function toggleGroup(groupId: string) {
    setDraft((current) => ({
      ...current,
      groupIds: current.groupIds.includes(groupId)
        ? current.groupIds.filter((id) => id !== groupId)
        : [...current.groupIds, groupId],
    }))
  }

  async function saveAnnouncement(event: FormEvent) {
    event.preventDefault()
    setError("")
    setSuccess("")
    if (!canWrite) {
      setError(t("admin.announcements.permissionDenied"))
      return
    }
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const sendUrgentNow =
      !editingId &&
      submitter instanceof HTMLButtonElement &&
      submitter.dataset.sendUrgent === "true"
    const effectiveDraft = {
      ...draft,
      ...(sendUrgentNow ? immediateUrgentSchedule() : {}),
    }
    if (
      sendUrgentNow &&
      (!effectiveDraft.title.trim() || !effectiveDraft.message.trim())
    ) {
      setError(t("admin.announcements.urgentFieldsRequired"))
      return
    }
    if (!effectiveDraft.screenIds.length && !effectiveDraft.groupIds.length) {
      setError(t("admin.announcements.screenRequired"))
      return
    }
    const startsAt = sendUrgentNow
      ? effectiveDraft.startsAt
      : fromLocalDateTime(effectiveDraft.startsAt)
    const endsAt = sendUrgentNow
      ? effectiveDraft.endsAt
      : fromLocalDateTime(effectiveDraft.endsAt)
    if (!startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) {
      setError(t("admin.announcements.invalidWindow"))
      return
    }
    const data = { ...effectiveDraft, startsAt, endsAt }
    setBusy(true)
    setUrgentSending(sendUrgentNow)
    try {
      const saved = editingId
        ? await api.update("announcements", editingId, {
            id: editingId,
            name: data.title,
            data,
            version:
              records.find((record) => record.id === editingId)?.version,
          })
        : await api.create("announcements", {
            name: data.title,
            data,
          })
      if (!isRecord(saved) || !isRecord(saved.record)) {
        throw new Error(t("admin.announcements.saveNotConfirmed"))
      }
      const record = announcementRecord(saved.record)
      if (!record) throw new Error(t("admin.announcements.saveNotConfirmed"))
      setRecords((current) => [
        record,
        ...current.filter((item) => item.id !== record.id),
      ])
      setSuccess(t(sendUrgentNow
        ? "admin.announcements.urgentSent"
        : "admin.announcements.saved"))
      resetEditor()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("admin.announcements.saveFailed"))
    } finally {
      setBusy(false)
      setUrgentSending(false)
    }
  }

  async function setAnnouncementEnabled(
    record: AnnouncementRecord,
    enabled: boolean,
  ) {
    if (!canWrite || busy) return
    setBusy(true)
    setError("")
    setSuccess("")
    const optimisticRecord = {
      ...record,
      data: { ...record.data, enabled },
    }
    setRecords((current) =>
      current.map((item) =>
        item.id === record.id ? optimisticRecord : item,
      ),
    )
    try {
      const result = await api.update("announcements", record.id, {
        id: record.id,
        name: record.name,
        data: optimisticRecord.data,
        version: record.version,
      })
      if (!isRecord(result) || !isRecord(result.record)) {
        throw new Error(t("admin.announcements.saveNotConfirmed"))
      }
      const updated = announcementRecord(result.record)
      if (!updated) throw new Error(t("admin.announcements.saveNotConfirmed"))
      setRecords((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      )
      setSuccess(t(enabled
        ? "admin.announcements.enabledConfirmed"
        : "admin.announcements.disabledConfirmed"))
    } catch (cause) {
      setRecords((current) =>
        current.map((item) => item.id === record.id ? record : item),
      )
      setError(cause instanceof Error ? cause.message : t("admin.announcements.saveFailed"))
    } finally {
      setBusy(false)
    }
  }

  async function deleteAnnouncement(record: AnnouncementRecord) {
    if (!canWrite || busy) return
    if (!(await confirm(t("admin.announcements.confirmDelete", { title: record.data.title })))) {
      return
    }
    setBusy(true)
    setError("")
    setSuccess("")
    try {
      await api.remove("announcements", record.id)
      setRecords((current) => current.filter((item) => item.id !== record.id))
      if (editingId === record.id) resetEditor()
      setSuccess(t("admin.announcements.deleted"))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("admin.announcements.deleteFailed"))
    } finally {
      setBusy(false)
    }
  }

  function formatWindow(data: AnnouncementData) {
    return `${new Date(data.startsAt).toLocaleString(locale)} – ${new Date(data.endsAt).toLocaleString(locale)}`
  }

  return (
    <>
      <header className="page-header">
        <div>
          <Text as="span" className="page-header__eyebrow">
            {t("admin.announcements.eyebrow")}
          </Text>
          <Text as="h1">{t("admin.announcements.title")}</Text>
          <Text>{t("admin.announcements.description")}</Text>
        </div>
        <Button
          variant="secondary"
          onClick={() => setAttempt((value) => value + 1)}
          disabled={loading || busy}
        >
          {t("common.retry")}
        </Button>
      </header>
      {error ? (
        <Notice tone="danger" title={t("admin.announcements.operationFailed")}>
          {error}
        </Notice>
      ) : null}
      {success ? (
        <Notice tone="success" title={t("admin.announcements.operationConfirmed")}>
          {success}
        </Notice>
      ) : null}
      {loading ? (
        <EmptyState
          title={t("admin.announcements.loading")}
          description={t("admin.announcements.loadingHelp")}
          loading
        />
      ) : (
        <div className="announcements-page">
          <Card
            title={
              editingId
                ? t("admin.announcements.editTitle")
                : t("admin.announcements.createTitle")
            }
          >
            {!canWrite ? (
              <Notice tone="neutral" title={t("admin.announcements.readOnly")}>
                {t("admin.announcements.readOnlyHelp")}
              </Notice>
            ) : null}
            <form className="announcement-form" onSubmit={(event) => void saveAnnouncement(event)}>
              <fieldset disabled={!canWrite || busy} className="announcement-form__fieldset">
                <Field label={t("admin.announcements.titleField")}>
                  <Input
                    maxLength={180}
                    required
                    value={draft.title}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, title: event.target.value }))
                    }
                  />
                </Field>
                <Field label={t("admin.announcements.message")}>
                  <Textarea
                    maxLength={2000}
                    rows={4}
                    required
                    value={draft.message}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, message: event.target.value }))
                    }
                  />
                </Field>
                <Field label={t("admin.announcements.priority")}>
                  <Select
                    value={draft.priority}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        priority: event.target.value as Priority,
                      }))
                    }
                  >
                    <option value="normal">{t("admin.announcements.priorityNormal")}</option>
                    <option value="high">{t("admin.announcements.priorityHigh")}</option>
                    <option value="urgent">{t("admin.announcements.priorityUrgent")}</option>
                  </Select>
                </Field>
                <div className="announcement-form__dates">
                  <Field label={t("admin.announcements.startsAt")}>
                    <Input
                      type="datetime-local"
                      required
                      value={draft.startsAt}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, startsAt: event.target.value }))
                      }
                    />
                  </Field>
                  <Field label={t("admin.announcements.endsAt")}>
                    <Input
                      type="datetime-local"
                      required
                      value={draft.endsAt}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, endsAt: event.target.value }))
                      }
                    />
                  </Field>
                </div>
                <Field label={t("admin.announcements.screens")} hint={t("admin.announcements.screensHelp")}>
                  <div className="announcement-screen-list">
                    {screens.length ? screens.map((screen) => (
                      <label key={screen.id} className="announcement-screen-option">
                        <input
                          type="checkbox"
                          checked={draft.screenIds.includes(screen.id)}
                          onChange={() => toggleScreen(screen.id)}
                        />
                        <span>{screen.name}</span>
                      </label>
                    )) : <Text>{t("admin.announcements.noScreens")}</Text>}
                  </div>
                </Field>
                <Field label={t("admin.announcements.groups")} hint={t("admin.announcements.groupsHelp")}>
                  <div className="announcement-screen-list">
                    {groups.length ? groups.map((group) => (
                      <label key={group.id} className="announcement-screen-option">
                        <input
                          type="checkbox"
                          checked={draft.groupIds.includes(group.id)}
                          onChange={() => toggleGroup(group.id)}
                        />
                        <span>{group.name}</span>
                      </label>
                    )) : <Text>{t("admin.announcements.noGroups")}</Text>}
                  </div>
                </Field>
                <label className="announcement-enabled">
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, enabled: event.target.checked }))
                    }
                  />
                  <span>{t("admin.announcements.enabled")}</span>
                </label>
              </fieldset>
              <div className="announcement-form__actions">
                <Button type="submit" variant="primary" disabled={!canWrite || busy}>
                  {busy ? t("common.saving") : t("admin.announcements.save")}
                </Button>
                {!editingId ? (
                  <Button
                    type="submit"
                    variant="danger"
                    formNoValidate
                    disabled={!canWrite || busy}
                    data-send-urgent="true"
                  >
                    {urgentSending
                      ? t("admin.announcements.sendingUrgent")
                      : t("admin.announcements.sendUrgentNow")}
                  </Button>
                ) : null}
                {editingId ? (
                  <Button onClick={resetEditor} disabled={busy}>
                    {t("common.cancel")}
                  </Button>
                ) : null}
              </div>
            </form>
          </Card>
          <Card title={t("admin.announcements.listTitle")}>
            {records.length ? (
              <div className="announcement-list">
                {records.map((record) => {
                  const lifecycle = announcementLifecycleStatus(
                    record.data,
                    currentTime,
                  )
                  return (
                    <article className="announcement-row" key={record.id}>
                      <div className="announcement-row__content">
                        <div className="announcement-row__title">
                          <Text as="h3">{record.data.title}</Text>
                          <Badge tone={record.data.priority === "urgent" ? "danger" : record.data.priority === "high" ? "warning" : "neutral"}>
                            {t(`admin.announcements.priority${record.data.priority[0].toUpperCase()}${record.data.priority.slice(1)}`)}
                          </Badge>
                          <Badge tone={
                            lifecycle === "active"
                              ? "success"
                              : lifecycle === "scheduled"
                                ? "accent"
                                : lifecycle === "paused"
                                  ? "warning"
                                  : "neutral"
                          }>
                            {t(`admin.announcements.lifecycleStatus.${lifecycle}`)}
                          </Badge>
                        </div>
                        <Text>{record.data.message}</Text>
                        <small>{formatWindow(record.data)}</small>
                        <small>
                          {[
                            ...record.data.screenIds.map((id) => screenNames.get(id) || id),
                            ...record.data.groupIds.map((id) => groupNames.get(id) || id),
                          ].join(", ")}
                        </small>
                      </div>
                      <div className="announcement-row__actions">
                        <Button onClick={() => setPreview(record)}>{t("admin.announcements.preview")}</Button>
                        <Button onClick={() => startEdit(record)} disabled={!canWrite || busy}>{t("common.edit")}</Button>
                        <Button
                          onClick={() =>
                            void setAnnouncementEnabled(
                              record,
                              !record.data.enabled,
                            )
                          }
                          disabled={!canWrite || busy}
                          aria-label={t(
                            record.data.enabled
                              ? "admin.announcements.disableAnnouncement"
                              : "admin.announcements.enableAnnouncement",
                            { title: record.data.title },
                          )}
                        >
                          {t(record.data.enabled
                            ? "admin.announcements.disable"
                            : "admin.announcements.enable")}
                        </Button>
                        <Button variant="danger" onClick={() => void deleteAnnouncement(record)} disabled={!canWrite || busy}>
                          {t("common.delete")}
                        </Button>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <EmptyState
                title={t("admin.announcements.empty")}
                description={t("admin.announcements.emptyHelp")}
              />
            )}
          </Card>
        </div>
      )}
      {preview ? (
        <Modal title={t("admin.announcements.preview")} onClose={() => setPreview(null)}>
          <div className={`announcement-preview announcement-preview--${preview.data.priority}`}>
            <article className="announcement-preview__player">
              <strong className="announcement-preview__priority">
                {t(`admin.announcements.priority${preview.data.priority[0].toUpperCase()}${preview.data.priority.slice(1)}`)}
              </strong>
              <Text as="h2" className="announcement-preview__title">{preview.data.title}</Text>
              <Text className="announcement-preview__message">{preview.data.message}</Text>
            </article>
            <div className="announcement-preview__details">
              <Text className="announcement-preview__window">{formatWindow(preview.data)}</Text>
              <Text className="announcement-preview__targets">
                {[
                  ...preview.data.screenIds.map((id) => screenNames.get(id) || id),
                  ...preview.data.groupIds.map((id) => groupNames.get(id) || id),
                ].join(", ")}
              </Text>
            </div>
          </div>
          <Button onClick={() => setPreview(null)}>{t("common.close")}</Button>
        </Modal>
      ) : null}
    </>
  )
}
