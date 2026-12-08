export const DEFAULT_HEARTBEAT_INTERVAL_SECONDS = 30
export const HEARTBEAT_FRESHNESS_INTERVALS = 3

export type ScreenStatus = "online" | "degraded" | "offline" | "pending"

function validHeartbeatTimestamp(value: string) {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.exec(
      value,
    )
  if (!match) return false
  const [, yearValue, monthValue, dayValue, hourValue, minuteValue, secondValue] =
    match
  const year = Number(yearValue)
  const month = Number(monthValue)
  const day = Number(dayValue)
  const hour = Number(hourValue)
  const minute = Number(minuteValue)
  const second = Number(secondValue)
  const dayCount =
    month >= 1 && month <= 12
      ? new Date(Date.UTC(year, month, 0)).getUTCDate()
      : 0
  return (
    Number.isFinite(Date.parse(value)) &&
    day >= 1 &&
    day <= dayCount &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59
  )
}

export function effectiveHeartbeatIntervalSeconds(value: unknown) {
  const interval =
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>).heartbeatIntervalSeconds
      : undefined
  return typeof interval === "number" &&
    Number.isInteger(interval) &&
    interval >= 5 &&
    interval <= 600
    ? interval
    : DEFAULT_HEARTBEAT_INTERVAL_SECONDS
}

export function screenHeartbeatIntervalSeconds(
  data: Record<string, unknown>,
  configuredIntervalSeconds: number,
) {
  const lastEffectiveInterval = data.heartbeatIntervalSeconds
  return typeof lastEffectiveInterval === "number" &&
    Number.isInteger(lastEffectiveInterval) &&
    lastEffectiveInterval >= 5 &&
    lastEffectiveInterval <= 600
    ? lastEffectiveInterval
    : configuredIntervalSeconds
}

export function effectiveScreenStatus(
  data: Record<string, unknown>,
  heartbeatIntervalSeconds: number,
  now = Date.now(),
): ScreenStatus {
  const status = data.status
  if (status === "offline") return "offline"
  if (status !== "online" && status !== "degraded") return "pending"

  const lastHeartbeatAt = data.lastHeartbeatAt
  if (
    typeof lastHeartbeatAt !== "string" ||
    !validHeartbeatTimestamp(lastHeartbeatAt)
  ) {
    return "offline"
  }
  const heartbeat = Date.parse(lastHeartbeatAt)
  const interval = screenHeartbeatIntervalSeconds(data, heartbeatIntervalSeconds)
  if (
    !Number.isFinite(heartbeat) ||
    now - heartbeat > interval * HEARTBEAT_FRESHNESS_INTERVALS * 1000
  ) {
    return "offline"
  }
  return status
}

export function withEffectiveScreenStatus<
  T extends { data: Record<string, unknown> },
>(record: T, heartbeatIntervalSeconds: number, now = Date.now()): T {
  return {
    ...record,
    data: {
      ...record.data,
      status: effectiveScreenStatus(record.data, heartbeatIntervalSeconds, now),
    },
  }
}
