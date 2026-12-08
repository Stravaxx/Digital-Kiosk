import { describe, expect, it } from "vitest"
import {
  findCanvasPosition,
  reflowWidgets,
  snapCanvasCoordinate,
  validCanvasBox,
} from "../../src/components/canvasGeometry"

describe("canvas grid positioning", () => {
  it("snaps coordinates to the selected percentage grid", () => {
    expect(snapCanvasCoordinate(23.4, 20, 5)).toBe(25)
    expect(snapCanvasCoordinate(22, 20, 0)).toBe(22)
  })

  it("keeps coordinates inside the canvas even at non-grid boundaries", () => {
    expect(snapCanvasCoordinate(99, 20, 5)).toBe(80)
    expect(snapCanvasCoordinate(-4, 10, 5)).toBe(0)
  })

  it("enforces each widget type's minimum and maximum dimensions", () => {
    const clock = {
      id: "clock",
      type: "clock",
      x: 0,
      y: 0,
      width: 11,
      height: 20,
    }
    const calendar = {
      ...clock,
      id: "calendar",
      type: "calendar",
      width: 20,
      height: 17,
    }

    expect(validCanvasBox(clock, [])).toBe(false)
    expect(validCanvasBox({ ...clock, width: 12, height: 10 }, [])).toBe(true)
    expect(validCanvasBox({ ...clock, width: 51, height: 10 }, [])).toBe(false)
    expect(validCanvasBox(calendar, [])).toBe(false)
    expect(validCanvasBox({ ...calendar, width: 20, height: 18 }, [])).toBe(
      true,
    )
  })

  it("resolves collisions to the deterministic nearest free grid position", () => {
    const occupied = {
      id: "existing",
      x: 0,
      y: 0,
      width: 20,
      height: 20,
    }
    const candidate = {
      id: "moving",
      x: 0,
      y: 0,
      width: 20,
      height: 20,
    }

    expect(findCanvasPosition(candidate, [occupied])).toMatchObject({
      x: 21,
      y: 0,
    })
    expect(findCanvasPosition(candidate, [occupied])).toEqual(
      findCanvasPosition(candidate, [occupied]),
    )
  })

  it("reflows typed widgets without violating their limits or overlapping", () => {
    const widgets = Array.from({ length: 8 }, (_, index) => ({
      id: `widget-${index}`,
      type: index % 2 ? "calendar" : "clock",
      x: 0,
      y: 0,
      width: 40,
      height: 30,
      zIndex: index,
    }))
    const reflowed = reflowWidgets(widgets, 1, "portrait")

    expect(reflowed).toHaveLength(widgets.length)
    expect(
      reflowed.every((widget) => validCanvasBox(widget, reflowed, 1)),
    ).toBe(true)
  })

  it("reports when minimum widget sizes cannot fit during reflow", () => {
    const widgets = Array.from({ length: 30 }, (_, index) => ({
      id: `media-${index}`,
      type: "media",
      x: 0,
      y: 0,
      width: 34,
      height: 28,
      zIndex: index,
    }))

    expect(reflowWidgets(widgets)).toHaveLength(0)
  })
})
