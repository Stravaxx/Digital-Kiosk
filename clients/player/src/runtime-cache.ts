import { logPlayer } from "./logger"

const cacheKey = "dk-player-runtime-v1"
const defaultRetentionDays = 7
const maximumRetentionDays = 365

type CachedRuntime = {
  bootstrap: Record<string, unknown>
  context: Record<string, unknown>
  offline?: boolean
  savedAt: string
}

function localStorageAvailable() {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined"
}

export function savePlayerRuntimeSnapshot(
  runtime: Omit<CachedRuntime, "savedAt">,
  storage?: Storage,
) {
  const target = storage || (localStorageAvailable() ? window.localStorage : null)
  if (!target) return false
  try {
    target.setItem(
      cacheKey,
      JSON.stringify({ ...runtime, offline: false, savedAt: new Date().toISOString() }),
    )
    return true
  } catch (error) {
    logPlayer(
      "warning",
      "player.runtime-cache",
      "Impossible d’enregistrer la configuration hors ligne du Player.",
      error,
    )
    return false
  }
}

export function loadPlayerRuntimeSnapshot(
  now = new Date(),
  storage?: Storage,
): CachedRuntime | null {
  const target = storage || (localStorageAvailable() ? window.localStorage : null)
  if (!target) return null
  try {
    const raw = target.getItem(cacheKey)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("bootstrap" in parsed) ||
      typeof parsed.bootstrap !== "object" ||
      parsed.bootstrap === null ||
      !("context" in parsed) ||
      typeof parsed.context !== "object" ||
      parsed.context === null ||
      !("savedAt" in parsed) ||
      typeof parsed.savedAt !== "string"
    ) {
      target.removeItem(cacheKey)
      return null
    }
    const savedAt = Date.parse(parsed.savedAt)
    if (!Number.isFinite(savedAt) || savedAt > now.getTime()) {
      target.removeItem(cacheKey)
      return null
    }
    const bootstrap = parsed.bootstrap as Record<string, unknown>
    const retentionValue = bootstrap.offlineRetentionDays
    const retentionDays =
      typeof retentionValue === "number" &&
      Number.isInteger(retentionValue) &&
      retentionValue >= 1 &&
      retentionValue <= maximumRetentionDays
        ? retentionValue
        : defaultRetentionDays
    if (now.getTime() - savedAt > retentionDays * 24 * 60 * 60 * 1000) {
      target.removeItem(cacheKey)
      return null
    }
    return {
      bootstrap: parsed.bootstrap as Record<string, unknown>,
      context: parsed.context as Record<string, unknown>,
      offline: true,
      savedAt: parsed.savedAt,
    }
  } catch (error) {
    logPlayer(
      "warning",
      "player.runtime-cache",
      "Impossible de lire la configuration hors ligne du Player.",
      error,
    )
    return null
  }
}

export function clearPlayerRuntimeSnapshot(storage?: Storage) {
  const target = storage || (localStorageAvailable() ? window.localStorage : null)
  if (!target) return false
  try {
    target.removeItem(cacheKey)
    return true
  } catch (error) {
    logPlayer(
      "warning",
      "player.runtime-cache",
      "Impossible d’effacer la configuration hors ligne du Player.",
      error,
    )
    return false
  }
}
