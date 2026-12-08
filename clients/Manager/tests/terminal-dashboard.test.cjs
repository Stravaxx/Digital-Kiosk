const test = require("node:test")
const assert = require("node:assert/strict")
const {
  formatBytes,
  renderDashboard,
} = require("../../../scripts/terminal-dashboard.cjs")

test("formats bytes into readable units", () => {
  assert.equal(formatBytes(0), "0 B")
  assert.equal(formatBytes(1024), "1.0 KB")
  assert.equal(formatBytes(undefined), "n/d")
})

test("renders server status, connected users, screens and recent logs", () => {
  const output = renderDashboard(
    {
      host: "127.0.0.1",
      port: 4173,
      pid: 1234,
      online: true,
      fleet: { online: 2, total: 5 },
      users: [{ username: "alice", displayName: "Alice Martin", role: "admin" }],
      systemUsage: {
        process: { rssBytes: 1024, heapUsedBytes: 512 },
        host: { loadAverage: [0.1, 0.2, 0.3] },
      },
      logs: [
        {
          time: "10:11:12",
          level: "info",
          source: "server",
          message: "Ready",
        },
      ],
    },
    { width: 80, height: 20 },
  )

  assert.match(output, /EN LIGNE/)
  assert.match(output, /Alice Martin/)
  assert.match(output, /écrans en ligne 2\/5/)
  assert.match(output, /Ready/)
})

test("sanitizes control characters to prevent terminal layout injection", () => {
  const output = renderDashboard(
    {
      host: "localhost",
      port: 4173,
      logs: [
        {
          time: "10:00:00",
          level: "info",
          source: "api",
          message: "line1\nline2\u001b[2J",
        },
      ],
    },
    { width: 48, height: 12 },
  )
  assert.doesNotMatch(output, /line1\nline2/)
  assert.doesNotMatch(output, /line2\u001b\[2J/)
})
