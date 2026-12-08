import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import {
  getLocaleMetadata,
  normalizeLocale,
  resolveLocale,
  translate,
  type ApplicationName,
  type LocaleId,
  type TranslationParams,
} from "./runtime"

const preferenceKey = "digital-kiosk-locale"

type LocaleContextValue = {
  locale: LocaleId
  setLocale: (
    value: string | null,
    options?: { persist?: boolean; respectStoredPreference?: boolean },
  ) => boolean
  t: (key: string, params?: TranslationParams) => string
}

const LocaleContext = createContext<LocaleContextValue | null>(null)

function readStoredLocale(): string | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage.getItem(preferenceKey)
  } catch (error) {
    console.warn("Could not read the saved language preference.", error)
    return null
  }
}

export function LocaleProvider({
  app,
  children,
}: {
  app: ApplicationName
  children: ReactNode
}) {
  const [locale, setLocaleState] = useState<LocaleId>(() =>
    resolveLocale(
      {
        explicit: readStoredLocale(),
        system: typeof navigator === "undefined" ? [] : navigator.languages,
      },
      app,
    ),
  )

  const setLocale = useCallback(
    (
      value: string | null,
      {
        persist = true,
        respectStoredPreference = false,
      }: { persist?: boolean; respectStoredPreference?: boolean } = {},
    ) => {
      const available = getLocaleMetadata(app)
      const normalized = value ? normalizeLocale(value, app) : null
      if (
        value &&
        (!normalized ||
          !available.some((item) => item.locale === normalized))
      ) {
        return false
      }
      if (respectStoredPreference) {
        const storedLocale = normalizeLocale(readStoredLocale(), app)
        if (storedLocale) return true
      }
      const nextLocale =
        normalized ??
        resolveLocale(
          {
            system: typeof navigator === "undefined" ? [] : navigator.languages,
          },
          app,
        )
      if (persist) {
        if (typeof window === "undefined") return false
        try {
          if (value) {
            window.localStorage.setItem(preferenceKey, nextLocale)
          } else {
            window.localStorage.removeItem(preferenceKey)
          }
        } catch (error) {
          console.warn("Could not save the language preference.", error)
        }
      } 
      setLocaleState(nextLocale)
      return true
    },
    [app],
  )

  useEffect(() => {
    document.documentElement.lang = locale
    const direction =
      getLocaleMetadata(app).find((item) => item.locale === locale)?.direction ??
      "ltr"
    document.documentElement.dir = direction
  }, [app, locale])

  const value = useMemo(
    () => ({
      locale,
      setLocale,
      t: (key: string, params?: TranslationParams) =>
        translate(locale, key, params),
    }),
    [locale, setLocale],
  )

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}

export function useLocale(): LocaleContextValue {
  const value = useContext(LocaleContext)
  if (!value) throw new Error("useLocale must be used inside LocaleProvider.")
  return value
}
