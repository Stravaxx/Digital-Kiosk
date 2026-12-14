import { describe, expect, it } from "vitest"
import {
  calendarNotificationSnapshot,
  changedCalendarEvents,
  upcomingCalendarReminders,
} from "../../src/calendar-notifications"

describe("calendar notification scheduling", () => {
  it("notifies only when a loaded event is changed or cancelled", () => {
    const previous = calendarNotificationSnapshot([
      {
        id: "series",
        occurrenceId: "series@2026-12-15T10:00:00.000Z",
        data: {
          title: "Point d’équipe",
          startsAt: "2026-12-15T10:00:00.000Z",
          endsAt: "2026-12-15T11:00:00.000Z",
          status: "scheduled",
        },
      },
    ])
    const current = calendarNotificationSnapshot([
      {
        id: "series",
        occurrenceId: "series@2026-12-15T10:00:00.000Z",
        data: {
          title: "Point d’équipe",
          startsAt: "2026-12-15T10:00:00.000Z",
          endsAt: "2026-12-15T11:00:00.000Z",
          status: "cancelled",
        },
      },
    ])

    expect(changedCalendarEvents(previous, current)).toEqual([
      { event: current.get("series@2026-12-15T10:00:00.000Z"), kind: "cancelled" },
    ])
  })

  it("sends a reminder once inside the selected lead-time window", () => {
    const events = calendarNotificationSnapshot([
      {
        id: "event",
        data: {
          title: "Conseil",
          startsAt: "2026-12-15T10:10:00.000Z",
          endsAt: "2026-12-15T11:00:00.000Z",
          status: "scheduled",
        },
      },
      {
        id: "cancelled",
        data: {
          title: "Annulé",
          startsAt: "2026-12-15T10:05:00.000Z",
          status: "cancelled",
        },
      },
    ])

    const reminders = upcomingCalendarReminders(
      events.values(),
      new Date("2026-12-15T10:00:00.000Z"),
      15,
      new Set(),
    )
    expect(reminders.map(({ id }) => id)).toEqual(["event"])
    expect(
      upcomingCalendarReminders(
        events.values(),
        new Date("2026-12-15T10:00:00.000Z"),
        15,
        new Set(["event:2026-12-15T10:10:00.000Z"]),
      ),
    ).toEqual([])
  })
})
