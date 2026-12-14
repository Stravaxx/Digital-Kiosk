import { meetingRecurrenceSchema } from "../../../packages/contracts/src/index.js"

type MeetingRecord = {
  id: string
  data: Record<string, unknown>
}

type LocalDateTime = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  millisecond: number
}

interface ZonedCandidate {
  instant: number
  difference: number
}

interface CalendarDate {
  year: number
  month: number
  day: number
}

interface DateRange {
  from: string
  to: string
}

const dayMilliseconds = 86_400_000

function localParts(date: Date, timeZone: string): LocalDateTime {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date)
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  )
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
    millisecond: date.getUTCMilliseconds(),
  }
}

function localEpoch(value: LocalDateTime) {
  return Date.UTC(
    value.year,
    value.month - 1,
    value.day,
    value.hour,
    value.minute,
    value.second,
    value.millisecond,
  )
}

function zonedInstant(value: LocalDateTime, timeZone: string) {
  const targetLocalEpoch = localEpoch(value)
  let guess = targetLocalEpoch
  const candidates: ZonedCandidate[] = []

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const parts = localParts(new Date(guess), timeZone)
    const difference = targetLocalEpoch - localEpoch(parts)
    candidates.push({ instant: guess, difference })
    if (difference === 0) return new Date(guess).toISOString()
    guess += difference
  }

  const afterGap = candidates
    .filter(({ instant, difference }) => {
      const observed = localEpoch(localParts(new Date(instant), timeZone))
      return observed >= targetLocalEpoch && difference !== 0
    })
    .sort(
      (left, right) =>
        localEpoch(localParts(new Date(left.instant), timeZone)) -
        localEpoch(localParts(new Date(right.instant), timeZone)),
    )[0]
  if (afterGap) return new Date(afterGap.instant).toISOString()
  throw new Error("Unable to resolve meeting recurrence time zone")
}

function dateEpoch(year: number, month: number, day: number) {
  return Date.UTC(year, month - 1, day)
}

function weekday(year: number, month: number, day: number) {
  return new Date(dateEpoch(year, month, day)).getUTCDay()
}

function weekdayOffset(day: number) {
  return (day + 6) % 7
}

function mondayOf(value: LocalDateTime) {
  const offset = (weekday(value.year, value.month, value.day) + 6) % 7
  const date = new Date(dateEpoch(value.year, value.month, value.day))
  date.setUTCDate(date.getUTCDate() - offset)
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  }
}

function monthDate(index: number, interval: number, base: LocalDateTime) {
  const monthIndex = base.year * 12 + base.month - 1 + index * interval
  const year = Math.floor(monthIndex / 12)
  const month = (monthIndex % 12) + 1
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return { year, month, day: Math.min(base.day, lastDay) }
}

function candidateAtDate(
  date: CalendarDate,
  base: LocalDateTime,
  timeZone: string,
) {
  return zonedInstant({ ...base, ...date }, timeZone)
}

function recurrenceStartIndex(
  frequency: "daily" | "weekly" | "monthly" | "yearly",
  interval: number,
  base: LocalDateTime,
  earliest: LocalDateTime,
) {
  if (frequency === "daily") {
    const days = Math.floor(
      (dateEpoch(earliest.year, earliest.month, earliest.day) -
        dateEpoch(base.year, base.month, base.day)) /
        dayMilliseconds,
    )
    return Math.max(0, Math.floor(days / interval))
  }
  if (frequency === "weekly") {
    const baseWeek = mondayOf(base)
    const earliestWeek = mondayOf(earliest)
    const weeks = Math.floor(
      (dateEpoch(earliestWeek.year, earliestWeek.month, earliestWeek.day) -
        dateEpoch(baseWeek.year, baseWeek.month, baseWeek.day)) /
        (7 * dayMilliseconds),
    )
    return Math.max(0, Math.floor(weeks / interval))
  }
  if (frequency === "monthly") {
    return Math.max(
      0,
      Math.floor(
        (earliest.year * 12 + earliest.month - (base.year * 12 + base.month)) /
          interval,
      ),
    )
  }
  return Math.max(0, Math.floor((earliest.year - base.year) / interval))
}

