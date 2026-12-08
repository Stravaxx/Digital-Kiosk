import type { CSSProperties } from "react"
import type { ApiRecord } from "../api/adminApi"

type MonthEvent = {
  id: string
  title: string
  start: Date
  end: Date
  startOffset: number
  span: number
  lane: number
  height: number
  record: ApiRecord
}

export function MonthCalendarBands({
  events,
  laneHeights,
  locale,
  disabled,
  onEvent,
}: {
  events: MonthEvent[]
  laneHeights: number[]
  locale: string
  disabled: boolean
  onEvent: (record: ApiRecord) => void
}) {
  return (
    <div
      className="calendar-month__bands"
      style={
        {
          "--calendar-month-lane-rows": laneHeights
            .map((height) => `${height}px`)
            .join(" "),
        } as CSSProperties
      }
    >
      {events.map((event) => (
        <button
          type="button"
          className="calendar-month__event"
          style={{
            gridColumn: `${event.startOffset + 1} / span ${event.span}`,
            gridRow: event.lane + 1,
            height: `${event.height}px`,
          }}
          key={event.id}
          disabled={disabled}
          title={`${event.title} · ${event.start.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}–${event.end.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}`}
          onClick={() => onEvent(event.record)}
        >
          <span>{event.title}</span>
        </button>
      ))}
    </div>
  )
}
