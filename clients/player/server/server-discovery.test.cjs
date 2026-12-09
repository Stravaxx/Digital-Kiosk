const assert = require("node:assert/strict")
const { test } = require("node:test")
const {
  applyDiscoveredServer,
  assertSecureServerUrl,
  getPairingTargets,
  initializePairingTickets,
  listDiscoveredServers,
  selectDiscoveredServer,
} = require("./server-discovery.mjs")

const service = (
  id,
  host,
  port = 4173,
  secureOrigin = "https://kiosk.example.com",
) => ({
  host,
  port,
  txt: {
    id,
    protocol: "digital-kiosk-central-v1",
    scheme: "http",
    secureOrigin,
  },
})

test("DNS-SD selection uses the advertised HTTPS origin and ignores duplicates", () => {
  const instanceId = "61b563b5-c768-4b24-8c48-72e49b4231c5"
  assert.deepEqual(
    selectDiscoveredServer([
      service(instanceId, "kiosk.local."),
      service(instanceId, "kiosk.local."),
      service("invalid", "other.local"),
    ]),
    {
      state: "found",
      server: {
        instanceId,
        serverUrl: "https://kiosk.example.com",
      },
    },
  )
})

test("DNS-SD selection rejects ambiguous and malformed service records", () => {
  const first = "61b563b5-c768-4b24-8c48-72e49b4231c5"
  const second = "f1b1f95b-6222-4e20-8c77-bc0c5e08f2c1"
  assert.equal(
    selectDiscoveredServer([
      service(first, "one.local"),
      service(second, "two.local"),
    ]).state,
    "ambiguous",
  )
  assert.equal(
    selectDiscoveredServer([
      { ...service(first, "one.local"), port: 0 },
      { ...service(second, "two.local"), txt: { protocol: "other" } },
      {
        ...service(first, "one.local", 4173, "http://kiosk.example.com"),
        txt: { ...service(first, "one.local").txt, scheme: "https" },
      },
    ]).state,
    "unavailable",
  )
})

test("DNS-SD discovery omits servers without a valid HTTPS origin", () => {
  const first = "61b563b5-c768-4b24-8c48-72e49b4231c5"
  const second = "f1b1f95b-6222-4e20-8c77-bc0c5e08f2c1"

  assert.deepEqual(
    listDiscoveredServers([
      service(first, "one.local", 4173, "https://one.example.com"),
      service(first, "one.local", 4173, "https://one.example.com"),
      service(second, "two.local", 443, "https://two.example.com"),
      service("f1b1f95b-6222-4e20-8c77-bc0c5e08f2c1", "three.local", 4173, ""),
      { ...service("invalid", "other.local"), txt: { protocol: "other" } },
    ]),
    [
      { instanceId: first, serverUrl: "https://one.example.com" },
      { instanceId: second, serverUrl: "https://two.example.com" },
    ],
  )
})

test("pairing targets include the configured server and every discovered server", () => {
  const discovered = [
    { instanceId: "first", serverUrl: "https://one.example.com" },
    { instanceId: "second", serverUrl: "https://two.example.com" },
    { instanceId: "duplicate", serverUrl: "https://one.example.com" },
  ]

  assert.deepEqual(
    getPairingTargets("http://127.0.0.1:4173", discovered, true),
    [
      { instanceId: null, serverUrl: "http://127.0.0.1:4173" },
      discovered[0],
      discovered[1],
    ],
  )
  assert.deepEqual(
    getPairingTargets("http://127.0.0.1:4173", discovered),
    [{ instanceId: null, serverUrl: "http://127.0.0.1:4173" }],
  )
})

test("central requests require HTTPS except for private local network endpoints", () => {
  assert.doesNotThrow(() => assertSecureServerUrl("https://kiosk.example.com"))
  assert.doesNotThrow(() => assertSecureServerUrl("http://127.0.0.1:4173"))
  assert.doesNotThrow(() =>
    assertSecureServerUrl("http://192.168.1.40:4173"),
  )
  assert.doesNotThrow(() =>
    assertSecureServerUrl("http://kiosk.local:4173"),
  )
  assert.throws(() => assertSecureServerUrl("http://kiosk.example.com"), {
    status: 426,
  })
})

