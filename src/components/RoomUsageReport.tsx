import { useEffect, useState } from "react"
import { useAdminApi, type ApiRecord } from "../api/adminApi"
import { formatNumber, plural } from "../../localization/runtime"
import { useLocale } from "../../localization/react"
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Notice,
  Select,
  Text,
} from "./ui"
import { buildRoomUsagePdf, type PdfLine } from "./roomUsagePdf"

const pageSize = 50

function dateFilterValue(value: string, nextDay = false) {
  const date = new Date(`${value}T00:00:00`)
  if (nextDay) date.setDate(date.getDate() + 1)
  return date.toISOString()
}

function durationLabel(
  value: unknown,
  locale: string,
  t: (key: string, params?: Record<string, string | number>) => string,
) {
  const minutes = Math.max(0, Math.round(Number(value) || 0))
  const amount = (count: number) => formatNumber(locale, count)
  const unit = (count: number, key: string) =>
    plural(locale, count, {
      one: t(`admin.roomUsage.duration.${key}One`),
      other: t(`admin.roomUsage.duration.${key}Other`),
    }).replace("{count}", amount(count))
  if (minutes < 60) return unit(minutes, "minute")
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60)
    const rest = minutes % 60
    return rest
      ? `${unit(hours, "hour")} ${unit(rest, "minute")}`
      : unit(hours, "hour")
  }
  const days = Math.floor(minutes / (24 * 60))
  const remainingHours = Math.floor((minutes % (24 * 60)) / 60)
  if (days < 30) {
    return remainingHours
      ? `${unit(days, "day")} ${unit(remainingHours, "hour")}`
      : unit(days, "day")
  }
  const months = Math.floor(days / 30)
  const remainingDays = days % 30
  return remainingDays
    ? `${unit(months, "month")} ${unit(remainingDays, "day")}`
    : unit(months, "month")
}

function recordText(record: ApiRecord, key: string) {
  const value = record[key]
  return typeof value === "string" ? value : ""
}

function roomName(record: ApiRecord, unnamedRoom: string) {
  return recordText(record, "roomName") || unnamedRoom
}

function roomNumber(record: ApiRecord) {
  return recordText(record, "roomNumber")
}

function eventDateTime(value: unknown) {
  if (typeof value !== "string" || !value) return "—"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "—" : date
}

function eventStatus(event: ApiRecord, t: (key: string) => string) {
  const status =
    typeof event.status === "string" ? event.status : "scheduled"
  const statusLabel = t(`admin.roomUsage.status.${status}`)
  return event.organizerNoShow === true
    ? `${statusLabel} · ${t(
        event.isRecurringSeries === true
          ? "admin.roomUsage.organizerNoShowSeries"
          : "admin.roomUsage.organizerNoShow",
      )}`
    : statusLabel
}

function pdfEventLine(
  event: ApiRecord,
  locale: string,
  t: (key: string) => string,
) {
  const startsAt = eventDateTime(event.startsAt)
  const endsAt = eventDateTime(event.endsAt)
  const date =
    startsAt instanceof Date ? startsAt.toLocaleDateString(locale) : "—"
  const start =
    startsAt instanceof Date
      ? startsAt.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
      : "—"
  const end =
    endsAt instanceof Date
      ? endsAt.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
      : "—"
  return `• ${recordText(event, "title") || t("admin.roomUsage.untitledEvent")} · ${date} · ${start}–${end} · ${eventStatus(event, t)}`
}

