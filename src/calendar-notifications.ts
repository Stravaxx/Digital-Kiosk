export type CalendarNotificationEvent = {
  id: string
  title: string
  startsAt: string
  endsAt: string
  status: string
}

function dataFor(record: Record<string, unknown>) {
  return typeof record.data === "object" && record.data !== null
    ? (record.data as Record<string, unknown>)
    : record
}

export function calendarNotificationSnapshot(
  records: Array<Record<string, unknown>>,
) {
  return new Map<string, CalendarNotificationEvent>(
    records.flatMap((record) => {
      const data = dataFor(record)
      const id = String(record.occurrenceId || record.id || "")
      const startsAt = String(data.startsAt || "")
      const endsAt = String(data.endsAt || "")
      if (!id || !Number.isFinite(Date.parse(startsAt))) return []
      return [
        [
          id,
          {
            id,
            title: String(data.title || record.name || "Événement"),
            startsAt,
            endsAt,
            status: String(data.status || "scheduled"),
          },
        ],
      ]
    }),
  )
}

export function changedCalendarEvents(
  previous: Map<string, CalendarNotificationEvent>,
  current: Map<string, CalendarNotificationEvent>,
) {
  const changed: Array<{
    event: CalendarNotificationEvent
    kind: "cancelled" | "updated"
  }> = []
  for (const [id, event] of current) {
    const old = previous.get(id)
    if (!old) continue
    if (old.status !== "cancelled" && event.status === "cancelled") {
      changed.push({ event, kind: "cancelled" })
    } else if (
      old.title !== event.title ||
      old.startsAt !== event.startsAt ||
      old.endsAt !== event.endsAt
    ) {
      changed.push({ event, kind: "updated" })
    }
  }
  return changed
}

export function upcomingCalendarReminders(
  events: Iterable<CalendarNotificationEvent>,
  now: Date,
  leadMinutes: number,
  notified: Set<string>,
) {
  const limit = now.getTime() + leadMinutes * 60_000
  return [...events].filter((event) => {
    const startsAt = Date.parse(event.startsAt)
    const key = `${event.id}:${event.startsAt}`
    return (
      event.status !== "cancelled" &&
      Number.isFinite(startsAt) &&
      startsAt >= now.getTime() &&
      startsAt <= limit &&
      !notified.has(key)
    )
  })
}
