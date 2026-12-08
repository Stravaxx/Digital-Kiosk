import { describe, expect, it } from "vitest"
import { parseCurrentWeather, weatherCondition } from "./weather"

describe("Open-Meteo current weather", () => {
  it("maps current conditions into temperature and an icon condition", () => {
    expect(
      parseCurrentWeather({
        current: {
          temperature_2m: 12.6,
          weather_code: 3,
        },
      }),
    ).toEqual({ temperature: 12.6, condition: "cloudy" })
    expect(weatherCondition(0)).toBe("clear")
    expect(weatherCondition(95)).toBe("thunderstorm")
  })

  it("rejects malformed or out-of-range reports", () => {
    expect(parseCurrentWeather(null)).toBeNull()
    expect(parseCurrentWeather({ current: { temperature_2m: 80, weather_code: 0 } })).toBeNull()
    expect(
      parseCurrentWeather({
        current: { temperature_2m: 10, weather_code: 1.5 },
      }),
    ).toBeNull()
  })
})