function weekOccurrenceOffset(
  weekIndex: number,
  selectedDays: number[],
  base: LocalDateTime,
) {
  if (weekIndex === 0) return 0
  const baseWeek = mondayOf(base)
  const firstWeekCount = selectedDays.filter((day) => {
    const date = new Date(
      dateEpoch(baseWeek.year, baseWeek.month, baseWeek.day),
    )
    date.setUTCDate(date.getUTCDate() + weekdayOffset(day))
    return (
      dateEpoch(
        date.getUTCFullYear(),
        date.getUTCMonth() + 1,
        date.getUTCDate(),
      ) >= dateEpoch(base.year, base.month, base.day)
    )
  }).length
  return firstWeekCount + (weekIndex - 1) * selectedDays.length
}

function weekOccurrenceIndex(
  weekIndex: number,
  selectedDay: number,
  selectedDays: number[],
  base: LocalDateTime,
) {
  const selectedIndex = selectedDays.indexOf(selectedDay)
  if (weekIndex > 0) {
    return weekOccurrenceOffset(weekIndex, selectedDays, base) + selectedIndex
  }
  const baseWeek = mondayOf(base)
  const selectedOffset = weekdayOffset(selectedDay)
  const selectedDate = new Date(
    dateEpoch(baseWeek.year, baseWeek.month, baseWeek.day),
  )
  selectedDate.setUTCDate(selectedDate.getUTCDate() + selectedOffset)
  if (
    dateEpoch(
      selectedDate.getUTCFullYear(),
      selectedDate.getUTCMonth() + 1,
      selectedDate.getUTCDate(),
    ) < dateEpoch(base.year, base.month, base.day)
  ) {
    return -1
  }
  return selectedDays.filter((day) => {
    if (weekdayOffset(day) >= selectedOffset) return false
    const date = new Date(
      dateEpoch(baseWeek.year, baseWeek.month, baseWeek.day),
    )
    date.setUTCDate(date.getUTCDate() + weekdayOffset(day))
    return (
      dateEpoch(
        date.getUTCFullYear(),
        date.getUTCMonth() + 1,
        date.getUTCDate(),
      ) >= dateEpoch(base.year, base.month, base.day)
    )
  }).length
}

