import { describe, expect, it } from "vitest"
import {
  calendarWeekdaysFromRecurrence,
  recurrenceWeekdaysFromCalendar,
} from "../../src/calendar-weekdays"

describe("calendar recurrence weekdays", () => {
  it("maps Monday-first calendar selections to the API's Sunday-first values", () => {
    expect(recurrenceWeekdaysFromCalendar([0, 2], "2026-06-01T10:00")).toEqual([
      1, 3,
    ])
    expect(recurrenceWeekdaysFromCalendar([6], "2026-06-07T10:00")).toEqual([
      0,
    ])
  })

  it("restores API weekdays to the same Monday-first selections when editing", () => {
    expect(calendarWeekdaysFromRecurrence([0, 1, 3, 6])).toEqual([6, 0, 2, 5])
  })

  it("uses the event start day as the default recurrence weekday", () => {
    expect(recurrenceWeekdaysFromCalendar([], "2026-06-01T10:00")).toEqual([
      1,
    ])
    expect(recurrenceWeekdaysFromCalendar([], "2026-06-07T10:00")).toEqual([
      0,
    ])
  })
})
