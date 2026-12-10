import { describe, expect, it } from "vitest"
import {
  getPlayerWeather,
  playerWeatherLocations,
} from "../../server/modules/player/weather.js"

const forecast = {
  timezone: "Europe/Paris",
  current: {
    time: "2026-03-01T10:00",
    temperature_2m: 12.5,
    apparent_temperature: 11,
    relative_humidity_2m: 70,
    precipitation: 0,
    weather_code: 2,
    cloud_cover: 45,
    wind_speed_10m: 8,
    wind_direction_10m: 230,
  },
  daily: {
    time: ["2026-03-01", "2026-03-02", "2026-03-03"],
    weather_code: [2, 3, 61],
    temperature_2m_max: [14, 13, 10],
    temperature_2m_min: [7, 6, 5],
    precipitation_probability_max: [10, 20, 70],
    sunrise: ["07:00", "06:58", "06:56"],
    sunset: ["18:00", "18:02", "18:04"],
  },
}

describe("Player weather", () => {
  it("uses configured weather locations and falls back from device location", () => {
    expect(
      playerWeatherLocations(
        {
          widgets: [
            {
              type: "calendar",
              config: { weather: { locationMode: "device" } },
            },
            {
              type: "weather",
              config: { latitude: 48.86, longitude: 2.35 },
            },
            {
              type: "map",
              config: { latitude: 40.71, longitude: -74.01 },
            },
          ],
        },
        { latitude: 43.6, longitude: 1.44 },
      ),
    ).toEqual([
      { latitude: 43.6, longitude: 1.44 },
      { latitude: 48.86, longitude: 2.35 },
    ])
  })

  it("caches validated forecasts and returns stale data when refresh fails", async () => {
    const coordinates = { latitude: 47.2, longitude: 6.03 }
    let requests = 0
    const fetcher = async () => {
      requests += 1
      return {
        ok: true,
        json: async () => forecast,
      } as Response
    }

    const first = await getPlayerWeather(coordinates, fetcher, 1_000_000)
    const cached = await getPlayerWeather(coordinates, fetcher, 1_100_000)
    const stale = await getPlayerWeather(
      coordinates,
      async () => {
        requests += 1
        throw new Error("offline")
      },
      1_700_000,
    )

    expect(requests).toBe(2)
    expect(first?.current.temperature_2m).toBe(12.5)
    expect(cached).toBe(first)
    expect(stale?.stale).toBe(true)
    expect(stale?.daily.temperature_2m_max).toEqual([14, 13, 10])
  })
})