test("pairing initializes every target and keeps tickets from reachable servers", async () => {
  const targets = [
    { instanceId: null, serverUrl: "http://127.0.0.1:4173" },
    { instanceId: "first", serverUrl: "http://one.local:4173" },
    { instanceId: "second", serverUrl: "http://two.local:4173" },
  ]
  const attempted = []
  const tickets = await initializePairingTickets(targets, async (target) => {
    attempted.push(target.serverUrl)
    if (target.instanceId === "first") throw new Error("server unavailable")
    return {
      ticketId: `ticket-${target.instanceId || "local"}`,
      pin: "12345678",
      nonce: "pairing-nonce",
      expiresAt: "2030-01-01T00:00:00.000Z",
    }
  })

  assert.deepEqual(attempted, targets.map((target) => target.serverUrl))
  assert.deepEqual(
    tickets.map(({ ticketId, serverUrl, serverInstanceId, state }) => ({
      ticketId,
      serverUrl,
      serverInstanceId,
      state,
    })),
    [
      {
        ticketId: "ticket-local",
        serverUrl: targets[0].serverUrl,
        serverInstanceId: null,
        state: "pending",
      },
      {
        ticketId: "ticket-second",
        serverUrl: targets[2].serverUrl,
        serverInstanceId: "second",
        state: "pending",
      },
    ],
  )
})

test("pairing surfaces an error when every target is unreachable", async () => {
  const failure = new Error("server unavailable")
  await assert.rejects(
    initializePairingTickets(
      [{ instanceId: "first", serverUrl: "http://one.local:4173" }],
      async () => {
        throw failure
      },
    ),
    (error) => error === failure,
  )
})

test("ambiguous discovery does not pick a server or discard credentials", async () => {
  const state = {
    serverUrl: "http://previous.local:4173",
    serverInstanceId: "61b563b5-c768-4b24-8c48-72e49b4231c5",
    discovery: "found",
    token: "existing-token",
    ticket: { state: "pending" },
    snapshot: { savedAt: "then" },
  }
  await applyDiscoveredServer(
    state,
    selectDiscoveredServer([
      service("61b563b5-c768-4b24-8c48-72e49b4231c5", "one.local"),
      service("f1b1f95b-6222-4e20-8c77-bc0c5e08f2c1", "two.local"),
    ]),
    async () => {},
  )
  assert.equal(state.serverUrl, "")
  assert.equal(state.discovery, "ambiguous")
  assert.equal(state.token, "existing-token")
  assert.deepEqual(state.ticket, { state: "pending" })
})

test("discovery auto-configures the endpoint and clears credentials only on instance change", async () => {
  const state = {
    serverUrl: "",
    serverInstanceId: null,
    token: "preserved-token",
    ticket: { state: "pending" },
    snapshot: { savedAt: "then" },
  }
  let writes = 0
  const persist = async () => {
    writes += 1
  }
  const firstInstance = "61b563b5-c768-4b24-8c48-72e49b4231c5"
  await applyDiscoveredServer(
    state,
    selectDiscoveredServer([service(firstInstance, "kiosk.local")]),
    persist,
  )
  assert.equal(state.serverUrl, "https://kiosk.example.com")
  assert.equal(state.token, "preserved-token")
  assert.equal(state.serverInstanceId, firstInstance)

  const secondInstance = "f1b1f95b-6222-4e20-8c77-bc0c5e08f2c1"
  await applyDiscoveredServer(
    state,
    selectDiscoveredServer([
      service(secondInstance, "other.local", 443, "https://other.example.com"),
    ]),
    persist,
  )
  assert.equal(state.serverUrl, "https://other.example.com")
  assert.equal(state.token, null)
  assert.equal(state.ticket, null)
  assert.equal(state.snapshot, null)
  assert.equal(writes, 2)
})

test("discovery loss clears the endpoint and restores the same instance without losing credentials", async () => {
  const instanceId = "61b563b5-c768-4b24-8c48-72e49b4231c5"
  const state = {
    serverUrl: "https://kiosk.example.com",
    serverInstanceId: instanceId,
    discovery: "found",
    token: "existing-token",
    ticket: { state: "pending" },
    snapshot: { savedAt: "then" },
  }
  let writes = 0
  const persist = async () => {
    writes += 1
  }

  await applyDiscoveredServer(state, selectDiscoveredServer([]), persist)
  assert.equal(state.serverUrl, "")
  assert.equal(state.serverInstanceId, instanceId)
  assert.equal(state.discovery, "unavailable")

  await applyDiscoveredServer(
    state,
    selectDiscoveredServer([service(instanceId, "kiosk.local")]),
    persist,
  )
  assert.equal(state.serverUrl, "https://kiosk.example.com")
  assert.equal(state.serverInstanceId, instanceId)
  assert.equal(state.discovery, "found")
  assert.equal(state.token, "existing-token")
  assert.deepEqual(state.ticket, { state: "pending" })
  assert.deepEqual(state.snapshot, { savedAt: "then" })
  assert.equal(writes, 2)
})
