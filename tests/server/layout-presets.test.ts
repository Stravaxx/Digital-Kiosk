import { describe, expect, it } from "vitest"
import { layoutDataSchema } from "../../packages/contracts/src/index.js"
import {
  boxesOverlap,
  validCanvasBox,
} from "../../src/components/canvasGeometry"
import { createBuiltInLayoutPresets } from "../../src/components/layoutPresets"

describe("built-in player layout presets", () => {
  const presets = createBuiltInLayoutPresets()

  it("provides every orientation, composition, and display-style combination", () => {
    expect(presets).toHaveLength(8)
    expect(new Set(presets.map((preset) => preset.id)).size).toBe(8)

    for (const format of ["landscape", "portrait"]) {
      for (const screenComposition of ["calendar", "mixed"]) {
        for (const displayTemplate of ["classic", "low-vision"]) {
          expect(
            presets.some(
              (preset) =>
                preset.format === format &&
                preset.screenComposition === screenComposition &&
                preset.displayTemplate === displayTemplate,
            ),
          ).toBe(true)
        }
      }
    }
  })

  it("keeps every preset widget in bounds without collisions", () => {
    for (const preset of presets) {
      for (const [index, widget] of preset.widgets.entries()) {
        expect(validCanvasBox(widget, preset.widgets, 1)).toBe(true)
        expect(
          preset.widgets
            .slice(index + 1)
            .some((other) => boxesOverlap(widget, other, 1)),
        ).toBe(false)
      }
    }
  })

  it("leaves text and media widgets optional for each layout", () => {
    for (const preset of presets) {
      expect(
        preset.widgets.some(
          (widget) => widget.type === "text" || widget.type === "media",
        ),
      ).toBe(false)
    }
  })

  it("keeps product branding and tagline text out of built-in logo banners", () => {
    for (const preset of presets) {
      const banner = preset.widgets.find((widget) => widget.type === "logo-banner")

      expect(banner?.name).toBe("Bandeau de logos")
      expect(banner?.config).toEqual({})
      expect(JSON.stringify(banner)).not.toContain("Digital Kiosk")
      expect(JSON.stringify(banner)).not.toContain("L’information, au bon endroit.")
    }
  })

  it("persists each preset through the layout contract", () => {
    for (const preset of presets) {
      const landscape = preset.format === "landscape"
      const layout = layoutDataSchema.parse({
        format: preset.format,
        displayTemplate: preset.displayTemplate,
        screenComposition: preset.screenComposition,
        resolution: landscape
          ? { width: 1920, height: 1080 }
          : { width: 1080, height: 1920 },
        widgets: preset.widgets.map((widget, index) => ({
          ...widget,
          id: `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`,
        })),
      })

      expect(layout.displayTemplate).toBe(preset.displayTemplate)
      expect(layout.screenComposition).toBe(preset.screenComposition)
      expect(layout.widgets).toHaveLength(preset.widgets.length)
    }
  })
})
