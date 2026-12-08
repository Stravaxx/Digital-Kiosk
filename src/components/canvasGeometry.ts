export function snapCanvasCoordinate(
  value: number,
  extent: number,
  gridStep: number,
  minimum = 0,
) {
  const maximum = Math.max(minimum, 100 - extent)
  const snapped = gridStep > 0 ? Math.round(value / gridStep) * gridStep : value
  return Math.max(minimum, Math.min(maximum, snapped))
}

export type CanvasBox = {
  id: string
  x: number
  y: number
  width: number
  height: number
  type?: string
}

export type CanvasOrientation = "landscape" | "portrait"

export type CanvasSizeLimits = {
  minWidth: number
  maxWidth: number
  minHeight: number
  maxHeight: number
}

const defaultSizeLimits: CanvasSizeLimits = {
  minWidth: 8,
  maxWidth: 100,
  minHeight: 8,
  maxHeight: 100,
}

const widgetSizeLimits: Record<string, CanvasSizeLimits> = {
  clock: { minWidth: 12, maxWidth: 50, minHeight: 10, maxHeight: 40 },
  date: { minWidth: 12, maxWidth: 70, minHeight: 10, maxHeight: 40 },
  text: { minWidth: 12, maxWidth: 96, minHeight: 10, maxHeight: 90 },
  calendar: { minWidth: 20, maxWidth: 96, minHeight: 18, maxHeight: 90 },
  media: { minWidth: 20, maxWidth: 80, minHeight: 16, maxHeight: 80 },
  weather: { minWidth: 14, maxWidth: 50, minHeight: 12, maxHeight: 50 },
  "logo-banner": {
    minWidth: 20,
    maxWidth: 96,
    minHeight: 10,
    maxHeight: 35,
  },
}

export function canvasSizeLimits(box: Pick<CanvasBox, "type">) {
  return box.type
    ? widgetSizeLimits[box.type] || defaultSizeLimits
    : defaultSizeLimits
}

export type CalendarEventRange = {
  id: string
  start: Date
  end: Date
}

function localDateOrdinal(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
}

export function boxesOverlap(left: CanvasBox, right: CanvasBox, gap = 1) {
  return !(
    left.x + left.width + gap <= right.x ||
    right.x + right.width + gap <= left.x ||
    left.y + left.height + gap <= right.y ||
    right.y + right.height + gap <= left.y
  )
}

export function validCanvasBox(
  box: CanvasBox,
  others: CanvasBox[],
  gap = 1,
  minimumSize?: number,
) {
  const baseLimits = canvasSizeLimits(box)
  const limits =
    !box.type && minimumSize !== undefined
      ? { ...baseLimits, minWidth: minimumSize, minHeight: minimumSize }
      : baseLimits
  return (
    box.x >= 0 &&
    box.y >= 0 &&
    box.width >= limits.minWidth &&
    box.width <= limits.maxWidth &&
    box.height >= limits.minHeight &&
    box.height <= limits.maxHeight &&
    box.x + box.width <= 100 &&
    box.y + box.height <= 100 &&
    others.every(
      (other) => other.id === box.id || !boxesOverlap(box, other, gap),
    )
  )
}

export function findCanvasPosition<T extends CanvasBox>(
  widget: T,
  others: T[],
  gridStep = 2,
  gap = 1,
): T | null {
  if (validCanvasBox(widget, others, gap)) return widget
  const step = Math.max(1, Math.min(2, gridStep))
  const maxX = 100 - widget.width
  const maxY = 100 - widget.height
  const coordinates = (maximum: number, edges: number[]) => {
    const values = new Set<number>()
    for (let value = 0; value <= maximum; value += step) values.add(value)
    values.add(maximum)
    for (const edge of edges) {
      if (edge >= 0 && edge <= maximum) values.add(edge)
    }
    return [...values]
  }
  const xEdges = others.flatMap((other) => [
    other.x - widget.width - gap,
    other.x + other.width + gap,
  ])
  const yEdges = others.flatMap((other) => [
    other.y - widget.height - gap,
    other.y + other.height + gap,
  ])
  const candidates = coordinates(maxX, xEdges).flatMap((x) =>
    coordinates(maxY, yEdges).map((y) => ({ x, y })),
  )
  candidates.sort(
    (left, right) =>
      Math.abs(left.x - widget.x) +
        Math.abs(left.y - widget.y) -
        (Math.abs(right.x - widget.x) + Math.abs(right.y - widget.y)) ||
      left.y - right.y ||
      left.x - right.x,
  )
  for (const { x, y } of candidates) {
    const candidate = { ...widget, x, y }
    if (validCanvasBox(candidate, others, gap)) return candidate
  }
  return null
}

