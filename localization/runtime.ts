import metadata from "./locales.json"
import enUs from "./translations/en-US.json"
import frFr from "./translations/fr-FR.json"

export type ApplicationName = "admin" | "electron" | "player" | "flutter"
export type LocaleId = "fr-FR" | "en-US"
export type TranslationParams = Record<string, string | number>

type LocaleMetadata = {
  locale: LocaleId
  language: string
  region?: string
  displayName: string
  nativeName: string
  direction: "ltr" | "rtl"
  enabled: boolean
  catalogVersion: number
  applications: ApplicationName[]
}

const registry = metadata as {
  schemaVersion: number
  defaultLocale: LocaleId
  fallbackLocale: LocaleId
  supportedLocales: LocaleMetadata[]
}

const catalogs = {
  "fr-FR": frFr,
  "en-US": enUs,
} as const
const catalogRecord: Record<LocaleId, unknown> = catalogs

const blockedKeys = new Set(["__proto__", "prototype", "constructor"])
const catalogLimitBytes = 1024 * 1024
const maxDepth = 24
const maxEntries = 10_000
const maxStringLength = 10_000
const hasOwn = (value: object, key: PropertyKey) =>
  Object.prototype.hasOwnProperty.call(value, key)

export function parseSafeJson(text: string): unknown {
  if (new TextEncoder().encode(text).byteLength > catalogLimitBytes) {
    throw new Error("JSON input exceeds the maximum allowed size.")
  }

  let offset = 0
  let entries = 0

  const fail = (message: string): never => {
    throw new Error(`${message} at offset ${offset}.`)
  }
  const skipWhitespace = () => {
    while (/\s/.test(text[offset] || "")) offset += 1
  }
  const parseString = (): string => {
    const start = offset
    if (text[offset] !== '"') return fail("Expected a JSON string")
    offset += 1
    while (offset < text.length) {
      const character = text[offset]
      if (character === '"') {
        offset += 1
        let value: unknown
        try {
          value = JSON.parse(text.slice(start, offset))
        } catch {
          return fail("Invalid JSON string")
        }
        if (typeof value !== "string" || value.length > maxStringLength) {
          return fail("String exceeds the maximum allowed length")
        }
        return value
      }
      if (character === "\\") {
        offset += 2
        continue
      }
      if (character.charCodeAt(0) < 0x20) return fail("Invalid control character")
      offset += 1
    }
    return fail("Unterminated JSON string")
  }

  const parseValue = (depth: number): unknown => {
    if (depth > maxDepth) return fail("JSON nesting exceeds the maximum depth")
    skipWhitespace()
    const character = text[offset]

    if (character === '"') return parseString()

    if (character === "{") {
      offset += 1
      skipWhitespace()
      const result: Record<string, unknown> = Object.create(null)
      const keys = new Set<string>()
      if (text[offset] === "}") {
        offset += 1
        return result
      }
      while (offset < text.length) {
        skipWhitespace()
        const key = parseString()
        if (blockedKeys.has(key)) return fail(`Unsafe object key "${key}"`)
        if (keys.has(key)) return fail(`Duplicate object key "${key}"`)
        keys.add(key)
        entries += 1
        if (entries > maxEntries) return fail("JSON has too many entries")
        skipWhitespace()
        if (text[offset] !== ":") return fail("Expected a colon")
        offset += 1
        result[key] = parseValue(depth + 1)
        skipWhitespace()
        if (text[offset] === "}") {
          offset += 1
          return result
        }
        if (text[offset] !== ",") return fail("Expected a comma")
        offset += 1
      }
      return fail("Unterminated JSON object")
    }

    if (character === "[") {
      offset += 1
      skipWhitespace()
      const result: unknown[] = []
      if (text[offset] === "]") {
        offset += 1
        return result
      }
      while (offset < text.length) {
        result.push(parseValue(depth + 1))
        entries += 1
        if (entries > maxEntries) return fail("JSON has too many entries")
        skipWhitespace()
        if (text[offset] === "]") {
          offset += 1
          return result
        }
        if (text[offset] !== ",") return fail("Expected a comma")
        offset += 1
      }
      return fail("Unterminated JSON array")
    }

    for (const [token, value] of [
      ["true", true],
      ["false", false],
      ["null", null],
    ] as const) {
      if (text.startsWith(token, offset)) {
        offset += token.length
        return value
      }
    }
    const number = text.slice(offset).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/)
    if (number) {
      offset += number[0].length
      return Number(number[0])
    }
    return fail("Invalid JSON value")
  }

  const value = parseValue(0)
  skipWhitespace()
  if (offset !== text.length) return fail("Unexpected trailing content")
  return value
}