function recurrenceCandidates(
  base: LocalDateTime,
  earliest: LocalDateTime,
  latest: LocalDateTime,
  timeZone: string,
  recurrence: ReturnType<typeof meetingRecurrenceSchema.parse>,
) {
  const candidates: string[] = []
  const firstIndex = recurrenceStartIndex(
    recurrence.frequency,
    recurrence.interval,
    base,
    earliest,
  )
  const selectedDays =
    recurrence.frequency === "weekly"
      ? [
          ...(recurrence.weekdays || [
            weekday(base.year, base.month, base.day),
          ]),
        ].sort((left, right) => weekdayOffset(left) - weekdayOffset(right))
      : []
  let index = firstIndex

  while (true) {
    if (recurrence.frequency === "daily") {
      const date = new Date(dateEpoch(base.year, base.month, base.day))
      date.setUTCDate(date.getUTCDate() + index * recurrence.interval)
      const localDate = {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth() + 1,
        day: date.getUTCDate(),
      }
      if (
        recurrence.until &&
        dateEpoch(localDate.year, localDate.month, localDate.day) >
          Date.parse(`${recurrence.until}T00:00:00.000Z`)
      ) {
        break
      }
      if (
        dateEpoch(localDate.year, localDate.month, localDate.day) >
        dateEpoch(latest.year, latest.month, latest.day)
      ) {
        break
      }
      if (recurrence.count !== undefined && index >= recurrence.count) break
      const instant = candidateAtDate(localDate, base, timeZone)
      candidates.push(instant)
      index += 1
      continue
    }

    if (recurrence.frequency === "weekly") {
      const weekIndex = index
      const weekStart = mondayOf(base)
      const weekDate = new Date(
        dateEpoch(weekStart.year, weekStart.month, weekStart.day),
      )
      weekDate.setUTCDate(
        weekDate.getUTCDate() + weekIndex * recurrence.interval * 7,
      )
      const weekStartEpoch = dateEpoch(
        weekDate.getUTCFullYear(),
        weekDate.getUTCMonth() + 1,
        weekDate.getUTCDate(),
      )
      if (
        weekStartEpoch >
        dateEpoch(latest.year, latest.month, latest.day) + 7 * dayMilliseconds
      ) {
        break
      }
      for (const selectedDay of selectedDays) {
        const date = new Date(weekStartEpoch)
        date.setUTCDate(date.getUTCDate() + weekdayOffset(selectedDay))
        const localDate = {
          year: date.getUTCFullYear(),
          month: date.getUTCMonth() + 1,
          day: date.getUTCDate(),
        }
        if (
          dateEpoch(localDate.year, localDate.month, localDate.day) <
          dateEpoch(base.year, base.month, base.day)
        ) {
          continue
        }
        if (
          dateEpoch(localDate.year, localDate.month, localDate.day) >
          dateEpoch(latest.year, latest.month, latest.day)
        ) {
          continue
        }
        if (
          recurrence.until &&
          dateEpoch(localDate.year, localDate.month, localDate.day) >
            Date.parse(`${recurrence.until}T00:00:00.000Z`)
        ) {
          continue
        }
        const occurrenceIndex = weekOccurrenceIndex(
          weekIndex,
          selectedDay,
          selectedDays,
          base,
        )
        if (
          recurrence.count !== undefined &&
          occurrenceIndex >= recurrence.count
        ) {
          continue
        }
        const instant = candidateAtDate(localDate, base, timeZone)
        candidates.push(instant)
      }
      const finalWeekOccurrenceIndex =
        weekIndex === 0
          ? selectedDays.filter(
              (day) => weekOccurrenceIndex(0, day, selectedDays, base) >= 0,
            ).length
          : weekOccurrenceOffset(weekIndex + 1, selectedDays, base)
      if (
        recurrence.count !== undefined &&
        finalWeekOccurrenceIndex >= recurrence.count
      ) {
        break
      }
      index += 1
      continue
    }

    const date =
      recurrence.frequency === "monthly"
        ? monthDate(index, recurrence.interval, base)
        : {
            year: base.year + index * recurrence.interval,
            month: base.month,
            day: Math.min(
              base.day,
              new Date(
                Date.UTC(
                  base.year + index * recurrence.interval,
                  base.month,
                  0,
                ),
              ).getUTCDate(),
            ),
          }
    const dateValue = dateEpoch(date.year, date.month, date.day)
    if (dateValue > dateEpoch(latest.year, latest.month, latest.day)) break
    if (
      recurrence.until &&
      dateValue > Date.parse(`${recurrence.until}T00:00:00.000Z`)
    ) {
      break
    }
    if (recurrence.count !== undefined && index >= recurrence.count) break
    const instant = candidateAtDate(date, base, timeZone)
    candidates.push(instant)
    index += 1
  }
  return candidates
}