export function reflowWidgets<T extends CanvasBox & { zIndex: number }>(
  widgets: T[],
  gap = 1,
  orientation: CanvasOrientation = "portrait",
): T[] {
  if (!widgets.length) return []
  const ordered = [...widgets].sort((left, right) => left.zIndex - right.zIndex)
  const requiredWidth = Math.max(
    ...ordered.map((widget) => canvasSizeLimits(widget).minWidth),
  )
  const requiredHeight = Math.max(
    ...ordered.map((widget) => canvasSizeLimits(widget).minHeight),
  )
  const targetAspect = orientation === "portrait" ? 9 / 16 : 16 / 9
  const layoutGap = gap + 0.1
  let best: {
    columns: number
    rows: number
    cellWidth: number
    cellHeight: number
    score: number
  } | undefined

  for (let columns = 1; columns <= ordered.length; columns += 1) {
    const rows = Math.ceil(ordered.length / columns)
    const cellWidth = (100 - layoutGap * (columns - 1)) / columns
    const cellHeight = (100 - layoutGap * (rows - 1)) / rows
    if (cellWidth < requiredWidth || cellHeight < requiredHeight) continue
    const aspect = cellWidth / cellHeight
    const score =
      Math.abs(Math.log(aspect / targetAspect)) +
      (columns * rows - ordered.length) / ordered.length
    if (!best || score < best.score) {
      best = { columns, rows, cellWidth, cellHeight, score }
    }
  }
  if (!best) return []

  return ordered.map((widget, index) => {
    const limits = canvasSizeLimits(widget)
    const width = Math.min(limits.maxWidth, best!.cellWidth)
    const height = Math.min(limits.maxHeight, best!.cellHeight)
    const cellX = (index % best!.columns) * (best!.cellWidth + layoutGap)
    const cellY =
      Math.floor(index / best!.columns) * (best!.cellHeight + layoutGap)
    return {
      ...widget,
      x: cellX + (best!.cellWidth - width) / 2,
      y: cellY + (best!.cellHeight - height) / 2,
      width,
      height,
    }
  })
}

export function toggleSelection(values: string[], id: string) {
  return values.includes(id)
    ? values.filter((value) => value !== id)
    : [...values, id]
}

export function monthEventSegments<T extends CalendarEventRange>(
  events: T[],
  weekStart: Date,
) {
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekEnd.getDate() + 7)
  const segments = events
    .filter((event) => event.start < weekEnd && event.end > weekStart)
    .map((event) => {
      const start = new Date(event.start)
      start.setHours(0, 0, 0, 0)
      const end = new Date(event.end)
      if (
        event.end.getHours() ||
        event.end.getMinutes() ||
        event.end.getSeconds()
      )
        end.setDate(end.getDate() + 1)
      end.setHours(0, 0, 0, 0)
      const startOffset = Math.max(
        0,
        (localDateOrdinal(start) - localDateOrdinal(weekStart)) / 86_400_000,
      )
      const endOffset = Math.min(
        7,
        (localDateOrdinal(end) - localDateOrdinal(weekStart)) / 86_400_000,
      )
      return {
        ...event,
        startOffset,
        span: Math.max(1, endOffset - startOffset),
      }
    })
    .sort(
      (left, right) =>
        left.startOffset - right.startOffset ||
        right.span - left.span ||
        left.id.localeCompare(right.id),
    )
  const laneEnds: number[] = []
  return segments.map((segment) => {
    let lane = laneEnds.findIndex((end) => end <= segment.startOffset)
    if (lane < 0) lane = laneEnds.length
    laneEnds[lane] = segment.startOffset + segment.span
    return { ...segment, lane }
  })
}

