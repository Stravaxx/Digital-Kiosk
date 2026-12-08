export type WeatherCity = {
  id: number
  name: string
  country: string
  latitude: number
  longitude: number
  label: string
}

export function normalizeWeatherCities(value: unknown): WeatherCity[] {
  if (!Array.isArray(value)) return []
  const results: WeatherCity[] = []
  for (const item of value) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      continue
    }
    const record = item as Record<string, unknown>
    if (
      typeof record.id !== "number" ||
      !Number.isSafeInteger(record.id) ||
      record.id <= 0 ||
      typeof record.name !== "string" ||
      !record.name.trim() ||
      typeof record.country !== "string" ||
      !record.country.trim() ||
      typeof record.latitude !== "number" ||
      !Number.isFinite(record.latitude) ||
      record.latitude < -90 ||
      record.latitude > 90 ||
      typeof record.longitude !== "number" ||
      !Number.isFinite(record.longitude) ||
      record.longitude < -180 ||
      record.longitude > 180
    ) {
      continue
    }
    const name = record.name.trim()
    const country = record.country.trim()
    results.push({
      id: record.id,
      name,
      country,
      latitude: record.latitude,
      longitude: record.longitude,
      label: `${name}, ${country}`,
    })
  }
  return results
}

export async function searchWeatherCities(
  query: string,
  language: "fr" | "en",
  signal: AbortSignal,
): Promise<WeatherCity[]> {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search")
  url.searchParams.set("name", query)
  url.searchParams.set("count", "8")
  url.searchParams.set("language", language)
  url.searchParams.set("format", "json")
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`Open-Meteo geocoding failed (${response.status})`)
  }
  const payload: unknown = await response.json()
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return []
  }
  return normalizeWeatherCities((payload as Record<string, unknown>).results)
}
