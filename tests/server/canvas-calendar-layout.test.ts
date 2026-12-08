import { describe, expect, it } from "vitest"
import {
  assignConcurrentColumns,
  dayEventPercent,
  monthEventSegments,
  monthEventVisualLayout,
  reflowWidgets,
  toggleSelection,
  validCanvasBox,
  type CalendarEventRange,
  type CanvasBox,
} from "../../src/components/canvasGeometry"

describe("calendar and canvas layout helpers", () => {
  it("keeps a multi-day event as one continuous month band segment", () => {
    const weekStart = new Date(2026, 9, 5)
    const events: CalendarEventRange & { title: string }[] = [
      {
        id: "planning",
        title: "Planning équipe",
        start: new Date(2026, 9, 6, 10),
        end: new Date(2026, 9, 9, 15),
      },
    ]

    expect(monthEventSegments(events, weekStart)).toEqual([
      {
        ...events[0],
        startOffset: 1,
        span: 4,
        lane: 0,
      },
    ])
  })

  it("keeps month-day offsets correct across daylight-saving changes", () => {
    const weekStart = new Date(2026, 2, 2)
    const event = {
      id: "dst-planning",
      start: new Date(2026, 2, 8, 8),
      end: new Date(2026, 2, 9, 9),
    }

    expect(monthEventSegments([event], weekStart)).toMatchObject([
      { startOffset: 6, span: 1 },
    ])
  })

  it("increases month event bounds with duration while fitting all visible lanes", () => {
    const weekStart = new Date(2026, 9, 5)
    const segments = monthEventSegments(
      [
        {
          id: "short",
          title: "Short",
          start: new Date(2026, 9, 6, 9),
          end: new Date(2026, 9, 6, 9, 30),
        },
        {
          id: "long",
          title: "Long",
          start: new Date(2026, 9, 6, 9, 15),
          end: new Date(2026, 9, 6, 11, 15),
        },
      ],
      weekStart,
    )
    const visual = monthEventVisualLayout(segments)

    expect(visual.events.map(({ lane }) => lane)).toEqual([0, 1])
    expect(visual.events.map(({ id, height }) => [id, height])).toEqual([
      ["long", 24],
      ["short", 21],
    ])
    expect(visual.laneHeights).toEqual([24, 21, 20])
    expect(visual.laneHeights.reduce((total, height) => total + height, 0))
      .toBeLessThanOrEqual(72)
    expect(visual.events.map(({ startOffset, span }) => [startOffset, span]))
      .toEqual([[1, 1], [1, 1]])
  })

  it("assigns concurrent events to separate sub-columns within a room lane", () => {
    const events = assignConcurrentColumns([
      { id: "a", start: 9, end: 12 },
      { id: "b", start: 10, end: 11 },
      { id: "c", start: 12, end: 14 },
    ])

    expect(events.map(({ column }) => column)).toEqual([0, 1, 0])
    expect(events.map(({ columns }) => columns)).toEqual([2, 2, 1])

    const nextRoom = assignConcurrentColumns([{ id: "d", start: 10, end: 11 }])
    expect(nextRoom[0].column).toBe(0)
  })

  it("clips day timeline events to the selected 24-hour axis", () => {
    const day = new Date(2026, 9, 12, 0)
    const start = new Date(2026, 9, 11, 23).getTime()
    const end = new Date(2026, 9, 12, 6).getTime()

    expect(dayEventPercent(start, end, day)).toEqual({
      left: 0,
      width: 25,
    })
  })

  it("maps a daylight-saving day to a consistent 24-hour timeline", () => {
    const day = new Date(2026, 2, 8)
    const start = new Date(2026, 2, 8, 0).getTime()
    const end = new Date(2026, 2, 8, 6).getTime()

    expect(dayEventPercent(start, end, day)).toEqual({
      left: 0,
      width: 25,
    })
  })

  it("reflows all widgets into portrait without crossing bounds or overlapping", () => {
    const widgets: CanvasBox & { zIndex: number }[] = Array.from(
      { length: 100 },
      (_, index) => ({
        id: `widget-${index}`,
        x: 0,
        y: 0,
        width: 30,
        height: 24,
        zIndex: index,
      }),
    )
    const reflowed = reflowWidgets(widgets)

    expect(reflowed).toHaveLength(widgets.length)
    expect(
      reflowed.every((widget) => validCanvasBox(widget, reflowed, 1, 8)),
    ).toBe(true)
    expect(
      reflowed.some((widget, index) =>
        reflowed
          .slice(index + 1)
          .some(
            (other) =>
              widget.x < other.x + other.width + 1 &&
              other.x < widget.x + widget.width + 1 &&
              widget.y < other.y + other.height + 1 &&
              other.y < widget.y + widget.height + 1,
          ),
      ),
    ).toBe(false)
  })

  it("toggles room and group selection values on and off", () => {
    const initial = ["conference-a"]
    const enabled = toggleSelection(initial, "conference-b")
    const disabled = toggleSelection(enabled, "conference-a")

    expect(enabled).toEqual(["conference-a", "conference-b"])
    expect(disabled).toEqual(["conference-b"])
    expect(initial).toEqual(["conference-a"])
  })
})
