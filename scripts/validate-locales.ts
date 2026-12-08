import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import {
  parseSafeJson,
  validateTranslationCatalogs,
} from "../localization/runtime"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const fixedCatalogFiles = ["fr-FR.json", "en-US.json"] as const
const errors: string[] = []

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

async function readJson(path: string): Promise<unknown> {
  const text = await readFile(path, "utf8")
  return parseSafeJson(text)
}

async function main() {
  const registry = await readJson(join(root, "localization", "locales.json"))
  if (
    !isRecord(registry) ||
    registry.schemaVersion !== 1 ||
    !Array.isArray(registry.supportedLocales) ||
    typeof registry.defaultLocale !== "string" ||
    typeof registry.fallbackLocale !== "string"
  ) {
    throw new Error("Invalid locale registry structure.")
  }

  const entries = registry.supportedLocales
  const localeIds = new Set<string>()
  for (const entry of entries) {
    if (
      !isRecord(entry) ||
      typeof entry.locale !== "string" ||
      typeof entry.language !== "string" ||
      typeof entry.displayName !== "string" ||
      typeof entry.nativeName !== "string" ||
      !["ltr", "rtl"].includes(String(entry.direction)) ||
      typeof entry.enabled !== "boolean" ||
      !Number.isSafeInteger(entry.catalogVersion) ||
      Number(entry.catalogVersion) < 1 ||
      !String(entry.displayName).trim() ||
      !String(entry.nativeName).trim() ||
      !Array.isArray(entry.applications)
    ) {
      errors.push("A locale entry has missing or invalid metadata.")
      continue
    }
    let canonical: string
    try {
      canonical = Intl.getCanonicalLocales(entry.locale)[0]
    } catch {
      errors.push(`Invalid BCP 47 locale "${entry.locale}".`)
      continue
    }
    if (canonical !== entry.locale) {
      errors.push(`Locale "${entry.locale}" is not in canonical BCP 47 form.`)
    }
    if (localeIds.has(entry.locale)) errors.push(`Duplicate locale "${entry.locale}".`)
    localeIds.add(entry.locale)
    if (entry.language !== canonical.split("-")[0].toLowerCase()) {
      errors.push(`Language metadata does not match "${entry.locale}".`)
    }
    if (entry.region !== undefined && entry.region !== canonical.split("-")[1]) {
      errors.push(`Region metadata does not match "${entry.locale}".`)
    }
    if (
      entry.applications.some(
        (application) =>
          !["admin", "electron", "player", "flutter"].includes(String(application)),
      )
    ) {
      errors.push(`Locale "${entry.locale}" has an unknown application target.`)
    }
    if (new Set(entry.applications).size !== entry.applications.length) {
      errors.push(`Locale "${entry.locale}" has duplicate application targets.`)
    }
  }

  const localeEntries = entries.filter(isRecord)
  const defaultEntry = localeEntries.find(
    (entry) => entry.locale === registry.defaultLocale,
  )
  const fallbackEntry = localeEntries.find(
    (entry) => entry.locale === registry.fallbackLocale,
  )
  if (!defaultEntry?.enabled) {
    errors.push("The default locale is not registered and enabled.")
  }
  if (!fallbackEntry?.enabled) {
    errors.push("The fallback locale is not registered and enabled.")
  }
  for (const entry of localeEntries) {
    if (entry.fallbackLocale === undefined) continue
    const fallback = localeEntries.find(
      (candidate) => candidate.locale === entry.fallbackLocale,
    )
    if (typeof entry.fallbackLocale !== "string" || !fallback?.enabled) {
      errors.push(`Locale "${String(entry.locale)}" has an invalid fallback reference.`)
    }
  }

  const catalogs: Record<string, unknown> = Object.create(null)
  for (const filename of fixedCatalogFiles) {
    const locale = filename.slice(0, -5)
    try {
      catalogs[locale] = await readJson(
        join(root, "localization", "translations", filename),
      )
    } catch (error) {
      errors.push(`${filename}: ${String(error)}`)
    }
  }
  const enabledLocales = entries
    .filter((entry) => isRecord(entry) && entry.enabled === true)
    .map((entry) => String(entry.locale))
  for (const locale of enabledLocales) {
    if (!Object.prototype.hasOwnProperty.call(catalogs, locale)) {
      errors.push(`Enabled locale "${locale}" has no catalog in the allowlist.`)
    }
  }
  for (const locale of Object.keys(catalogs)) {
    if (!enabledLocales.includes(locale)) {
      errors.push(`Catalog "${locale}" is not enabled in locale metadata.`)
    }
  }
  errors.push(...validateTranslationCatalogs(catalogs, enabledLocales))

  if (errors.length) {
    for (const error of errors) console.error(`- ${error}`)
    process.exitCode = 1
    return
  }
  console.log(
    `Validated ${enabledLocales.length} locales and ${fixedCatalogFiles.length} static catalogs.`,
  )
}

main().catch((error: unknown) => {
  console.error(`Locale validation failed: ${String(error)}`)
  process.exitCode = 1
})
