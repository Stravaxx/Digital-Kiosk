export type PlayerLogLevel = "debug" | "info" | "warning" | "error" | "critical"
export type BufferedPlayerLog = {
  id: string
  level: "debug" | "info" | "warn" | "error"
  source: string
  message: string
  createdAt: string
}

const LOG_BUFFER_KEY = "digital-kiosk-player-log-buffer"
const MAX_BUFFERED_LOGS = 300
const MAX_LOGS_PER_FLUSH = 25
let logSequence = 0
let flushInProgress: Promise<void> | null = null

const LEVEL_LABELS: Record<PlayerLogLevel, string> = {
  debug: "DEBUG",
  info: "INFO",
  warning: "WARN",
  error: "ERROR",
  critical: "CRITICAL",
}

const LEVEL_COLORS: Record<PlayerLogLevel, string> = {
  debug: "#3b82f6",
  info: "#f8fafc",
  warning: "#f59e0b",
  error: "#ef4444",
  critical: "#7f1d1d",
}

const CONSOLE_METHODS: Record<
  PlayerLogLevel,
  "debug" | "info" | "warn" | "error"
> = {
  debug: "debug",
  info: "info",
  warning: "warn",
  error: "error",
  critical: "error",
}

export function formatPlayerLogTimestamp(value: Date | number = Date.now()) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return "00:00:00 00/00/0000"
  const parts = new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date)
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value || "00"
  return `${part("hour")}:${part("minute")}:${part("second")} ${part("day")}/${part("month")}/${part("year")}`
}

function redactLogText(value: unknown) {
  return String(value ?? "")
    .replace(/\bBearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(
      /\b(authorization|access[_-]?token|refresh[_-]?token|token|secret|password|credential|api[_-]?key|private.?key|nonce|pin)\b(\s*[:=]\s*)([^\s,;]+)/gi,
      "$1$2[REDACTED]",
    )
}

function logStorage() {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage
  } catch (error) {
    console.warn("Player logs could not access local storage.", error)
    return null
  }
}

function isBufferedLog(value: unknown): value is BufferedPlayerLog {
  if (typeof value !== "object" || value === null) return false
  const entry = value as Partial<BufferedPlayerLog>
  return (
    typeof entry.id === "string" &&
    ["debug", "info", "warn", "error"].includes(entry.level || "") &&
    typeof entry.source === "string" &&
    typeof entry.message === "string" &&
    typeof entry.createdAt === "string"
  )
}

function readLogBuffer(): BufferedPlayerLog[] | null {
  const storage = logStorage()
  if (!storage) return null
  let raw: string | null
  try {
    raw = storage.getItem(LOG_BUFFER_KEY)
  } catch (error) {
    console.warn("Player log buffer could not be read.", error)
    return null
  }
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    console.warn("Player log buffer was corrupted and has been cleared.", error)
    try {
      storage.removeItem(LOG_BUFFER_KEY)
    } catch (removeError) {
      console.warn("Corrupted Player log buffer could not be removed.", removeError)
      return null
    }
    return []
  }
  if (Array.isArray(parsed))
    return parsed.filter(isBufferedLog).slice(-MAX_BUFFERED_LOGS)
  try {
    storage.removeItem(LOG_BUFFER_KEY)
  } catch (error) {
    console.warn("Invalid Player log buffer could not be removed.", error)
    return null
  }
  return []
}

export function getBufferedPlayerLogs() {
  return readLogBuffer() ?? []
}

function bufferPlayerLog(
  level: PlayerLogLevel,
  source: string,
  message: string,
) {
  const storage = logStorage()
  if (!storage) return
  const buffered = readLogBuffer()
  if (!buffered) return
  const apiLevel =
    level === "warning" ? "warn" : level === "critical" ? "error" : level
  const entry: BufferedPlayerLog = {
    id: `${Date.now()}-${++logSequence}`,
    level: apiLevel,
    source: redactLogText(source).replace(/[\r\n]/g, " ").slice(0, 120),
    message: redactLogText(message).replace(/[\r\n]/g, " ").slice(0, 2_000),
    createdAt: new Date().toISOString(),
  }
  try {
    storage.setItem(
      LOG_BUFFER_KEY,
      JSON.stringify([...buffered, entry].slice(-MAX_BUFFERED_LOGS)),
    )
  } catch (error) {
    console.warn("Player log could not be buffered locally.", error)
  }
}

export function flushBufferedPlayerLogs(
  send: (entry: BufferedPlayerLog) => Promise<unknown>,
) {
  if (flushInProgress) return flushInProgress
  flushInProgress = (async () => {
    const storage = logStorage()
    if (!storage) return
    const buffered = readLogBuffer()
    if (!buffered) return
    for (const entry of buffered.slice(0, MAX_LOGS_PER_FLUSH)) {
      try {
        await send(entry)
      } catch (error) {
        console.warn("Player log upload deferred; the entry remains buffered.", error)
        break
      }
      const current = readLogBuffer()
      if (!current) break
      const remaining = current.filter(
        (queued) => queued.id !== entry.id,
      )
      try {
        storage.setItem(LOG_BUFFER_KEY, JSON.stringify(remaining))
      } catch (error) {
        console.warn("Uploaded Player log could not be removed from the local buffer.", error)
        break
      }
    }
  })().finally(() => {
    flushInProgress = null
  })
  return flushInProgress
}

export function formatPlayerLogLine(
  level: PlayerLogLevel,
  source: string,
  message: unknown,
  timestamp: Date | number = Date.now(),
) {
  const safeSource = redactLogText(source).replace(/[\r\n\]]/g, " ")
  return `${formatPlayerLogTimestamp(timestamp)} [${LEVEL_LABELS[level]}] [${safeSource}] ${redactLogText(message)}`
}

export function logPlayer(
  level: PlayerLogLevel,
  source: string,
  message: string,
  error?: unknown,
) {
  const errorName =
    error instanceof Error && error.name ? `${error.name}: ` : ""
  const errorMessage = error instanceof Error ? ` ${error.message}` : ""
  const line = formatPlayerLogLine(
    level,
    source,
    `${message}${error ? ` ${errorName}${errorMessage}` : ""}`,
  )
  const timestampEnd = line.indexOf(" [")
  const timestamp = line.slice(0, timestampEnd)
  const remainder = line.slice(timestampEnd + 1)
  const labelEnd = remainder.indexOf("]")
  const label = remainder.slice(0, labelEnd + 1)
  const rest = remainder.slice(labelEnd + 1)
  console[CONSOLE_METHODS[level]](
    `${timestamp} %c${label}%c${rest}`,
    `color: ${LEVEL_COLORS[level]};`,
    "color: inherit;",
  )
  bufferPlayerLog(
    level,
    source,
    `${message}${error ? ` ${errorName}${errorMessage}` : ""}`,
  )
}
