export type WeatherCoordinates = {
  latitude: number
  longitude: number
}

export type PlayerWeatherReport = WeatherCoordinates & {
  timezone: string
  fetchedAt: string
  stale: boolean
  current: Record<string, string | number>
  daily: Record<string, Array<string | number>>
}

const freshForMs = 10 * 60_000
const staleForMs = 6 * 60 * 60_000
const retryAfterFailureMs = 60_000
const currentFields = [
  "temperature_2m",
  "apparent_temperature",
  "relative_humidity_2m",
  "precipitation",
  "weather_code",
  "cloud_cover",
  "wind_speed_10m",
  "wind_direction_10m",
] as const
const dailyFields = [
  "weather_code",
  "temperature_2m_max",
  "temperature_2m_min",
  "precipitation_probability_max",
  "sunrise",
  "sunset",
] as const

const cache = new Map<string, { report: PlayerWeatherReport; savedAt: number }>()
const failedUntil = new Map<string, number>()
const inFlight = new Map<string, Promise<PlayerWeatherReport>>()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function weatherCoordinates(value: unknown): WeatherCoordinates | null {
  if (!isRecord(value)) return null
  const { latitude, longitude } = value
  return typeof latitude === "number" &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === "number" &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
    ? { latitude, longitude }
    : null
}

function locationKey({ latitude, longitude }: WeatherCoordinates) {
  return `${latitude.toFixed(4)},${longitude.toFixed(4)}`
}

function finiteFieldValues(
  value: unknown,
  fields: readonly string[],
): Record<string, string | number> {
  if (!isRecord(value)) throw new Error("Open-Meteo returned invalid fields")
  const result: Record<string, string | number> = {}
  for (const field of fields) {
    const item = value[field]
    if (typeof item === "number" && Number.isFinite(item)) {
      result[field] = item
    } else if (typeof item === "string" && item.length <= 64) {
      result[field] = item
    }
  }
  return result
}

function dailyFieldValues(
  value: unknown,
  fields: readonly string[],
): Record<string, Array<string | number>> {
  if (!isRecord(value)) throw new Error("Open-Meteo returned invalid daily data")
  const result: Record<string, Array<string | number>> = {}
  for (const field of fields) {
    const items = value[field]
    if (!Array.isArray(items)) continue
    result[field] = items
      .slice(0, 3)
      .filter(
        (item): item is string | number =>
          (typeof item === "number" && Number.isFinite(item)) ||
          (typeof item === "string" && item.length <= 64),
      )
  }
  return result
}

function parseReport(
  value: unknown,
  coordinates: WeatherCoordinates,
  fetchedAt: string,
): PlayerWeatherReport {
  if (!isRecord(value) || !isRecord(value.current)) {
    throw new Error("Open-Meteo returned an invalid forecast")
  }
  const current = finiteFieldValues(value.current, ["time", ...currentFields])
  const temperature = current.temperature_2m
  const code = current.weather_code
  if (
    typeof temperature !== "number" ||
    temperature < -100 ||
    temperature > 70 ||
    typeof code !== "number" ||
    !Number.isInteger(code) ||
    code < 0 ||
    code > 99
  ) {
    throw new Error("Open-Meteo returned invalid current conditions")
  }
  return {
    ...coordinates,
    timezone:
      typeof value.timezone === "string" && value.timezone.length <= 100
        ? value.timezone
        : "UTC",
    fetchedAt,
    stale: false,
    current,
    daily: dailyFieldValues(value.daily, ["time", ...dailyFields]),
  }
}

async function fetchReport(
  coordinates: WeatherCoordinates,
  fetcher: typeof fetch,
): Promise<PlayerWeatherReport> {
  const url = new URL("https://api.open-meteo.com/v1/forecast")
  url.searchParams.set("latitude", String(coordinates.latitude))
  url.searchParams.set("longitude", String(coordinates.longitude))
  url.searchParams.set("current", currentFields.join(","))
  url.searchParams.set("daily", dailyFields.join(","))
  url.searchParams.set("forecast_days", "3")
  url.searchParams.set("timezone", "auto")
  const response = await fetcher(url, { signal: AbortSignal.timeout(5_000) })
  if (!response.ok) throw new Error(`Open-Meteo failed (${response.status})`)
  return parseReport(
    await response.json(),
    coordinates,
    new Date().toISOString(),
  )
}

export async function getPlayerWeather(
  coordinates: WeatherCoordinates,
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<PlayerWeatherReport | null> {
  const key = locationKey(coordinates)
  const cached = cache.get(key)
  if (cached && now - cached.savedAt < freshForMs) return cached.report
  if (failedUntil.get(key) && (failedUntil.get(key) ?? 0) > now) {
    return cached && now - cached.savedAt < staleForMs
      ? { ...cached.report, stale: true }
      : null
  }
  let request = inFlight.get(key)
  if (!request) {
    request = fetchReport(coordinates, fetcher)
    inFlight.set(key, request)
  }
  try {
    const report = await request
    cache.set(key, { report, savedAt: now })
    failedUntil.delete(key)
    return report
  } catch (error) {
    failedUntil.set(key, now + retryAfterFailureMs)
    if (cached && now - cached.savedAt < staleForMs) {
      return { ...cached.report, stale: true }
    }
    throw error
  } finally {
    if (inFlight.get(key) === request) inFlight.delete(key)
  }
}

export function playerWeatherLocations(
  layoutData: unknown,
  configuredLocation: unknown,
): WeatherCoordinates[] {
  const locations = new Map<string, WeatherCoordinates>()
  const fallback = weatherCoordinates(configuredLocation)
  const add = (value: unknown) => {
    const coordinates = weatherCoordinates(value)
    if (!coordinates) return
    locations.set(locationKey(coordinates), coordinates)
  }
  add(fallback)
  if (isRecord(layoutData) && Array.isArray(layoutData.widgets)) {
    for (const widget of layoutData.widgets) {
      if (!isRecord(widget) || widget.hidden === true) continue
      if (widget.type !== "weather" && widget.type !== "calendar") continue
      const config = isRecord(widget.config) ? widget.config : {}
      const weatherConfig =
        widget.type === "calendar" && isRecord(config.weather)
          ? config.weather
          : config
      const configuredCoordinates = weatherCoordinates(weatherConfig)
      add(
        configuredCoordinates ??
          (weatherConfig.locationMode === "device" ? fallback : null),
      )
      if (locations.size >= 10) break
    }
  }
  return [...locations.values()].slice(0, 10)
}
