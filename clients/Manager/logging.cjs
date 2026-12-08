const LEVELS = {
  10: "debug",
  20: "debug",
  30: "info",
  40: "warning",
  50: "error",
  60: "critical",
}

const LEVEL_LABELS = {
  debug: "DEBUG",
  info: "INFO",
  warning: "WARN",
  error: "ERROR",
  critical: "CRITICAL",
}

const LEVEL_COLORS = {
  debug: "\u001b[34m",
  info: "\u001b[37m",
  warning: "\u001b[33m",
  error: "\u001b[31m",
  critical: "\u001b[38;5;88m",
  success: "\u001b[32m",
}

const SENSITIVE_KEY =
  /^(?:access[_-]?token|refresh[_-]?token|token|secret|password|authorization|api[_-]?key)$/i

function normalizeLogLevel(level, fallback = "info") {
  if (typeof level === "number") return LEVELS[level] || fallback
  const normalized = String(level || "").toLowerCase()
  if (normalized === "trace") return "debug"
  if (normalized === "warn") return "warning"
  if (normalized === "ERROR") return "error"
  if (normalized === "fatal") return "critical"
  if (normalized === "CRITICAL") return "critical"
  return Object.hasOwn(LEVEL_COLORS, normalized) ? normalized : fallback
}

function sanitizeLogText(value) {
  return String(value ?? "")
    .replace(/\bBearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(
      /(["']?(?:access[_-]?token|refresh[_-]?token|token|secret|password|authorization|api[_-]?key)["']?\s*:\s*)("[^"]*"|'[^']*'|[^,\s}]+)/gi,
      '$1"[REDACTED]"',
    )
    .replace(
      /((?:access[_-]?token|refresh[_-]?token|token|secret|password|authorization|api[_-]?key)\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1[REDACTED]",
    )
}

function sanitizeLogDetails(value) {
  if (Array.isArray(value)) return value.map(sanitizeLogDetails)
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        SENSITIVE_KEY.test(key) ? "[REDACTED]" : sanitizeLogDetails(item),
      ]),
    )
  }
  return typeof value === "string" ? sanitizeLogText(value) : value
}

function formatLogTimestamp(value = Date.now()) {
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
  const part = (type) => parts.find((item) => item.type === type)?.value || "00"
  return `${part("hour")}:${part("minute")}:${part("second")} ${part("day")}/${part("month")}/${part("year")}`
}

function parseLogLine(
  line,
  fallbackLevel = "info",
  fallbackSource = "application",
) {
  try {
    const parsed = JSON.parse(line)
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const {
        time,
        timestamp,
        level,
        source,
        msg,
        message,
        ...details
      } = parsed
      const logDetails = Object.keys(details).length > 0 ? details : undefined
      return {
        timestamp: time ?? timestamp ?? Date.now(),
        level: normalizeLogLevel(level, fallbackLevel),
        source:
          typeof source === "string" && source.trim()
            ? source.trim()
            : fallbackSource,
        message: String(msg ?? message ?? line),
        ...(logDetails ? { details: logDetails } : {}),
      }
    }
  } catch {
    // Non-JSON output is still retained as a plain-text log entry.
  }
  const browserLevel = line.match(/\b(VERBOSE\d*|INFO|WARNING|ERROR|FATAL)\s*:/i)
  const inferredLevel = browserLevel
    ? {
        VERBOSE: "debug",
        INFO: "info",
        WARNING: "warning",
        ERROR: "error",
        FATAL: "critical",
      }[browserLevel[1].replace(/\d+$/, "").toUpperCase()]
    : fallbackLevel
  return {
    timestamp: Date.now(),
    level: normalizeLogLevel(inferredLevel, fallbackLevel),
    source: fallbackSource,
    message: line,
  }
}

function formatLogLine(record, color = false) {
  const level = normalizeLogLevel(record.level)
  const label = LEVEL_LABELS[level]
  const source = sanitizeLogText(record.source || "application").replace(
    /[\r\n\]]/g,
    " ",
  )
  const colorPrefix = color ? LEVEL_COLORS[level] || "" : ""
  const reset = colorPrefix ? "\u001b[0m" : ""
  const severity = `${colorPrefix}[${label}]${reset}`
  return `${formatLogTimestamp(record.timestamp)} ${severity} [${source}] ${sanitizeLogText(record.message)}`
}

module.exports = {
  formatLogLine,
  formatLogTimestamp,
  normalizeLogLevel,
  parseLogLine,
  sanitizeLogDetails,
  sanitizeLogText,
}