export function RoomUsageReport() {
  const api = useAdminApi()
  const { locale, t } = useLocale()
  const [records, setRecords] = useState<ApiRecord[]>([])
  const [rooms, setRooms] = useState<ApiRecord[]>([])
  const [summary, setSummary] = useState<ApiRecord>({})
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [roomId, setRoomId] = useState("")
  const [search, setSearch] = useState("")
  const [includeSummary, setIncludeSummary] = useState(true)
  const [includeLocation, setIncludeLocation] = useState(true)
  const [includeEvents, setIncludeEvents] = useState(true)
  const [includeDuration, setIncludeDuration] = useState(true)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState("")
  const incompleteDateRange = Boolean(from) !== Boolean(to)

  useEffect(() => {
    let active = true
    void api
      .query("rooms", { page: 1 })
      .then(async (firstPage) => {
        const allRooms = [...firstPage.items]
        const pageCount = Math.ceil(firstPage.total / pageSize)
        for (let currentPage = 2; currentPage <= pageCount; currentPage += 1) {
          const result = await api.query("rooms", { page: currentPage })
          allRooms.push(...result.items)
        }
        if (active) setRooms(allRooms)
      })
      .catch((cause) => {
        if (active) {
          setError(
            cause instanceof Error
              ? `${t("admin.roomUsage.roomsLoadFailed")} ${cause.message}`
              : t("admin.roomUsage.roomsLoadFailed"),
          )
        }
      })
    return () => {
      active = false
    }
  }, [api, t])

  useEffect(() => {
    let active = true
    if (incompleteDateRange) {
      setRecords([])
      setTotal(0)
      setSummary({})
      setLoading(false)
      return () => {
        active = false
      }
    }
    const controller = new AbortController()
    setLoading(true)
    setError("")
    void api
      .query("room-usage", {
        page,
        search,
        filters: {
          ...(from ? { from: dateFilterValue(from) } : {}),
          ...(to ? { to: dateFilterValue(to, true) } : {}),
          ...(roomId ? { roomId } : {}),
        },
        signal: controller.signal,
      })
      .then((result) => {
        if (!active) return
        setRecords(result.items)
        setTotal(result.total)
        setSummary(result.summary || {})
      })
      .catch((cause) => {
        if (active) {
          setRecords([])
          setTotal(0)
          setSummary({})
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.roomUsage.dataLoadFailed"),
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [api, from, incompleteDateRange, page, roomId, search, t, to])

  async function exportPdf() {
    if (incompleteDateRange) return
    setExporting(true)
    setError("")
    try {
      const allRecords: ApiRecord[] = []
      let currentPage = 1
      let pageTotal = total
      let reportSummary = summary
      while (allRecords.length < pageTotal && currentPage <= 100) {
        const result = await api.query("room-usage", {
          page: currentPage,
          search,
          filters: {
            ...(from ? { from: dateFilterValue(from) } : {}),
            ...(to ? { to: dateFilterValue(to, true) } : {}),
            ...(roomId ? { roomId } : {}),
          },
        })
        allRecords.push(...result.items)
        pageTotal = result.total
        reportSummary = result.summary || reportSummary
        currentPage += 1
      }
      if (allRecords.length < pageTotal) {
        throw new Error(t("admin.roomUsage.pageLimit"))
      }

      const dateRange =
        from || to
          ? `${from || "…"} – ${to || "…"}`
          : t("admin.roomUsage.allDates")
      const lines: PdfLine[] = [
        { text: t("admin.roomUsage.title"), size: 20, bold: true },
        { text: t("admin.roomUsage.subtitle") },
        { text: `${t("admin.roomUsage.period")}: ${dateRange}` },
        {
          text: plural(locale, allRecords.length, {
            one: t("admin.roomUsage.roomCountOne", {
              count: formatNumber(locale, allRecords.length),
            }),
            other: t("admin.roomUsage.roomCountOther", {
              count: formatNumber(locale, allRecords.length),
            }),
          }),
        },
        { text: "" },
      ]
      if (includeSummary) {
        lines.push(
          { text: t("admin.roomUsage.globalUsage"), size: 14, bold: true },
          {
            text: `${t("admin.roomUsage.events")}: ${formatNumber(locale, Number(reportSummary.eventCount) || 0)}`,
          },
          {
            text: `${t("admin.roomUsage.occupancyEvents")}: ${formatNumber(locale, Number(reportSummary.occupancyEventCount) || 0)}`,
          },
        )
        if (includeDuration) {
          lines.push({
            text: `${t("admin.roomUsage.totalDuration")}: ${durationLabel(reportSummary.durationMinutes, locale, t)}`,
          })
        }
        lines.push({ text: "" })
      }
      for (const record of allRecords) {
        const label = [
          roomName(record, t("admin.roomUsage.unnamedRoom")),
          roomNumber(record)
            ? `${t("admin.roomUsage.numberAbbreviation")} ${roomNumber(record)}`
            : "",
        ]
          .filter(Boolean)
          .join(" · ")
        lines.push({ text: label, size: 13, bold: true })
        if (includeLocation) {
          lines.push({
            text: `${t("admin.roomUsage.location")}: ${recordText(record, "roomLocation") || "—"}`,
          })
        }
        if (includeEvents) {
          lines.push({
            text: `${t("admin.roomUsage.events")}: ${formatNumber(locale, Number(record.eventCount) || 0)}`,
          })
        }
        if (includeDuration) {
          lines.push({
            text: `${t("admin.roomUsage.totalDuration")}: ${durationLabel(record.durationMinutes, locale, t)}`,
          })
        }
        if (includeEvents) {
          const events = Array.isArray(record.events)
            ? (record.events as ApiRecord[])
            : []
          if (!events.length) {
            lines.push({ text: `  ${t("admin.roomUsage.noEvents")}` })
          } else {
            for (const event of events) {
              lines.push({
                text: `  ${pdfEventLine(event, locale, t)}`,
              })
            }
          }
        }
        lines.push({ text: "" })
      }

      const blob = buildRoomUsagePdf(lines)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      const fileDate = new Date().toISOString().slice(0, 10)
      anchor.href = url
      anchor.download = `${t("admin.roomUsage.filename")}-${fileDate}.pdf`
      anchor.style.display = "none"
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("admin.roomUsage.exportFailed"),
      )
    } finally {
      setExporting(false)
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const globalRoomCount = Number(summary.roomCount) || total
  const globalEventCount = Number(summary.eventCount) || 0
  const globalDuration = Number(summary.durationMinutes) || 0

  return (
    <div className="room-usage">
      <div className="filter-bar filter-bar--search">
        <Field label={t("admin.roomUsage.searchRoom")}>
          <Input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
            placeholder={t("admin.roomUsage.searchPlaceholder")}
          />
        </Field>
        <Field label={t("admin.roomUsage.room")}>
          <Select
            value={roomId}
            onChange={(event) => {
              setRoomId(event.target.value)
              setPage(1)
            }}
          >
            <option value="">{t("admin.roomUsage.allRooms")}</option>
            {rooms.map((room) => (
              <option key={String(room.id)} value={String(room.id)}>
                {recordText(room, "name")} · {t("admin.roomUsage.numberAbbreviation")} {recordText(room, "number")}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("admin.roomUsage.from")}>
          <Input
            type="date"
            value={from}
            max={to || undefined}
            onChange={(event) => {
              setFrom(event.target.value)
              setPage(1)
            }}
          />
        </Field>
        <Field label={t("admin.roomUsage.to")}>
          <Input
            type="date"
            value={to}
            min={from || undefined}
            onChange={(event) => {
              setTo(event.target.value)
              setPage(1)
            }}
          />
        </Field>
        <Button
          variant="secondary"
          onClick={() => void exportPdf()}
          disabled={loading || exporting || incompleteDateRange || !records.length}
        >
          {exporting ? t("admin.roomUsage.preparing") : t("admin.roomUsage.exportPdf")}
        </Button>
      </div>
      <fieldset className="room-usage__sections">
        <legend>{t("admin.roomUsage.reportSections")}</legend>
        <label>
          <input
            type="checkbox"
            checked={includeSummary}
            onChange={(event) => setIncludeSummary(event.target.checked)}
          />
          {t("admin.roomUsage.includeSummary")}
        </label>
        <label>
          <input
            type="checkbox"
            checked={includeLocation}
            onChange={(event) => setIncludeLocation(event.target.checked)}
          />
          {t("admin.roomUsage.includeLocation")}
        </label>
        <label>
          <input
            type="checkbox"
            checked={includeEvents}
            onChange={(event) => setIncludeEvents(event.target.checked)}
          />
          {t("admin.roomUsage.includeEvents")}
        </label>
        <label>
          <input
            type="checkbox"
            checked={includeDuration}
            onChange={(event) => setIncludeDuration(event.target.checked)}
          />
          {t("admin.roomUsage.includeDuration")}
        </label>
      </fieldset>
      {error ? (
        <Notice tone="danger" title={t("admin.roomUsage.dataUnavailable")}>
          {error}
        </Notice>
      ) : null}
      <Text className="room-usage__unit-note">
        {t("admin.roomUsage.durationHelp")}
      </Text>
      {incompleteDateRange ? (
        <Text className="room-usage__unit-note">
          {t("admin.roomUsage.completeDateRange")}
        </Text>
      ) : !from && !to ? (
        <Text className="room-usage__unit-note">
          {t("admin.roomUsage.unboundedRecurrenceHelp")}
        </Text>
      ) : null}
      <Card title={`${t("admin.roomUsage.title")} · ${formatNumber(locale, total)}`}>
        {includeSummary && !loading ? (
          <dl className="room-usage__summary">
            <div>
              <dt>{t("admin.roomUsage.roomsTotal")}</dt>
              <dd>{formatNumber(locale, globalRoomCount)}</dd>
            </div>
            <div>
              <dt>{t("admin.roomUsage.events")}</dt>
              <dd>{formatNumber(locale, globalEventCount)}</dd>
            </div>
            <div>
              <dt>{t("admin.roomUsage.totalDuration")}</dt>
              <dd>{durationLabel(globalDuration, locale, t)}</dd>
            </div>
          </dl>
        ) : null}
        {loading ? (
          <EmptyState
            loading
            title={t("admin.roomUsage.loading")}
            description={t("admin.roomUsage.loadingHelp")}
          />
        ) : records.length ? (
          <>
            <div className="room-usage__table-wrap">
              <table className="room-usage__table">
                <thead>
                  <tr>
                    <th>{t("admin.roomUsage.room")}</th>
                    <th>{t("admin.roomUsage.number")}</th>
                    {includeLocation ? <th>{t("admin.roomUsage.location")}</th> : null}
                    {includeEvents ? <th>{t("admin.roomUsage.events")}</th> : null}
                    {includeDuration ? <th>{t("admin.roomUsage.totalDuration")}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {records.map((record) => {
                    const events = Array.isArray(record.events)
                      ? (record.events as ApiRecord[])
                      : []
                    return (
                      <tr key={String(record.roomId)}>
                        <td>
                          <strong>{roomName(record, t("admin.roomUsage.unnamedRoom"))}</strong>
                          {includeEvents ? (
                            <details className="room-usage__event-details">
                              <summary>
                                {t("admin.roomUsage.viewEvents", {
                                  count: formatNumber(locale, events.length),
                                })}
                              </summary>
                              {events.length ? (
                                <ul>
                                  {events.map((event) => {
                                    const startDate = eventDateTime(event.startsAt)
                                    const endDate = eventDateTime(event.endsAt)
                                    return (
                                      <li key={String(event.occurrenceId || event.id)}>
                                        <strong>
                                          {recordText(event, "title") ||
                                            t("admin.roomUsage.untitledEvent")}
                                        </strong>
                                        <span>
                                          {startDate instanceof Date
                                            ? startDate.toLocaleDateString(locale)
                                            : "—"}
                                          {" · "}
                                          {startDate instanceof Date
                                            ? startDate.toLocaleTimeString(locale, {
                                                hour: "2-digit",
                                                minute: "2-digit",
                                              })
                                            : "—"}
                                          {"–"}
                                          {endDate instanceof Date
                                            ? endDate.toLocaleTimeString(locale, {
                                                hour: "2-digit",
                                                minute: "2-digit",
                                              })
                                            : "—"}
                                        </span>
                                        <span className="room-usage__event-status">
                                          {eventStatus(event, t)}
                                        </span>
                                      </li>
                                    )
                                  })}
                                </ul>
                              ) : (
                                <Text>{t("admin.roomUsage.noEvents")}</Text>
                              )}
                            </details>
                          ) : null}
                        </td>
                        <td>{roomNumber(record) || "—"}</td>
                        {includeLocation ? (
                          <td>{recordText(record, "roomLocation") || "—"}</td>
                        ) : null}
                        {includeEvents ? (
                          <td>{formatNumber(locale, Number(record.eventCount) || 0)}</td>
                        ) : null}
                        {includeDuration ? (
                          <td>{durationLabel(record.durationMinutes, locale, t)}</td>
                        ) : null}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="room-usage__pagination">
              <span>
                {t("admin.roomUsage.page", { current: formatNumber(locale, page), total: formatNumber(locale, pageCount) })}
              </span>
              <div>
                <Button
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  {t("admin.roomUsage.previous")}
                </Button>
                <Button
                  variant="secondary"
                  disabled={page >= pageCount}
                  onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                >
                  {t("admin.roomUsage.next")}
                </Button>
              </div>
            </div>
          </>
        ) : (
          <EmptyState
            title={t("admin.roomUsage.noRooms")}
            description={t("admin.roomUsage.noRoomsHelp")}
          />
        )}
      </Card>
    </div>
  )
}
