import { dateTimeInputToIso } from "./calendar-timezone"

const weekdayByCode: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
}

type ICalendarEvent = {
  uid: string
  title: string
  startsAt: string
  endsAt: string
  timeZone: string
  status: "scheduled" | "cancelled"
  recurrence?: {
    frequency: "daily" | "weekly" | "monthly" | "yearly"
    interval: number
    weekdays?: number[]
    count?: number
    until?: string
  }
  occurrenceOverrides?: Array<{
    occurrenceStartsAt: string
    status: "cancelled"
  }>
}

function unfoldLines(content: string) {
  const lines: string[] = []
  for (const line of content.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && lines.length) {
      lines[lines.length - 1] += line.slice(1)
    } else {
      lines.push(line)
    }
  }
  return lines
}

function unescapeIcs(value: string) {
  return value.replace(/\\[nN,;\\]/g, (match) => {
    if (match === "\\n" || match === "\\N") return "\n"
    return match.slice(1)
  })
}

function escapeIcs(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;")
}

function foldLine(line: string) {
  const chunks: string[] = []
  let chunk = ""
  let bytes = 0
  for (const character of Array.from(line)) {
    const characterBytes = new TextEncoder().encode(character).length
    if (bytes + characterBytes > 75) {
      chunks.push(chunk)
      chunk = " "
      bytes = 1
    }
    chunk += character
    bytes += characterBytes
  }
  chunks.push(chunk)
  return chunks.join("\r\n")
}

function utcValue(value: string) {
  return new Date(value)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z")
}

function parseDateTime(
  value: string,
  parameters: Record<string, string>,
  defaultTimeZone: string,
) {
  if (/^\d{8}$/.test(value)) {
    const date = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`
    return {
      dateOnly: true,
      timeZone: parameters.TZID || defaultTimeZone,
      value: date,
    }
  }
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(
    value,
  )
  if (!match) throw new Error(`Date iCalendar invalide : ${value}`)
  const [, year, month, day, hour, minute, seconds = "00", utc] = match
  if (utc) {
    return {
      dateOnly: false,
      timeZone: "UTC",
      value: new Date(
        `${year}-${month}-${day}T${hour}:${minute}:${seconds}.000Z`,
      ).toISOString(),
    }
  }
  return {
    dateOnly: false,
    timeZone: parameters.TZID || defaultTimeZone,
    value: `${year}-${month}-${day}T${hour}:${minute}`,
  }
}

function resolveDateTime(
  value: string,
  parameters: Record<string, string>,
  defaultTimeZone: string,
) {
  const parsed = parseDateTime(value, parameters, defaultTimeZone)
  return parsed.dateOnly
    ? dateTimeInputToIso(`${parsed.value}T00:00`, parsed.timeZone)
    : parsed.timeZone === "UTC" &&
        parsed.value.endsWith("Z")
      ? parsed.value
      : dateTimeInputToIso(parsed.value, parsed.timeZone)
}

function parseUntil(value: string) {
  if (/^\d{8}/.test(value)) {
    return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`
  }
  const parsed = new Date(value)
  if (!Number.isFinite(parsed.getTime()))
    throw new Error(`Fin de récurrence iCalendar invalide : ${value}`)
  return parsed.toISOString().slice(0, 10)
}

function parseRule(value: string) {
  const parts = Object.fromEntries(
    value.split(";").map((part) => {
      const separator = part.indexOf("=")
      if (separator <= 0) throw new Error("Règle de récurrence iCalendar invalide.")
      return [part.slice(0, separator).toUpperCase(), part.slice(separator + 1)]
    }),
  )
  const frequencyByCode = {
    DAILY: "daily",
    WEEKLY: "weekly",
    MONTHLY: "monthly",
    YEARLY: "yearly",
  } as const
  const frequency =
    frequencyByCode[parts.FREQ as keyof typeof frequencyByCode]
  if (!frequency)
    throw new Error(`Fréquence iCalendar non prise en charge : ${parts.FREQ}`)
  const supportedKeys = new Set([
    "FREQ",
    "INTERVAL",
    "COUNT",
    "UNTIL",
    ...(frequency === "weekly" ? ["BYDAY", "WKST"] : []),
  ])
  const unsupported = Object.keys(parts).find((key) => !supportedKeys.has(key))
  if (unsupported)
    throw new Error(`Règle iCalendar non prise en charge : ${unsupported}`)
  if (parts.WKST && parts.WKST !== "MO")
    throw new Error("Seules les semaines commençant le lundi sont prises en charge.")
  const interval = parts.INTERVAL ? Number(parts.INTERVAL) : 1
  if (!Number.isSafeInteger(interval) || interval < 1 || interval > 999)
    throw new Error("Intervalle de récurrence iCalendar invalide.")
  const recurrence: NonNullable<ICalendarEvent["recurrence"]> = {
    frequency,
    interval,
    ...(parts.COUNT ? { count: Number(parts.COUNT) } : {}),
    ...(parts.UNTIL ? { until: parseUntil(parts.UNTIL) } : {}),
  }
  if (parts.COUNT && (!Number.isSafeInteger(recurrence.count) || recurrence.count! < 1))
    throw new Error("Nombre d’occurrences iCalendar invalide.")
  if (parts.COUNT && parts.UNTIL)
    throw new Error("La récurrence iCalendar ne peut combiner COUNT et UNTIL.")
  if (parts.BYDAY) {
    const days = parts.BYDAY.split(",").map((day) => {
      const weekday = weekdayByCode[day]
      if (weekday === undefined)
        throw new Error(`Jour de récurrence iCalendar non pris en charge : ${day}`)
      return weekday
    })
    if (new Set(days).size !== days.length)
      throw new Error("Jour de récurrence iCalendar dupliqué.")
    recurrence.weekdays = days
  }
  return recurrence
}

