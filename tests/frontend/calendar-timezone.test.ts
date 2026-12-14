import { describe, expect, it } from "vitest"
import {
  addDaysToDateTimeInput,
  addHoursToDateTimeInput,
  calendarEventStartDate,
  dateRangeInTimeZone,
  dateTimeInputInTimeZone,
  dateTimeInputToIso,
  ensureEndAfterStartInput,
  formatDateTimeInput,
  nextWholeHourInput,
  startOfDateInTimeZone,
} from "../../src/calendar-timezone"

describe("calendar time zones", () => {
  it("converts local event input using the configured time zone", () => {
    expect(dateTimeInputToIso("2026-01-15T09:30", "Europe/Paris")).toBe(
      "2026-01-15T08:30:00.000Z",
    )
    expect(dateTimeInputInTimeZone("2026-01-15T08:30:00.000Z", "Europe/Paris"))
      .toBe("2026-01-15T09:30")
  })

  it("keeps duration correct across a daylight-saving transition", () => {
    const start = "2026-03-08T01:30"
    const end = addHoursToDateTimeInput(start, "America/New_York", 1)
    expect(end).toBe("2026-03-08T03:30")
    expect(
      Date.parse(dateTimeInputToIso(end, "America/New_York")) -
        Date.parse(dateTimeInputToIso(start, "America/New_York")),
    ).toBe(60 * 60 * 1000)
  })

  it("rejects local times that are skipped by daylight-saving changes", () => {
    expect(() =>
      dateTimeInputToIso("2026-03-08T02:30", "America/New_York"),
    ).toThrow()
  })

  it("calculates calendar-day boundaries in the configured time zone", () => {
    expect(startOfDateInTimeZone("2026-03-29", "Europe/Paris")).toBe(
      "2026-03-28T23:00:00.000Z",
    )
    expect(startOfDateInTimeZone("2018-11-04", "America/Sao_Paulo")).toBe(
      "2018-11-04T03:00:00.000Z",
    )
  })

  it("builds an inclusive date range with an exclusive end across DST", () => {
    expect(
      dateRangeInTimeZone("2026-03-28", "2026-03-29", "Europe/Paris"),
    ).toEqual({
      from: "2026-03-27T23:00:00.000Z",
      to: "2026-03-29T22:00:00.000Z",
    })
  })

  it("duplicates an event on the next local calendar day", () => {
    expect(addDaysToDateTimeInput("2026-03-28T09:30", 1)).toBe(
      "2026-03-29T09:30",
    )
  })

  it("chooses the default event date from the active calendar view", () => {
    const now = new Date("2026-06-17T09:10:00.000Z")
    expect(calendarEventStartDate("list", "2026-05-04", now, "UTC")).toBe(
      "2026-06-17",
    )
    expect(calendarEventStartDate("day", "2026-06-22", now, "UTC")).toBe(
      "2026-06-22",
    )
    expect(calendarEventStartDate("week", "2026-06-16", now, "UTC")).toBe(
      "2026-06-17",
    )
    expect(calendarEventStartDate("week", "2026-06-03", now, "UTC")).toBe(
      "2026-06-01",
    )
    expect(calendarEventStartDate("week", "2026-06-22", now, "UTC")).toBe(
      "2026-06-22",
    )
    expect(calendarEventStartDate("month", "2026-06-03", now, "UTC")).toBe(
      "2026-06-17",
    )
    expect(calendarEventStartDate("month", "2026-07-12", now, "UTC")).toBe(
      "2026-07-01",
    )
  })

  it("uses the configured time zone when resolving today's date", () => {
    expect(
      calendarEventStartDate(
        "list",
        "2026-01-01",
        new Date("2026-01-01T23:30:00.000Z"),
        "Europe/Paris",
      ),
    ).toBe("2026-01-02")
  })

  it("moves an invalid event end to one hour after its start", () => {
    expect(
      ensureEndAfterStartInput(
        "2028-01-01T13:30",
        "2027-12-31T08:00",
        "UTC",
      ),
    ).toBe("2028-01-01T14:30")
    expect(
      ensureEndAfterStartInput(
        "2028-01-01T13:30",
        "2028-01-01T15:00",
        "UTC",
      ),
    ).toBe("2028-01-01T15:00")
  })

  it("uses the configured zone for the default start and preview", () => {
    expect(
      nextWholeHourInput(
        new Date("2026-01-15T08:15:00.000Z"),
        "Europe/Paris",
      ),
    ).toBe("2026-01-15T10:00")
    expect(
      formatDateTimeInput(
        "2026-01-15T10:00",
        "en-GB",
        "Europe/Paris",
      ),
    ).toContain("10:00")
  })
})
