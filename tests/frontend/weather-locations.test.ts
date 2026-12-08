import { describe, expect, it } from "vitest"
import { normalizeWeatherCities } from "../../src/components/weatherLocations"

describe("Open-Meteo city results", () => {
  it("keeps only fully geocoded cities and formats their persisted labels", () => {
    expect(
      normalizeWeatherCities([
        {
          id: 2988507,
          name: " Paris ",
          country: " France ",
          latitude: 48.8566,
          longitude: 2.3522,
        },
        {
          id: 1.5,
          name: "Invalid id",
          country: "France",
          latitude: 48,
          longitude: 2,
        },
        {
          id: 2,
          name: "Invalid coordinates",
          country: "France",
          latitude: 91,
          longitude: 2,
        },
        {
          id: 3,
          name: "Missing country",
          country: "",
          latitude: 48,
          longitude: 2,
        },
      ]),
    ).toEqual([
      {
        id: 2988507,
        name: "Paris",
        country: "France",
        latitude: 48.8566,
        longitude: 2.3522,
        label: "Paris, France",
      },
    ])
  })
})
