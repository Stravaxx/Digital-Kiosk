export function calendarWeekdayToRecurrenceDay(calendarWeekday: number) {
  return (calendarWeekday + 1) % 7
}

export function recurrenceDayToCalendarWeekday(recurrenceDay: number) {
  return (recurrenceDay + 6) % 7
}

export function localDateTimeWeekday(value: string) {
  const [date] = value.split("T")
  const [year, month, day] = date.split("-").map(Number)
  return recurrenceDayToCalendarWeekday(
    new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  )
}

export function recurrenceWeekdaysFromCalendar(
  calendarWeekdays: number[],
  startsAt: string,
) {
  const weekdays =
    calendarWeekdays.length > 0
      ? calendarWeekdays
      : [localDateTimeWeekday(startsAt)]
  return weekdays.map(calendarWeekdayToRecurrenceDay).sort((a, b) => a - b)
}

export function calendarWeekdaysFromRecurrence(recurrenceWeekdays: number[]) {
  return recurrenceWeekdays.map(recurrenceDayToCalendarWeekday)
}
