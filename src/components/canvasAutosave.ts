import type { ApiErrorKind } from "../api/adminApi"

const retryDelays = [3000, 8000, 20000] as const

export function autoSaveRetryDelay(attempt: number): number | null {
  return retryDelays[attempt - 1] ?? null
}

export function isAutoSaveRetryable(kind: ApiErrorKind): boolean {
  return kind === "network" || kind === "server" || kind === "rate-limit"
}