function getOwnPath(root: unknown, path: string): unknown {
  let current = root
  for (const segment of path.split(".")) {
    if (!segment || blockedKeys.has(segment) || !isRecord(current)) return undefined
    if (!hasOwn(current, segment)) return undefined
    current = current[segment]
  }
  return current
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function canonicalLanguageTag(value: string): string | null {
  try {
    return Intl.getCanonicalLocales(value)[0] ?? null
  } catch {
    return null
  }
}

export function normalizeLocale(
  candidate: string | null | undefined,
  app?: ApplicationName,
): LocaleId | null {
  if (!candidate || candidate.length > 64) return null
  const legacy = candidate === "fr" ? "fr-FR" : candidate === "en" ? "en-US" : candidate
  const canonical = canonicalLanguageTag(legacy)
  if (!canonical) return null
  const locales = registry.supportedLocales.filter(
    (item) => item.enabled && (!app || item.applications.includes(app)),
  )
  const exact = locales.find((item) => item.locale === canonical)
  if (exact) return exact.locale
  const language = canonical.split("-")[0].toLowerCase()
  return locales.find((item) => item.language.toLowerCase() === language)?.locale ?? null
}

function supportedMetadata(app?: ApplicationName) {
  return registry.supportedLocales.filter(
    (item) => item.enabled && (!app || item.applications.includes(app)),
  )
}

export function resolveLocale(
  sources: {
    explicit?: string | null
    profile?: string | null
    administrator?: string | null
    system?: readonly string[] | string | null
    acceptLanguage?: string | null
  } = {},
  app?: ApplicationName,
): LocaleId {
  for (const preference of [sources.explicit, sources.profile, sources.administrator]) {
    const locale = normalizeLocale(preference, app)
    if (locale) return locale
  }
  const systemLocales =
    typeof sources.system === "string"
      ? [sources.system]
      : sources.system ?? []
  for (const preference of systemLocales) {
    const locale = normalizeLocale(preference, app)
    if (locale) return locale
  }
  if (sources.acceptLanguage) {
    const preferences = sources.acceptLanguage
      .split(",")
      .map((part, index) => {
        const [tag, ...parameters] = part.trim().split(";")
        const qualityParameter = parameters.find((item) => item.trim().startsWith("q="))
        const quality = qualityParameter
          ? Number(qualityParameter.trim().slice(2))
          : 1
        return { tag, quality, index }
      })
      .filter(
        (item) =>
          item.tag &&
          item.tag !== "*" &&
          Number.isFinite(item.quality) &&
          item.quality > 0 &&
          item.quality <= 1,
      )
      .sort((left, right) => right.quality - left.quality || left.index - right.index)
    for (const preference of preferences) {
      const locale = normalizeLocale(preference.tag, app)
      if (locale) return locale
    }
  }
  return normalizeLocale(registry.defaultLocale, app) ?? registry.fallbackLocale
}

export function translate(
  locale: string,
  key: string,
  params: TranslationParams = {},
): string {
  const resolvedLocale = normalizeLocale(locale) ?? registry.fallbackLocale
  const message =
    getOwnPath(catalogs[resolvedLocale], key) ??
    getOwnPath(catalogs[registry.fallbackLocale], key)
  if (typeof message !== "string") return key
  return message.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (_match, name: string) =>
    hasOwn(params, name) ? String(params[name]) : `{${name}}`,
  )
}

export function formatNumber(
  locale: string,
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(
    normalizeLocale(locale) ?? registry.fallbackLocale,
    options,
  ).format(value)
}

export function formatDate(
  locale: string,
  value: Date | number,
  options?: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(
    normalizeLocale(locale) ?? registry.fallbackLocale,
    options,
  ).format(value)
}

export function plural(
  locale: string,
  count: number,
  forms: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string },
): string {
  const category = new Intl.PluralRules(
    normalizeLocale(locale) ?? registry.fallbackLocale,
  ).select(count)
  return forms[category] ?? forms.other
}

export function getLocaleMetadata(app?: ApplicationName): LocaleMetadata[] {
  return supportedMetadata(app).map((item) => ({ ...item }))
}

function collectMessages(
  value: unknown,
  prefix = "",
  depth = 0,
): Map<string, string> {
  if (depth > maxDepth || !isRecord(value)) {
    throw new Error("Translation catalog must contain bounded nested objects.")
  }
  const messages = new Map<string, string>()
  for (const [key, child] of Object.entries(value)) {
    if (!key || blockedKeys.has(key)) throw new Error(`Unsafe translation key "${key}".`)
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof child === "string") {
      if (!child.trim() || child.length > maxStringLength) {
        throw new Error(`Invalid translation value at "${path}".`)
      }
      messages.set(path, child)
      continue
    }
    const nested = collectMessages(child, path, depth + 1)
    for (const [nestedKey, message] of nested) messages.set(nestedKey, message)
  }
  return messages
}

export function validateTranslationCatalogs(
  catalogsToCheck: Record<string, unknown> = catalogRecord,
  localesToCheck: readonly string[] = registry.supportedLocales
    .filter((item) => item.enabled)
    .map((item) => item.locale),
): string[] {
  const errors: string[] = []
  const referenceLocale = localesToCheck[0]
  if (!referenceLocale || !hasOwn(catalogsToCheck, referenceLocale)) {
    return ["No reference translation catalog is available."]
  }
  let reference: Map<string, string>
  try {
    reference = collectMessages(catalogsToCheck[referenceLocale])
  } catch (error) {
    return [`${referenceLocale}: ${String(error)}`]
  }
  for (const locale of localesToCheck.slice(1)) {
    if (!hasOwn(catalogsToCheck, locale)) {
      errors.push(`${locale}: catalog is missing.`)
      continue
    }
    let candidate: Map<string, string>
    try {
      candidate = collectMessages(catalogsToCheck[locale])
    } catch (error) {
      errors.push(`${locale}: ${String(error)}`)
      continue
    }
    for (const key of reference.keys()) {
      if (!candidate.has(key)) errors.push(`${locale}: missing key "${key}".`)
    }
    for (const key of candidate.keys()) {
      if (!reference.has(key)) errors.push(`${locale}: unexpected key "${key}".`)
    }
    for (const [key, message] of candidate) {
      const referenceMessage = reference.get(key)
      if (referenceMessage === undefined) continue
      const getPlaceholders = (value: string) =>
        [...value.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)]
          .map((match) => match[1])
          .sort()
      if (
        JSON.stringify(getPlaceholders(referenceMessage)) !==
        JSON.stringify(getPlaceholders(message))
      ) {
        errors.push(`${locale}: placeholder mismatch at "${key}".`)
      }
    }
  }
  return errors
}

export const defaultLocale = registry.defaultLocale