export function expandMeetingOccurrences<T extends MeetingRecord>(
  record: T,
  range: DateRange,
): Array<T & { occurrenceId?: string }> {
  const startsAt = Date.parse(String(record.data.startsAt || ""))
  const endsAt = Date.parse(String(record.data.endsAt || ""))
  const from = Date.parse(range.from)
  const to = Date.parse(range.to)
  if (
    !Number.isFinite(startsAt) ||
    !Number.isFinite(endsAt) ||
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    startsAt >= endsAt ||
    from >= to
  ) {
    return []
  }

  const rawRecurrence = record.data.recurrence
  if (rawRecurrence === undefined) {
    return startsAt < to && endsAt > from ? [{ ...record }] : []
  }
  const parsed = meetingRecurrenceSchema.safeParse(rawRecurrence)
  if (!parsed.success) {
    throw new Error(`Invalid recurrence data for meeting ${record.id}`)
  }

  const timeZone = String(record.data.timeZone || "UTC")
  const base = localParts(new Date(startsAt), timeZone)
  const duration = endsAt - startsAt
  const earliest = localParts(new Date(from - duration), timeZone)
  const latest = localParts(new Date(to), timeZone)
  const candidates = recurrenceCandidates(
    base,
    earliest,
    latest,
    timeZone,
    parsed.data,
  )
  const occurrenceOverrides = Array.isArray(record.data.occurrenceOverrides)
    ? record.data.occurrenceOverrides
    : []
  for (const override of occurrenceOverrides) {
    if (
      typeof override !== "object" ||
      override === null ||
      !("occurrenceStartsAt" in override) ||
      typeof override.occurrenceStartsAt !== "string"
    ) {
      continue
    }
    const originalStart = Date.parse(override.occurrenceStartsAt)
    const movedStart =
      "startsAt" in override && typeof override.startsAt === "string"
        ? Date.parse(override.startsAt)
        : originalStart
    const movedEnd =
      "endsAt" in override && typeof override.endsAt === "string"
        ? Date.parse(override.endsAt)
        : movedStart + duration
    if (
      Number.isFinite(originalStart) &&
      movedStart < to &&
      movedEnd > from &&
      !candidates.includes(new Date(originalStart).toISOString())
    ) {
      candidates.push(new Date(originalStart).toISOString())
    }
  }

  return candidates
    .sort((left, right) => Date.parse(left) - Date.parse(right))
    .flatMap((occurrenceStart) => {
      const occurrenceOverride = occurrenceOverrides.find(
        (override) =>
          typeof override === "object" &&
          override !== null &&
          "occurrenceStartsAt" in override &&
          override.occurrenceStartsAt === occurrenceStart,
      )
      const overriddenStart =
        typeof occurrenceOverride === "object" &&
        occurrenceOverride !== null &&
        "startsAt" in occurrenceOverride &&
        typeof occurrenceOverride.startsAt === "string"
          ? occurrenceOverride.startsAt
          : occurrenceStart
      const overriddenEnd =
        typeof occurrenceOverride === "object" &&
        occurrenceOverride !== null &&
        "endsAt" in occurrenceOverride &&
        typeof occurrenceOverride.endsAt === "string"
          ? occurrenceOverride.endsAt
          : new Date(Date.parse(overriddenStart) + duration).toISOString()
      if (
        Date.parse(overriddenStart) >= to ||
        Date.parse(overriddenEnd) <= from
      ) {
        return []
      }
      const occurrenceOverrideFields =
        typeof occurrenceOverride === "object" &&
        occurrenceOverride !== null
          ? Object.fromEntries(
              Object.entries(occurrenceOverride).filter(
                ([key]) =>
                  key !== "occurrenceStartsAt" &&
                  key !== "startsAt" &&
                  key !== "endsAt",
              ),
            )
          : {}
      return [
        {
          ...record,
          occurrenceId: `${record.id}@${occurrenceStart}`,
          data: {
            ...record.data,
            ...occurrenceOverrideFields,
            ...(record.data.status === "cancelled"
              ? { status: "cancelled" }
              : {}),
            seriesStartsAt: record.data.seriesStartsAt || record.data.startsAt,
            seriesEndsAt: record.data.seriesEndsAt || record.data.endsAt,
            seriesStatus: record.data.status,
            seriesOrganizerNoShow: false,
            organizerNoShow:
              typeof occurrenceOverride === "object" &&
              occurrenceOverride !== null
                ? occurrenceOverride.organizerNoShow === true
                : false,
            startsAt: overriddenStart,
            endsAt: overriddenEnd,
          },
        },
      ]
    })
}
