const test = require("node:test")
const assert = require("node:assert/strict")
const path = require("node:path")
const adminPackage = require(path.join(__dirname, "../../../electron-builder.admin.json"))
const playerPackage = require(path.join(__dirname, "../../../electron-builder.player.json"))
const {
  appendLogOutputTail,
  formatLogLine,
  formatLogMessage,
  formatLogTimestamp,
  formatProcessExitDetails,
  normalizeLogLevel,
  parseLogLine,
  sanitizeLogDetails,
  sanitizeLogText,
} = require("../logging.cjs")

test("keeps bounded process output tails and formats exit diagnostics", () => {
  assert.equal(appendLogOutputTail("previous", " output"), "previous output")
  const truncated = appendLogOutputTail("x".repeat(8190), "abcd")
  assert.equal(truncated.length, 8192)
  assert.ok(truncated.endsWith("abcd"))
  assert.equal(
    formatProcessExitDetails({
      code: 1,
      signal: "SIGTERM",
      stdout: "backend starting\nlast stdout line\n",
      stderr: "Error: startup failed\n  at backend.mjs:10",
    }),
    "code=1; signal=SIGTERM; stdout=backend starting | last stdout line; stderr=Error: startup failed | at backend.mjs:10",
  )
  assert.doesNotMatch(
    formatLogLine({
      timestamp: 0,
      level: "error",
      source: "player.backend",
      message: formatProcessExitDetails({
        code: 1,
        stderr: "Backend failed: token=private-value",
      }),
    }),
    /private-value/,
  )
  assert.equal(
    formatLogMessage(
      parseLogLine(
        '{"msg":"Backend failed","requestId":"req-1","token":"private-value"}',
      ),
    ),
    'Backend failed {"requestId":"req-1","token":"[REDACTED]"}',
  )
})

test("includes the main process logging module in the Admin package", () => {
  assert.ok(adminPackage.files.includes("clients/Manager/logging.cjs"))
  assert.ok(playerPackage.files.includes("clients/Manager/logging.cjs"))
})

test("normalizes Pino levels to the application severity names", () => {
  assert.equal(normalizeLogLevel(30), "info")
  assert.equal(normalizeLogLevel(40), "warning")
  assert.equal(normalizeLogLevel(50), "error")
  assert.equal(normalizeLogLevel(60), "critical")
  assert.equal(normalizeLogLevel("debug"), "debug")
  assert.equal(normalizeLogLevel("WARN"), "warning")
  assert.equal(normalizeLogLevel("ERROR"), "error")
  assert.equal(normalizeLogLevel("CRITICAL"), "critical")
})

test("parses structured server logs and preserves plain text output", () => {
  assert.deepEqual(parseLogLine('{"time":0,"level":40,"msg":"slow request"}'), {
    timestamp: 0,
    level: "warning",
    source: "application",
    message: "slow request",
  })
  assert.equal(parseLogLine("compiler output", "error").level, "error")
  assert.deepEqual(
    parseLogLine(
      '{"time":0,"level":30,"source":"server.migrations","msg":"Migration completed"}',
      "info",
      "server.stdout",
    ),
    {
      timestamp: 0,
      level: "info",
      source: "server.migrations",
      message: "Migration completed",
    },
  )
  assert.equal(
    parseLogLine("[123:456:ERROR:gpu_init.cc:1] GPU failed", "debug").level,
    "error",
  )
  assert.equal(
    parseLogLine("[123:456:VERBOSE1:network.cc:1] trace", "error").level,
    "debug",
  )
})

test("preserves structured log context for detailed views", () => {
  assert.deepEqual(
    parseLogLine(
      '{"time":"2026-01-02T03:04:05.000Z","level":40,"source":"server.http","msg":"slow request","reqId":"req-42","method":"GET","statusCode":503,"responseTime":1250}',
    ),
    {
      timestamp: "2026-01-02T03:04:05.000Z",
      level: "warning",
      source: "server.http",
      message: "slow request",
      details: {
        reqId: "req-42",
        method: "GET",
        statusCode: 503,
        responseTime: 1250,
      },
    },
  )
})

test("formats full local timestamps and colorized severity records", () => {
  const time = formatLogTimestamp(new Date(2026, 0, 2, 3, 4, 5))
  assert.equal(time, "03:04:05 02/01/2026")
  assert.equal(formatLogTimestamp("invalid"), "00:00:00 00/00/0000")
  assert.equal(
    formatLogLine({
      timestamp: new Date(2026, 0, 2, 3, 4, 5),
      level: "info",
      source: "electron.lifecycle",
      message: "ready",
    }),
    "03:04:05 02/01/2026 [INFO] [electron.lifecycle] ready",
  )
  assert.match(
    formatLogLine(
      {
        timestamp: 0,
        level: "critical",
        source: "server.migrations",
        message: "failed",
      },
      true,
    ),
    /\u001b\[38;5;88m\[CRITICAL\]\u001b\[0m \[server\.migrations\] failed/,
  )
  assert.match(
    formatLogLine({ timestamp: 0, level: "error", message: "failed" }, true),
    /\u001b\[31m\[ERROR\]\u001b\[0m/,
  )
})

test("redacts credential values from messages and nested log details", () => {
  assert.equal(
    sanitizeLogText(
      '{"access_token":"private","password": "secret"} Bearer credential',
    ),
    '{"access_token":"[REDACTED]","password": "[REDACTED]"} Bearer [REDACTED]',
  )
  assert.deepEqual(
    sanitizeLogDetails({
      command: "node",
      token: "private",
      nested: { apiKey: "secret", message: "password=hunter2" },
    }),
    {
      command: "node",
      token: "[REDACTED]",
      nested: { apiKey: "[REDACTED]", message: "password=[REDACTED]" },
    },
  )
})
