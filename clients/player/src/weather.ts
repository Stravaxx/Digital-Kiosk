export type WeatherCondition =
  | "clear"
  | "partlyCloudy"
  | "cloudy"
  | "fog"
  | "drizzle"
  | "rain"
  | "snow"
  | "showers"
  | "snowShowers"
  | "thunderstorm"
  | "unknown"

export type CurrentWeather = {
  temperature: number
  condition: WeatherCondition
}

export function weatherCondition(code: number): WeatherCondition {
  if (code === 0) return "clear"
  if (code === 1 || code === 2) return "partlyCloudy"
  if (code === 3) return "cloudy"
  if (code === 45 || code === 48) return "fog"
  if ([51, 53, 55, 56, 57].includes(code)) return "drizzle"
  if ([61, 63, 65, 66, 67].includes(code)) return "rain"
  if ([71, 73, 75, 77].includes(code)) return "snow"
  if ([80, 81, 82].includes(code)) return "showers"
  if ([85, 86].includes(code)) return "snowShowers"
  if ([95, 96, 99].includes(code)) return "thunderstorm"
  return "unknown"
}

export function parseCurrentWeather(value: unknown): CurrentWeather | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null
  }
  const current = (value as Record<string, unknown>).current
  if (typeof current !== "object" || current === null || Array.isArray(current)) {
    return null
  }
  const data = current as Record<string, unknown>
  if (
    typeof data.temperature_2m !== "number" ||
    !Number.isFinite(data.temperature_2m) ||
    data.temperature_2m < -100 ||
    data.temperature_2m > 70 ||
    typeof data.weather_code !== "number" ||
    !Number.isInteger(data.weather_code) ||
    data.weather_code < 0 ||
    data.weather_code > 99
  ) {
    return null
  }
  return {
    temperature: data.temperature_2m,
    condition: weatherCondition(data.weather_code),
  }
}