function eventProperties(lines: string[]) {
  const properties = new Map<
    string,
    Array<{ value: string; parameters: Record<string, string> }>
  >()
  for (const line of lines) {
    const separator = line.indexOf(":")
    if (separator <= 0) continue
    const [rawName, ...rawParameters] = line.slice(0, separator).split(";")
    const name = rawName.toUpperCase()
    const parameters = Object.fromEntries(
      rawParameters.map((parameter) => {
        const index = parameter.indexOf("=")
        return index > 0
          ? [
              parameter.slice(0, index).toUpperCase(),
              parameter.slice(index + 1).replace(/^"|"$/g, ""),
            ]
          : [parameter.toUpperCase(), ""]
      }),
    )
    const entries = properties.get(name) || []
    entries.push({ value: line.slice(separator + 1), parameters })
    properties.set(name, entries)
  }
  return properties
}

export function parseCalendarIcs(content: string, defaultTimeZone: string) {
  if (!content.includes("BEGIN:VCALENDAR") || !content.includes("END:VCALENDAR"))
    throw new Error("Le fichier ne contient pas un calendrier iCalendar complet.")
  const events: ICalendarEvent[] = []
  let current: string[] | null = null
  for (const line of unfoldLines(content)) {
    if (line.toUpperCase() === "BEGIN:VEVENT") {
      if (current) throw new Error("Événement iCalendar imbriqué invalide.")
      current = []
    } else if (line.toUpperCase() === "END:VEVENT") {
      if (!current) throw new Error("Événement iCalendar inattendu.")
      const properties = eventProperties(current)
      const first = (name: string) => properties.get(name)?.[0]
      const uid = first("UID")?.value.trim()
      const title = first("SUMMARY")?.value
      const start = first("DTSTART")
      const end = first("DTEND")
      if (!uid || !start || !end || title === undefined)
        throw new Error("Un événement iCalendar doit avoir UID, SUMMARY, DTSTART et DTEND.")
      const startDate = parseDateTime(start.value, start.parameters, defaultTimeZone)
      const endDate = parseDateTime(end.value, end.parameters, defaultTimeZone)
      const startsAt = resolveDateTime(start.value, start.parameters, defaultTimeZone)
      let endsAt = resolveDateTime(end.value, end.parameters, defaultTimeZone)
      if (startDate.dateOnly && endDate.dateOnly) {
        const nextDay = new Date(`${endDate.value}T00:00:00.000Z`)
        nextDay.setUTCDate(nextDay.getUTCDate() + 1)
        endsAt = dateTimeInputToIso(
          `${nextDay.toISOString().slice(0, 10)}T00:00`,
          endDate.timeZone,
        )
      }
      if (Date.parse(endsAt) <= Date.parse(startsAt))
        throw new Error(`L’événement « ${unescapeIcs(title)} » a une fin invalide.`)
      const rule = first("RRULE")?.value
      const status = first("STATUS")?.value.toUpperCase() === "CANCELLED"
        ? "cancelled"
        : "scheduled"
      const event: ICalendarEvent = {
        uid,
        title: unescapeIcs(title).trim(),
        startsAt,
        endsAt,
        timeZone: startDate.timeZone,
        status,
        ...(rule ? { recurrence: parseRule(rule) } : {}),
      }
      if (!event.title) throw new Error("Un événement iCalendar doit avoir un titre.")
      const overrides: ICalendarEvent["occurrenceOverrides"] = []
      for (const exclusion of properties.get("EXDATE") || []) {
        for (const excludedDate of exclusion.value.split(",")) {
          overrides.push({
            occurrenceStartsAt: resolveDateTime(
              excludedDate,
              exclusion.parameters,
              defaultTimeZone,
            ),
            status: "cancelled",
          })
        }
      }
      if (overrides.length) event.occurrenceOverrides = overrides
      events.push(event)
      current = null
    } else if (current) {
      current.push(line)
    }
  }
  if (current) throw new Error("Un événement iCalendar n’est pas terminé.")
  if (events.length === 0) throw new Error("Le calendrier ne contient aucun événement.")
  if (events.length > 250)
    throw new Error("Import limité à 250 événements par fichier.")
  return events
}

