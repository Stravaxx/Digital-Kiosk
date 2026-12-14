type LocalDateTime = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

function parseLocalDateTime(value: string): LocalDateTime {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (!match) throw new Error("Invalid local date and time.")
  const [, yearText, monthText, dayText, hourText, minuteText] = match
  const parts = {
    year: Number(yearText),
    month: Number(monthText),
    day: Number(dayText),
    hour: Number(hourText),
    minute: Number(minuteText),
  }
  const date = new Date(
    Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
    ),
  )
  if (
    date.getUTCFullYear() !== parts.year ||
    date.getUTCMonth() + 1 !== parts.month ||
    date.getUTCDate() !== parts.day ||
    date.getUTCHours() !== parts.hour ||
    date.getUTCMinutes() !== parts.minute
  ) {
    throw new Error("Invalid local date and time.")
  }
  return parts
}

function localEpoch(parts: LocalDateTime) {
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
  )
}

function partsInTimeZone(value: Date, timeZone: string): LocalDateTime {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value)
  const values = Object.fromEntries(
    parts.map((part) => [part.type, Number(part.value)]),
  )
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
  }
}

export function dateTimeInputToIso(value: string, timeZone: string) {
  const target = parseLocalDateTime(value)
  let guess = localEpoch(target)

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const observed = partsInTimeZone(new Date(guess), timeZone)
    const difference = localEpoch(target) - localEpoch(observed)
    if (difference === 0) return new Date(guess).toISOString()
    guess += difference
  }

  throw new Error("This local date and time does not exist in this time zone.")
}

export function dateTimeInputInTimeZone(value: unknown, timeZone: string) {
  const instant = new Date(String(value || ""))
  if (Number.isNaN(instant.getTime())) return ""
  const { year, month, day, hour, minute } = partsInTimeZone(instant, timeZone)
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`
}

export function addHoursToDateTimeInput(
  value: string,
  timeZone: string,
  hours: number,
) {
  const instant = new Date(dateTimeInputToIso(value, timeZone))
  instant.setTime(instant.getTime() + hours * 60 * 60_000)
  return dateTimeInputInTimeZone(instant, timeZone)
}

export function addDaysToDateTimeInput(
  value: string,
  days: number,
) {
  const parts = parseLocalDateTime(value)
  const date = new Date(localEpoch(parts))
  date.setUTCDate(date.getUTCDate() + days)
  return `${String(date.getUTCFullYear()).padStart(4, "0")}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}T${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`
}

export function calendarEventStartDate(
  view: string,
  selectedDate: string,
  now: Date,
  timeZone: string,
) {
  const today = dateTimeInputInTimeZone(now.toISOString(), timeZone).slice(0, 10)
  if (view === "day") return selectedDate
  if (view === "week") {
    const selectedWeekStart = startOfCalendarWeek(selectedDate)
    return selectedWeekStart === startOfCalendarWeek(today)
      ? today
      : selectedWeekStart
  }
  if (view === "month") {
    return selectedDate.slice(0, 7) === today.slice(0, 7)
      ? today
      : `${selectedDate.slice(0, 7)}-01`
  }
  return today
}

function startOfCalendarWeek(date: string) {
  const value = new Date(`${date}T12:00:00.000Z`)
  value.setUTCDate(value.getUTCDate() - ((value.getUTCDay() + 6) % 7))
  return value.toISOString().slice(0, 10)
}

export function ensureEndAfterStartInput(
  start: string,
  end: string,
  timeZone: string,
) {
  if (!start || !end) return end
  try {
    const startInstant = Date.parse(dateTimeInputToIso(start, timeZone))
    const endInstant = Date.parse(dateTimeInputToIso(end, timeZone))
    return endInstant > startInstant
      ? end
      : addHoursToDateTimeInput(start, timeZone, 1)
  } catch {
    return end
  }
}

export function startOfDateInTimeZone(date: string, timeZone: string) {
  const parts = parseLocalDateTime(`${date}T00:00`)
  const dayStart = localEpoch(parts)
  for (let minute = 0; minute < 24 * 60; minute += 1) {
    const candidate = new Date(dayStart + minute * 60_000)
    const localDateTime = `${String(candidate.getUTCFullYear()).padStart(4, "0")}-${String(candidate.getUTCMonth() + 1).padStart(2, "0")}-${String(candidate.getUTCDate()).padStart(2, "0")}T${String(candidate.getUTCHours()).padStart(2, "0")}:${String(candidate.getUTCMinutes()).padStart(2, "0")}`
    try {
      return dateTimeInputToIso(localDateTime, timeZone)
    } catch {
      continue
    }
  }
  throw new Error("This date does not exist in this time zone.")
}

export function dateRangeInTimeZone(
  from: string,
  through: string,
  timeZone: string,
) {
  const nextDate = addDaysToDateTimeInput(`${through}T00:00`, 1).slice(0, 10)
  return {
    from: startOfDateInTimeZone(from, timeZone),
    to: startOfDateInTimeZone(nextDate, timeZone),
  }
}

export function nextWholeHourInput(now: Date, timeZone: string) {
  const nextHour = new Date(now)
  nextHour.setUTCMinutes(0, 0, 0)
  nextHour.setUTCHours(nextHour.getUTCHours() + 1)
  return dateTimeInputInTimeZone(nextHour, timeZone)
}

export function formatDateTimeInput(
  value: string,
  locale: string,
  timeZone: string,
) {
  return new Date(dateTimeInputToIso(value, timeZone)).toLocaleString(locale, {
    timeZone,
  })
}
