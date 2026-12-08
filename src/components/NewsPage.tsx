import { useEffect, useState, type FormEvent } from "react"
import { newsDataSchema } from "../../packages/contracts/src/index.js"
import { useAdminApi, type ApiRecord } from "../api/adminApi"
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Notice,
  Select,
  Text,
  Textarea,
  useDialogs,
} from "./ui"
import { useLocale } from "../../localization/react"

type NewsData = {
  title: string
  message: string
  startsAt?: string
  endsAt?: string
  appearance: "default" | "warning" | "alert" | "none"
  durationSeconds?: number
}

type NewsDraft = {
  title: string
  message: string
  startsAt: string
  endsAt: string
  appearance: NewsData["appearance"]
}

type NewsRecord = ApiRecord & {
  id: string
  name: string
  version?: number
  data: NewsData
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function newsRecord(value: ApiRecord): NewsRecord | null {
  if (
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    !isRecord(value.data)
  ) {
    return null
  }
  const parsed = newsDataSchema.safeParse(value.data)
  return parsed.success
    ? {
        ...value,
        id: value.id,
        name: value.name,
        data: parsed.data,
      }
    : null
}

function toLocalDateTimeInput(value: Date | string) {
  const date = typeof value === "string" ? new Date(value) : value
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}

function isNewsAppearance(value: string): value is NewsDraft["appearance"] {
  return (
    value === "default" ||
    value === "warning" ||
    value === "alert" ||
    value === "none"
  )
}

function createDraft(): NewsDraft {
  const startsAt = new Date()
  const endsAt = new Date(startsAt.getTime() + 2 * 60 * 60_000)
  return {
    title: "",
    message: "",
    startsAt: toLocalDateTimeInput(startsAt),
    endsAt: toLocalDateTimeInput(endsAt),
    appearance: "default",
  }
}

export function NewsPage({ canWrite }: { canWrite: boolean }) {
  const api = useAdminApi()
  const { locale, t } = useLocale()
  const { confirm } = useDialogs()
  const [records, setRecords] = useState<NewsRecord[]>([])
  const [draft, setDraft] = useState<NewsDraft>(createDraft)
  const [editingId, setEditingId] = useState("")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError("")

    async function loadAll() {
      const allItems: ApiRecord[] = []
      let page = 1
      let total = 0
      do {
        const result = await api.query("news", {
          page,
          signal: controller.signal,
        })
        allItems.push(...result.items)
        total = result.total
        page += 1
        if (page > 1000 && allItems.length < total) {
          throw new Error(t("admin.news.tooManyRecords"))
        }
      } while (allItems.length < total)

      const valid = allItems
        .map(newsRecord)
        .filter((record): record is NewsRecord => record !== null)
      if (valid.length !== allItems.length) {
        throw new Error(t("admin.news.invalidRecord"))
      }
      return valid
    }

    void loadAll()
      .then((items) => {
        if (!controller.signal.aborted) setRecords(items)
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : t("admin.news.loadFailed"))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [api, attempt, t])

  function resetEditor() {
    setEditingId("")
    setDraft(createDraft())
  }

  function startEdit(record: NewsRecord) {
    setEditingId(record.id)
    const startsAt = record.data.startsAt
      ? new Date(record.data.startsAt)
      : new Date()
    const endsAt =
      record.data.endsAt
        ? new Date(record.data.endsAt)
        : new Date(Date.now() + 2 * 60 * 60_000)
    setDraft({
      title: record.data.title,
      message: record.data.message,
      startsAt: toLocalDateTimeInput(startsAt),
      endsAt: toLocalDateTimeInput(endsAt),
      appearance: record.data.appearance,
    })
    setError("")
    setSuccess("")
  }

  async function saveNews(event: FormEvent) {
    event.preventDefault()
    setError("")
    setSuccess("")
    if (!canWrite) {
      setError(t("admin.news.permissionDenied"))
      return
    }
    const startsAt = new Date(draft.startsAt)
    const endsAt = new Date(draft.endsAt)
    if (
      !Number.isFinite(startsAt.getTime()) ||
      !Number.isFinite(endsAt.getTime()) ||
      endsAt <= startsAt
    ) {
      setError(t("admin.news.invalidWindow"))
      return
    }
    const parsed = newsDataSchema.safeParse({
      ...draft,
      title: draft.title.trim(),
      message: draft.message.trim(),
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
    })
    if (!parsed.success) {
      setError(t("admin.news.invalidData"))
      return
    }

    setBusy(true)
    try {
      const existing = records.find((record) => record.id === editingId)
      const saved = editingId
        ? await api.update("news", editingId, {
            id: editingId,
            name: parsed.data.title,
            data: parsed.data,
            version: existing?.version,
          })
        : await api.create("news", {
            name: parsed.data.title,
            data: parsed.data,
          })
      if (!isRecord(saved) || !isRecord(saved.record)) {
        throw new Error(t("admin.news.saveNotConfirmed"))
      }
      const record = newsRecord(saved.record)
      if (!record) throw new Error(t("admin.news.saveNotConfirmed"))
      setRecords((current) => [
        record,
        ...current.filter((item) => item.id !== record.id),
      ])
      setSuccess(t("admin.news.saved"))
      resetEditor()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("admin.news.saveFailed"))
    } finally {
      setBusy(false)
    }
  }

  async function deleteNews(record: NewsRecord) {
    if (!canWrite || busy) return
    if (!(await confirm(t("admin.news.confirmDelete", { title: record.data.title })))) {
      return
    }
    setBusy(true)
    setError("")
    setSuccess("")
    try {
      await api.remove("news", record.id)
      setRecords((current) => current.filter((item) => item.id !== record.id))
      if (editingId === record.id) resetEditor()
      setSuccess(t("admin.news.deleted"))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("admin.news.deleteFailed"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <header className="page-header">
        <div>
          <Text as="span" className="page-header__eyebrow">
            {t("admin.news.eyebrow")}
          </Text>
          <Text as="h1">{t("admin.news.title")}</Text>
          <Text>{t("admin.news.description")}</Text>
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
        <Notice tone="danger" title={t("admin.news.operationFailed")}>
          {error}
        </Notice>
      ) : null}
      {success ? (
        <Notice tone="success" title={t("admin.news.operationConfirmed")}>
          {success}
        </Notice>
      ) : null}
      {loading ? (
        <EmptyState
          title={t("admin.news.loading")}
          description={t("admin.news.loadingHelp")}
          loading
        />
      ) : (
        <div className="news-page">
          <Card
            title={
              editingId
                ? t("admin.news.editTitle")
                : t("admin.news.createTitle")
            }
          >
            {!canWrite ? (
              <Notice tone="neutral" title={t("admin.news.readOnly")}>
                {t("admin.news.readOnlyHelp")}
              </Notice>
            ) : null}
            <form className="news-form" onSubmit={(event) => void saveNews(event)}>
              <fieldset disabled={!canWrite || busy} className="news-form__fieldset">
                <Field label={t("admin.news.titleField")}>
                  <Input
                    maxLength={180}
                    required
                    value={draft.title}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        title: event.target.value,
                      }))
                    }
                  />
                </Field>
                <Field
                  label={t("admin.news.message")}
                  hint={t("admin.news.messageHelp")}
                >
                  <Textarea
                    maxLength={2000}
                    rows={4}
                    required
                    value={draft.message}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        message: event.target.value,
                      }))
                    }
                  />
                </Field>
                <div className="news-form__dates">
                  <Field label={t("admin.news.startsAt")}>
                    <Input
                      type="datetime-local"
                      required
                      value={draft.startsAt}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          startsAt: event.target.value,
                        }))
                      }
                    />
                  </Field>
                  <Field label={t("admin.news.endsAt")}>
                    <Input
                      type="datetime-local"
                      required
                      value={draft.endsAt}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          endsAt: event.target.value,
                        }))
                      }
                    />
                  </Field>
                </div>
                <Field label={t("admin.news.appearance")}>
                  <Select
                    value={draft.appearance}
                    onChange={(event) => {
                      const appearance = event.target.value
                      if (!isNewsAppearance(appearance)) return
                      setDraft((current) => ({
                        ...current,
                        appearance,
                      }))
                    }}
                  >
                    <option value="default">{t("admin.news.appearanceDefault")}</option>
                    <option value="warning">{t("admin.news.appearanceWarning")}</option>
                    <option value="alert">{t("admin.news.appearanceAlert")}</option>
                    <option value="none">{t("admin.news.appearanceNone")}</option>
                  </Select>
                </Field>
              </fieldset>
              <div className="news-form__actions">
                <Button type="submit" variant="primary" disabled={!canWrite || busy}>
                  {busy ? t("common.saving") : t("admin.news.save")}
                </Button>
                {editingId ? (
                  <Button onClick={resetEditor} disabled={busy}>
                    {t("common.cancel")}
                  </Button>
                ) : null}
              </div>
            </form>
          </Card>
          <Card title={t("admin.news.listTitle")}>
            {records.length ? (
              <div className="news-list">
                {records.map((record) => (
                  <article className="news-row" key={record.id}>
                    <div className="news-row__content">
                      <div className="news-row__title">
                        <Text as="h3">{record.data.title}</Text>
                        <Badge tone="accent">
                          {t(`admin.news.appearance${record.data.appearance[0].toUpperCase()}${record.data.appearance.slice(1)}`)}
                        </Badge>
                      </div>
                      <Text>
                        {record.data.startsAt && record.data.endsAt
                          ? `${new Intl.DateTimeFormat(locale, {
                              dateStyle: "short",
                              timeStyle: "short",
                            }).format(new Date(record.data.startsAt))} – ${new Intl.DateTimeFormat(
                              locale,
                              { dateStyle: "short", timeStyle: "short" },
                            ).format(new Date(record.data.endsAt))}`
                          : t("admin.news.legacyWindow")}
                      </Text>
                      <Text>{record.data.message}</Text>
                    </div>
                    <div className="news-row__actions">
                      <Button
                        onClick={() => startEdit(record)}
                        disabled={!canWrite || busy}
                      >
                        {t("common.edit")}
                      </Button>
                      <Button
                        variant="danger"
                        onClick={() => void deleteNews(record)}
                        disabled={!canWrite || busy}
                      >
                        {t("common.delete")}
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                title={t("admin.news.empty")}
                description={t("admin.news.emptyHelp")}
              />
            )}
          </Card>
        </div>
      )}
    </>
  )
}