export function exportCalendarIcs(
  records: Array<Record<string, unknown>>,
  rooms: Array<Record<string, unknown>>,
  now = new Date(),
) {
  const roomNames = new Map(rooms.map((room) => [String(room.id), String(room.name)]))
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Digital Kiosk//Calendar//FR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ]
  for (const record of records) {
    const data =
      typeof record.data === "object" && record.data !== null
        ? (record.data as Record<string, unknown>)
        : record
    const startsAt = String(data.startsAt || "")
    const endsAt = String(data.endsAt || "")
    if (
      !Number.isFinite(Date.parse(startsAt)) ||
      !Number.isFinite(Date.parse(endsAt)) ||
      Date.parse(endsAt) <= Date.parse(startsAt)
    ) {
      continue
    }
    const eventId = String(record.occurrenceId || record.id || startsAt)
    const externalUid =
      typeof data.externalUid === "string" ? `${data.externalUid}-${utcValue(startsAt)}` : eventId
    const uid = `${externalUid}@digital-kiosk`
    const title = String(data.title || record.name || "Événement")
    const room = roomNames.get(String(data.roomId || ""))
    const recurrence =
      typeof data.recurrence === "object" &&
      data.recurrence !== null
        ? (data.recurrence as Record<string, unknown>)
        : null
    const recurrenceRule =
      recurrence &&
      typeof recurrence.frequency === "string" &&
      typeof recurrence.interval === "number"
        ? (() => {
            const frequency =
              ({
                daily: "DAILY",
                weekly: "WEEKLY",
                monthly: "MONTHLY",
                yearly: "YEARLY",
              } as Record<string, string>)[recurrence.frequency]
            if (!frequency) return null
            const parts = [`FREQ=${frequency}`, `INTERVAL=${recurrence.interval}`]
            if (Array.isArray(recurrence.weekdays)) {
              const codes = recurrence.weekdays
                .map((day) =>
                  typeof day === "number"
                    ? ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][day]
                    : undefined,
                )
                .filter((day): day is string => Boolean(day))
              if (codes.length) parts.push(`BYDAY=${codes.join(",")}`)
            }
            if (typeof recurrence.count === "number") {
              parts.push(`COUNT=${recurrence.count}`)
            } else if (typeof recurrence.until === "string") {
              parts.push(
                `UNTIL=${recurrence.until.replace(/-/g, "")}T235959Z`,
              )
            }
            return parts.join(";")
          })()
        : null
    const exclusions =
      Array.isArray(data.occurrenceOverrides)
        ? data.occurrenceOverrides
            .filter(
              (override) =>
                typeof override === "object" &&
                override !== null &&
                (override as Record<string, unknown>).status === "cancelled" &&
                typeof (override as Record<string, unknown>)
                  .occurrenceStartsAt === "string",
            )
            .map((override) =>
              `EXDATE:${utcValue(
                String(
                  (override as Record<string, unknown>).occurrenceStartsAt,
                ),
              )}`,
            )
        : []
    lines.push(
      "BEGIN:VEVENT",
      `UID:${escapeIcs(uid)}`,
      `DTSTAMP:${utcValue(now.toISOString())}`,
      `DTSTART:${utcValue(startsAt)}`,
      `DTEND:${utcValue(endsAt)}`,
      `SUMMARY:${escapeIcs(title)}`,
      ...(room ? [`LOCATION:${escapeIcs(room)}`] : []),
      ...(data.status === "cancelled" ? ["STATUS:CANCELLED"] : []),
      ...(recurrenceRule ? [`RRULE:${recurrenceRule}`] : []),
      ...exclusions,
      "END:VEVENT",
    )
  }
  lines.push("END:VCALENDAR")
  return `${lines.map(foldLine).join("\r\n")}\r\n`
}

export type { ICalendarEvent }
