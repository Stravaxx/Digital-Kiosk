const assert = require("node:assert/strict")
const http = require("node:http")
const { test } = require("node:test")
const {
  fetchDesktopMonitoring,
  validateLocalAdminUrl,
} = require("../monitoring-api.cjs")

test("desktop monitor URL only allows loopback HTTP(S) origins", () => {
  assert.equal(
    validateLocalAdminUrl("http://127.0.0.1:4173/"),
    "http://127.0.0.1:4173",
  )
  assert.equal(
    validateLocalAdminUrl("https://[::1]:4173/admin"),
    "https://[::1]:4173",
  )
  assert.throws(
    () => validateLocalAdminUrl("https://attacker.example"),
    /serveur local/,
  )
  assert.throws(
    () => validateLocalAdminUrl("http://user:password@127.0.0.1:4173"),
    /serveur local/,
  )
})

test("desktop monitoring requests are fixed, read-only and keep the token in main", async () => {
  const seen = []
  const server = http.createServer((request, response) => {
    seen.push({
      method: request.method,
      path: request.url,
      authorization: request.headers.authorization,
    })
    response.writeHead(200, { "Content-Type": "application/json" })
    response.end(JSON.stringify({ route: request.url }))
  })
  server.listen(0, "127.0.0.1")
  await new Promise((resolve, reject) => {
    server.once("listening", resolve)
    server.once("error", reject)
  })

  try {
    const address = server.address()
    const token = "short-lived-monitor-token-not-for-renderer"
    const result = await fetchDesktopMonitoring(
      `http://127.0.0.1:${address.port}`,
      token,
    )
    assert.deepEqual(Object.keys(result).sort(), [
      "connectedClients",
      "fleet",
      "systemUsage",
    ])
    assert.equal(result.fleet.status, 200)
    assert.equal(result.fleet.body.route, "/api/monitoring/fleet")
    assert.deepEqual(
      seen.map(({ method, path }) => [method, path]).sort(),
      [
        ["GET", "/api/monitoring/connected-clients"],
        ["GET", "/api/monitoring/fleet"],
        ["GET", "/api/monitoring/system-usage"],
      ].sort(),
    )
    assert.ok(seen.every((request) => request.method === "GET"))
    assert.ok(
      seen.every(
        (request) => request.authorization === `DesktopMonitor ${token}`,
      ),
    )
    assert.equal(JSON.stringify(result).includes(token), false)
  } finally {
    const closed = new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    )
    await closed
  }
})
