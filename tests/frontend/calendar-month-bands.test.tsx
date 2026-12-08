import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { MonthCalendarBands } from "../../src/components/MonthCalendarBands"
import {
  monthEventSegments,
  monthEventVisualLayout,
} from "../../src/components/canvasGeometry"

describe("month calendar event bands", () => {
  it("renders longer events taller without changing their horizontal spans or overlap lanes", () => {
    const records = [
      {
        id: "short",
        title: "Short event",
        start: new Date(2026, 9, 6, 9),
        end: new Date(2026, 9, 6, 9, 30),
        record: { id: "short" },
      },
      {
        id: "long",
        title: "Long event",
        start: new Date(2026, 9, 6, 9, 15),
        end: new Date(2026, 9, 6, 11, 15),
        record: { id: "long" },
      },
    ]
    const visual = monthEventVisualLayout(
      monthEventSegments(records, new Date(2026, 9, 5)),
    )
    const html = renderToStaticMarkup(
      createElement(MonthCalendarBands, {
        events: visual.events,
        laneHeights: visual.laneHeights,
        locale: "en-US",
        disabled: false,
        onEvent: () => undefined,
      }),
    )

    expect(visual.events.map((event) => event.lane)).toEqual([0, 1])
    expect(
      visual.events.map((event) => [event.id, event.height]),
    ).toEqual([
      ["long", 24],
      ["short", 21],
    ])
    expect(html).toContain("--calendar-month-lane-rows:24px 21px 20px")
    expect(html).toContain("grid-column:2 / span 1;grid-row:1;height:24px")
    expect(html).toContain("grid-column:2 / span 1;grid-row:2;height:21px")
    expect(html).toContain("09:00 AM–09:30 AM")
    expect(html).toContain("09:15 AM–11:15 AM")
  })

  it("retains a continuous horizontal segment for multi-day events", () => {
    const segments = monthEventSegments(
      [
        {
          id: "multi-day",
          title: "Planning",
          start: new Date(2026, 9, 6, 10),
          end: new Date(2026, 9, 9, 15),
          record: { id: "multi-day" },
        },
      ],
      new Date(2026, 9, 5),
    )
    const visual = monthEventVisualLayout(segments)
    const html = renderToStaticMarkup(
      createElement(MonthCalendarBands, {
        events: visual.events,
        laneHeights: visual.laneHeights,
        locale: "en-US",
        disabled: false,
        onEvent: () => undefined,
      }),
    )

    expect(visual.events[0]).toMatchObject({
      startOffset: 1,
      span: 4,
      lane: 0,
    })
    expect(html).toContain("grid-column:2 / span 4;grid-row:1")
  })
})