export function monthEventVisualLayout<
  T extends CalendarEventRange & { lane: number },
>(segments: T[], maxLanes = 3) {
  const laneCount = Math.max(1, Math.floor(maxLanes))
  const baseHeight = 20
  const maxHeight = 32
  const availableHeight = 72
  const laneMaxHeights = Array.from({ length: laneCount }, () => baseHeight)
  const visibleSegments = segments.filter(
    (segment) => segment.lane >= 0 && segment.lane < laneCount,
  )
  const desiredHeight = (segment: CalendarEventRange) => {
    const durationHours = Math.max(
      0,
      (segment.end.getTime() - segment.start.getTime()) / 3_600_000,
    )
    return baseHeight + Math.min(maxHeight - baseHeight, durationHours * 2)
  }

  for (const segment of visibleSegments) {
    laneMaxHeights[segment.lane] = Math.max(
      laneMaxHeights[segment.lane],
      desiredHeight(segment),
    )
  }

  const totalExtraHeight = laneMaxHeights.reduce(
    (total, height) => total + height - baseHeight,
    0,
  )
  const scale =
    totalExtraHeight > 0
      ? Math.min(
          1,
          (availableHeight - laneCount * baseHeight) / totalExtraHeight,
        )
      : 1
  const fitHeight = (height: number) =>
    baseHeight + (height - baseHeight) * scale

  return {
    laneHeights: laneMaxHeights.map(fitHeight),
    events: visibleSegments.map((segment) => ({
      ...segment,
      height: fitHeight(desiredHeight(segment)),
    })),
  }
}

export function assignConcurrentColumns<T extends {
  start: number
  end: number
},>(events: T[]) {
  const ordered = [...events].sort(
    (left, right) => left.start - right.start || left.end - right.end,
  )
  const result: Array<T & Record<"column" | "columns", number>> = []
  let group: T[] = []
  let groupEnd = Number.NEGATIVE_INFINITY

  const placeGroup = () => {
    if (!group.length) return
    const laneEnds: number[] = []
    const placements = group.map((event) => {
      let column = laneEnds.findIndex((end) => end <= event.start)
      if (column < 0) column = laneEnds.length
      laneEnds[column] = event.end
      return { ...event, column }
    })
    result.push(
      ...placements.map((event) => ({ ...event, columns: laneEnds.length })),
    )
    group = []
    groupEnd = Number.NEGATIVE_INFINITY
  }

  for (const event of ordered) {
    if (group.length && event.start >= groupEnd) placeGroup()
    group.push(event)
    groupEnd = Math.max(groupEnd, event.end)
  }
  placeGroup()
  return result
}

export function dayEventPercent(
  start: number,
  end: number,
  selectedDay = new Date(start),
) {
  const dayStart = new Date(selectedDay)
  dayStart.setHours(0, 0, 0, 0)
  const dayEnd = new Date(dayStart)
  dayEnd.setDate(dayEnd.getDate() + 1)
  const clippedStart = Math.max(dayStart.getTime(), start)
  const clippedEnd = Math.min(dayEnd.getTime(), end)
  const startDate = new Date(clippedStart)
  const endDate = new Date(clippedEnd)
  const startMinutes =
    startDate.getHours() * 60 +
    startDate.getMinutes() +
    startDate.getSeconds() / 60
  const endMinutes =
    clippedEnd === dayEnd.getTime()
      ? 24 * 60
      : endDate.getHours() * 60 +
        endDate.getMinutes() +
        endDate.getSeconds() / 60
  return {
    left: (startMinutes / (24 * 60)) * 100,
    width: Math.max(((endMinutes - startMinutes) / (24 * 60)) * 100, 1.2),
  }
}
