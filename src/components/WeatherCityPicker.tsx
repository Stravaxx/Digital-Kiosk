import { useEffect, useId, useState, type KeyboardEvent } from "react"
import { useLocale } from "../../localization/react"
import { searchWeatherCities, type WeatherCity } from "./weatherLocations"
import { Field, Input } from "./ui"

export function WeatherCityPicker({
  label,
  language,
  selectedCity,
  onSelect,
}: {
  label: string
  language: "fr" | "en"
  selectedCity: WeatherCity | null
  onSelect: (city: WeatherCity | null) => void
}) {
  const { t } = useLocale()
  const listId = useId()
  const selectedLabel = selectedCity?.label ?? ""
  const [query, setQuery] = useState(selectedCity?.label ?? "")
  const [results, setResults] = useState<WeatherCity[]>([])
  const [activeIndex, setActiveIndex] = useState(0)
  const [status, setStatus] = useState<
    "idle" | "loading" | "empty" | "error"
  >("idle")

  useEffect(() => {
    if (selectedCity) setQuery(selectedCity.label)
  }, [selectedCity?.id, selectedCity?.label])

  useEffect(() => {
    const search = query.trim()
    if (search.length < 2 || (selectedLabel && search === selectedLabel)) {
      setResults([])
      setStatus("idle")
      return
    }

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setStatus("loading")
      void searchWeatherCities(search, language, controller.signal)
        .then((cities) => {
          if (controller.signal.aborted) return
          setResults(cities)
          setActiveIndex(0)
          setStatus(cities.length ? "idle" : "empty")
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setResults([])
            setStatus("error")
          }
        })
    }, 250)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [language, query, selectedLabel])

  function choose(city: WeatherCity) {
    setQuery(city.label)
    setResults([])
    setStatus("idle")
    onSelect(city)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && results.length) {
      event.preventDefault()
      setActiveIndex((index) => (index + 1) % results.length)
    } else if (event.key === "ArrowUp" && results.length) {
      event.preventDefault()
      setActiveIndex((index) => (index - 1 + results.length) % results.length)
    } else if (event.key === "Enter" && results[activeIndex]) {
      event.preventDefault()
      choose(results[activeIndex])
    } else if (event.key === "Escape" && results.length) {
      event.preventDefault()
      setResults([])
    }
  }

  return (
    <div className="weather-city-picker">
      <Field
        label={label}
        hint={t("admin.canvas.citySearchHelp")}
      >
        <Input
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={results.length > 0}
          aria-controls={listId}
          aria-activedescendant={
            results.length ? `${listId}-option-${activeIndex}` : undefined
          }
          autoComplete="off"
          maxLength={120}
          value={query}
          onKeyDown={handleKeyDown}
          onChange={(event) => {
            const value = event.target.value
            setQuery(value)
            setResults([])
            setStatus(value.trim().length >= 2 ? "loading" : "idle")
            onSelect(null)
          }}
        />
      </Field>
      {results.length ? (
        <div
          className="weather-city-results"
          id={listId}
          role="listbox"
          aria-label={label}
        >
          {results.map((city, index) => (
            <button
              className="weather-city-result"
              id={`${listId}-option-${index}`}
              key={`${city.id}-${city.latitude}-${city.longitude}`}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(city)}
            >
              {city.label}
            </button>
          ))}
        </div>
      ) : null}
      {status === "loading" ? (
        <span className="field__hint" role="status">
          {t("admin.canvas.citySearchLoading")}
        </span>
      ) : status === "empty" ? (
        <span className="field__hint" role="status">
          {t("admin.canvas.citySearchEmpty")}
        </span>
      ) : status === "error" ? (
        <span className="field__error" role="alert">
          {t("admin.canvas.citySearchError")}
        </span>
      ) : null}
    </div>
  )
}
