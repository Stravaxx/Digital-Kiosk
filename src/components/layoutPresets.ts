export type LayoutDisplayTemplate = "classic" | "low-vision"
export type LayoutComposition = "calendar" | "mixed"
export type LayoutFormat = "landscape" | "portrait"
export type LayoutMode = "freeform" | "flow"

export type LayoutPreset = {
  id: string
  name: string
  format: LayoutFormat
  layoutMode: LayoutMode
  displayTemplate: LayoutDisplayTemplate
  screenComposition: LayoutComposition
  widgets: Array<{
    id: string
    type: "clock" | "date" | "text" | "calendar" | "media" | "weather" | "logo-banner"
    name: string
    x: number
    y: number
    width: number
    height: number
    zIndex: number
    lowVision: boolean
    config: Record<string, unknown>
  }>
}

function widget(
  id: string,
  type: LayoutPreset["widgets"][number]["type"],
  name: string,
  box: [number, number, number, number],
  config: Record<string, unknown> = {},
) {
  const [x, y, width, height] = box
  return {
    id,
    type,
    name,
    x,
    y,
    width,
    height,
    zIndex: 0,
    lowVision: false,
    config,
  }
}

function createWidgets(format: LayoutFormat, composition: LayoutComposition) {
  const portrait = format === "portrait"
  const widgets = [
    widget(
      "clock",
      "clock",
      "Heure actuelle",
      portrait ? [3, 15, 44, 12] : [73, 3, 24, 10],
    ),
    widget(
      "weather",
      "weather",
      "Météo",
      portrait ? [50, 15, 47, 12] : [73, 14, 24, 12],
    ),
    widget(
      "calendar",
      "calendar",
      "Calendrier",
      portrait
        ? composition === "mixed"
          ? [3, 29, 94, 37]
          : [3, 29, 94, 56]
        : composition === "mixed"
          ? [3, 27, 60, 58]
          : [3, 27, 94, 58],
      {
        maxEvents: 12,
      },
    ),
  ]
  widgets.push(
    widget(
      "branding",
      "logo-banner",
      "Bandeau de logos",
      portrait ? [3, 88, 94, 10] : [3, 88, 94, 10],
      {},
    ),
  )
  return widgets.map((item, zIndex) => ({ ...item, zIndex }))
}

export function createBuiltInLayoutPresets(): LayoutPreset[] {
  const presets: LayoutPreset[] = []
  for (const format of ["landscape", "portrait"] as const) {
    for (const screenComposition of ["calendar", "mixed"] as const) {
      for (const displayTemplate of ["classic", "low-vision"] as const) {
        presets.push({
          id: `builtin:${displayTemplate}:${screenComposition}:${format}`,
          name: `${format === "landscape" ? "Paysage" : "Portrait"} · ${
            screenComposition === "calendar"
              ? "Calendrier"
              : "Composition mixte"
          } · ${displayTemplate === "classic" ? "Classique" : "Malvoyant"}`,
          format,
          layoutMode: "freeform",
          displayTemplate,
          screenComposition,
          widgets: createWidgets(format, screenComposition),
        })
      }
    }
  }
  return presets
}
