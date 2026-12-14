import { describe, expect, it } from "vitest"
import { exportCalendarIcs, parseCalendarIcs } from "../../src/calendar-ical"

describe("iCalendar exchange", () => {
  it("exports escaped event data and imports the event as a valid calendar entry", () => {
    const exported = exportCalendarIcs(
      [
        {
          id: "event-1",
          name: "Réunion",
          data: {
            title: "Salle A, revue; équipe",
            roomId: "room-1",
            startsAt: "2026-12-14T09:00:00.000Z",
            endsAt: "2026-12-14T10:00:00.000Z",
            status: "scheduled",
            recurrence: {
              frequency: "weekly",
              interval: 1,
              weekdays: [1, 3],
              count: 4,
            },
            occurrenceOverrides: [
              {
                occurrenceStartsAt: "2026-12-16T09:00:00.000Z",
                status: "cancelled",
              },
            ],
          },
        },
      ],
      [{ id: "room-1", name: "Salle A" }],
      new Date("2026-12-14T08:00:00.000Z"),
    )

    expect(exported).toContain("SUMMARY:Salle A\\, revue\\; équipe")
    expect(exported).toContain("LOCATION:Salle A")
    expect(exported).toContain("RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE;COUNT=4")
    expect(exported).toContain("EXDATE:20261216T090000Z")
    expect(parseCalendarIcs(exported, "Europe/Paris")).toMatchObject([
      {
        uid: expect.stringContaining("event-1"),
        title: "Salle A, revue; équipe",
        startsAt: "2026-12-14T09:00:00.000Z",
        endsAt: "2026-12-14T10:00:00.000Z",
        timeZone: "UTC",
        status: "scheduled",
        recurrence: {
          frequency: "weekly",
          interval: 1,
          weekdays: [1, 3],
          count: 4,
        },
        occurrenceOverrides: [
          {
            occurrenceStartsAt: "2026-12-16T09:00:00.000Z",
            status: "cancelled",
          },
        ],
      },
    ])
  })

  it("imports weekly recurrences, excluded instances and folded properties", () => {
    const events = parseCalendarIcs(
      [
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        "UID:series-42",
        "SUMMARY:Réunion de planification qui est suffisamment longue pour être pliée en plusieurs lignes par iCalendar",
        "DTSTART;TZID=Europe/Paris:20261214T100000",
        "DTEND;TZID=Europe/Paris:20261214T110000",
        "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4",
        "EXDATE;TZID=Europe/Paris:20261228T100000",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n"),
      "UTC",
    )

    expect(events[0]).toMatchObject({
      uid: "series-42",
      timeZone: "Europe/Paris",
      recurrence: {
        frequency: "weekly",
        interval: 2,
        weekdays: [1, 3],
        count: 4,
      },
      occurrenceOverrides: [
        {
          occurrenceStartsAt: "2026-12-28T09:00:00.000Z",
          status: "cancelled",
        },
      ],
    })
    expect(events[0].title).toContain("iCalendar")
  })

  it("rejects unsupported recurrence rules instead of silently losing them", () => {
    expect(() =>
      parseCalendarIcs(
        [
          "BEGIN:VCALENDAR",
          "BEGIN:VEVENT",
          "UID:unsupported",
          "SUMMARY:Invalid",
          "DTSTART:20261214T090000Z",
          "DTEND:20261214T100000Z",
          "RRULE:FREQ=MONTHLY;BYMONTHDAY=15",
          "END:VEVENT",
          "END:VCALENDAR",
        ].join("\r\n"),
        "UTC",
      ),
    ).toThrow("BYMONTHDAY")
  })
})
