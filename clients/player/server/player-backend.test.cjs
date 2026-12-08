const assert = require("node:assert/strict")
const { constants, generateKeyPairSync, verify } = require("node:crypto")
const { createServer, request: httpRequest } = require("node:http")
const { spawn } = require("node:child_process")
const { mkdtemp, rm, stat, writeFile } = require("node:fs/promises")
const { once } = require("node:events")
const { tmpdir } = require("node:os")
const path = require("node:path")
const { test } = require("node:test")
const {
  getPlayerDevAllowedOrigins,
} = require("../../../scripts/player-dev-origins.cjs")
const {
  resolvePlayerRequestOrigin,
} = require("../../../clients/Manager/player-origin.cjs")

const backendPath = path.join(__dirname, "player-backend.mjs")
const allowedOrigin = "http://127.0.0.1:4173"

test("Player dev allows loopback and private/shared LAN web origins by default", () => {
  const origins = getPlayerDevAllowedOrigins({
    environment: { PLAYER_BACKEND_PORT: "4175" },
    webPort: "8449",
    interfaces: {
      en0: [
        {
          address: "10.15.103.148",
          family: "IPv4",
          internal: false,
        },
        {
          address: "192.168.1.25",
          family: "IPv4",
          internal: false,
        },
        {
          address: "100.124.46.106",
          family: "IPv4",
          internal: false,
        },
        {
          address: "203.0.113.25",
          family: "IPv4",
          internal: false,
        },
        {
          address: "2001:db8::1",
          family: "IPv6",
          internal: false,
        },
      ],
      lo0: [
        {
          address: "127.0.0.1",
          family: "IPv4",
          internal: true,
        },
      ],
    },
  }).split(",")

  assert.deepEqual(origins, [
    "http://127.0.0.1:8449",
    "http://localhost:8449",
    "http://10.15.103.148:8449",
    "http://192.168.1.25:8449",
    "http://100.124.46.106:8449",
    "http://127.0.0.1:4175",
    "http://localhost:4175",
  ])
})

test("explicit Player dev origins override automatic LAN origins", () => {
  const origins = getPlayerDevAllowedOrigins({
    environment: {
      PLAYER_BACKEND_ALLOWED_ORIGINS: "https://player.example",
      PLAYER_BACKEND_PORT: "4175",
    },
    interfaces: {
      en0: [
        {
          address: "192.168.1.25",
          family: "IPv4",
          internal: false,
        },
      ],
    },
  }).split(",")

  assert.deepEqual(origins, [
    "https://player.example",
    "http://127.0.0.1:4175",
    "http://localhost:4175",
  ])
})

function getWithHeaders(url, headers) {
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, { headers }, (response) => {
      response.resume()
      response.once("end", () => resolve(response))
    })
    request.once("error", reject)
    request.end()
  })
}

test("Electron proxy infers only an allowed same-origin Player request", () => {
  const allowedOrigins = new Set([allowedOrigin, "http://localhost:4173"])
  assert.equal(
    resolvePlayerRequestOrigin(
      { host: "127.0.0.1:4173", "sec-fetch-site": "same-origin" },
      allowedOrigins,
    ),
    allowedOrigin,
  )
  assert.equal(
    resolvePlayerRequestOrigin(
      { host: "localhost:4173", "sec-fetch-site": "same-origin" },
      allowedOrigins,
    ),
    "http://localhost:4173",
  )
  assert.equal(
    resolvePlayerRequestOrigin(
      { host: "attacker.example:4173", "sec-fetch-site": "same-origin" },
      allowedOrigins,
    ),
    undefined,
  )
  assert.equal(
    resolvePlayerRequestOrigin(
      { host: "127.0.0.1:4173", "sec-fetch-site": "cross-site" },
      allowedOrigins,
    ),
    undefined,
  )
})

test("local Player API scopes CORS and serves the configured Player dist", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "dk-player-backend-test-"))
  const staticDir = await mkdtemp(path.join(tmpdir(), "dk-player-static-test-"))
  await writeFile(
    path.join(staticDir, "index.html"),
    "<main>packaged player</main>",
  )
  const backend = spawn(process.execPath, [backendPath], {
    env: {
      ...process.env,
      PLAYER_BACKEND_HOST: "127.0.0.1",
      PLAYER_BACKEND_PORT: "0",
      PLAYER_DISPLAY_PORT: "0",
      PLAYER_BACKEND_ALLOWED_ORIGINS: [
        allowedOrigin,
        "http://localhost:4173",
      ].join(","),
      PLAYER_DATA_DIR: dataDir,
      PLAYER_DIST_DIR: staticDir,
      DIGITAL_KIOSK_SERVER_URL: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  })
  let output = ""
  let backendPort
  backend.stdout.on("data", (chunk) => {
    output += chunk.toString()
    const match = output.match(/PLAYER_BACKEND_READY:(\d+)/)
    if (match) backendPort ??= Number(match[1])
  })
  backend.stderr.on("data", (chunk) => {
    output += chunk.toString()
  })

  await t.test(
    "network display stays host-scoped and token renewal survives outages",
    async () => {
      const dataDir = await mkdtemp(
        path.join(tmpdir(), "dk-player-display-test-"),
      )
      const staticDir = await mkdtemp(
        path.join(tmpdir(), "dk-player-display-static-"),
      )
      await writeFile(
        path.join(staticDir, "index.html"),
        "<main>display</main>",
      )
      let publicKey
      let deviceId
      let currentToken = "initial-device-token"
      let authorized = true
      let renewalFailures = 1
      let renewalChallengeError = null
      let renewalCalls = 0
      let pairInitCalls = 0
      const pairPlatforms = []
      let pairStatusCalls = 0
      let pairingState = "approved"
      let snapshotFailureStatus = 0
      let calendarMeetings = []
      const receivedLogs = []
      let receivedHeartbeat
      const receivedCommandAcks = []
      const pairTicket = {
        ticketId: "8ab3b47e-f818-4f24-a470-365f6b24ed43",
        pin: "12345678",
        nonce: "pairing-nonce-test-1234567890",
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      }
      const renewalChallenge = {
        challengeId: "c90e5bf0-0ac8-4e6a-a8bc-2498e3c36a4f",
        nonce: "renewal-nonce-test-1234567890",
        screenId: "screen-instance-a",
      }
      const central = createServer(async (request, response) => {
        const chunks = []
        for await (const chunk of request) chunks.push(chunk)
        const body = chunks.length
          ? JSON.parse(Buffer.concat(chunks).toString("utf8"))
          : {}
        const token = request.headers.authorization?.replace(/^Device /, "")
        const send = (status, data) => {
          response.writeHead(status, { "Content-Type": "application/json" })
          response.end(JSON.stringify(data))
        }
        if (request.url === "/api/logs") {
          if (token !== currentToken || !authorized)
            return send(401, { error: { message: "device revoked" } })
          receivedLogs.push(body)
          return send(201, { data: { record: body } })
        }
        if (request.url === "/api/player/pair/init") {
          pairInitCalls += 1
          publicKey = body.publicKey
          deviceId = body.deviceId
          pairPlatforms.push(body.platform)
          return send(201, {
            data:
              pairInitCalls === 1
                ? {
                    ...pairTicket,
                    expiresAt: new Date(Date.now() - 1000).toISOString(),
                  }
                : pairTicket,
          })
        }
        if (request.url.startsWith("/api/player/pair/status")) {
          pairStatusCalls += 1
          const status = pairInitCalls === 1 ? "expired" : pairingState
          return send(200, { data: { ticket: { state: status } } })
        }
        if (request.url === "/api/player/pair/claim") {
          const valid = verify(
            "sha256",
            Buffer.from(
              `${pairTicket.ticketId}.${pairTicket.nonce}.${deviceId}`,
            ),
            {
              key: publicKey,
              padding: constants.RSA_PKCS1_PSS_PADDING,
              saltLength: 32,
            },
            Buffer.from(body.proof, "base64"),
          )
          assert.equal(valid, true)
          return send(201, { data: { deviceToken: currentToken } })
        }
        if (request.url === "/api/player/renew-challenge") {
          if (renewalChallengeError)
            return send(renewalChallengeError.status, {
              error: renewalChallengeError,
            })
          if (token !== currentToken || !authorized)
            return send(401, { error: { message: "device revoked" } })
          return send(201, {
            data: {
              ...renewalChallenge,
              deviceId,
              expiresAt: pairTicket.expiresAt,
            },
          })
        }
        if (request.url === "/api/player/rotate-token") {
          if (token !== currentToken || !authorized)
            return send(401, { error: { message: "device revoked" } })
          renewalCalls += 1
          if (renewalFailures > 0) {
            renewalFailures -= 1
            return send(503, { error: { message: "temporarily unavailable" } })
          }
          const message = `${renewalChallenge.challengeId}.${renewalChallenge.nonce}.${deviceId}.${renewalChallenge.screenId}`
          const valid =
            verify(
              "sha256",
              Buffer.from(message),
              {
                key: publicKey,
                padding: constants.RSA_PKCS1_PSS_PADDING,
                saltLength: 32,
              },
              Buffer.from(body.proof, "base64"),
            ) ||
            verify(
              "sha256",
              Buffer.from(message),
              publicKey,
              Buffer.from(body.proof, "base64"),
            )
          assert.equal(valid, true)
          currentToken = "replacement-device-token"
          return send(201, { data: { deviceToken: currentToken } })
        }
        if (request.url === "/api/player/authorize") {
          if (token !== currentToken || !authorized)
            return send(401, { error: { message: "device revoked" } })
          return send(200, {
            data: {
              authorized: true,
              deviceId,
              screenId: renewalChallenge.screenId,
              instanceId: "instance-a",
            },
          })
        }
        if (request.url === "/api/player/heartbeat") {
          if (token !== currentToken || !authorized)
            return send(401, { error: { message: "device revoked" } })
          receivedHeartbeat = body
          return send(200, {
            data: {
              accepted: true,
              layoutRevision: "layout-a:2",
              calendarRevision: "calendar-revision-2",
            },
          })
        }
        if (request.url === "/api/player/command-ack") {
          if (token !== currentToken || !authorized)
            return send(401, { error: { message: "device revoked" } })
          receivedCommandAcks.push(body)
          return send(200, { data: { acknowledged: true } })
        }
        if (request.url === "/api/player/bootstrap") {
          if (token !== currentToken || !authorized)
            return send(401, { error: { message: "device revoked" } })
          if (snapshotFailureStatus)
            return send(snapshotFailureStatus, {
              error: { message: "temporarily unavailable" },
            })
          return send(200, {
            data: {
              screen: {
                id: renewalChallenge.screenId,
                instanceId: "instance-a",
              },
              layout: { id: "layout-a", data: { widgets: [] } },
              contentReplacement: null,
              broadcast: {},
            },
          })
        }
        if (request.url === "/api/player/context") {
          if (token !== currentToken || !authorized)
            return send(401, { error: { message: "device revoked" } })
          if (snapshotFailureStatus)
            return send(snapshotFailureStatus, {
              error: { message: "temporarily unavailable" },
            })
          return send(200, {
            data: {
              instanceId: "instance-a",
              rooms: [],
              meetings: calendarMeetings,
            },
          })
        }
        return send(404, { error: { message: "not found" } })
      })
      await new Promise((resolve) => central.listen(0, "127.0.0.1", resolve))
      const centralPort = central.address().port
      const backend = spawn(process.execPath, [backendPath], {
        env: {
          ...process.env,
          PLAYER_BACKEND_HOST: "127.0.0.1",
          PLAYER_BACKEND_PORT: "0",
          PLAYER_BACKEND_ALLOWED_ORIGINS: allowedOrigin,
          PLAYER_DISPLAY_HOST: "127.0.0.1",
          PLAYER_DISPLAY_PORT: "0",
          PLAYER_DATA_DIR: dataDir,
          PLAYER_DIST_DIR: staticDir,
          PLAYER_PLATFORM: "web",
          DIGITAL_KIOSK_SERVER_URL: `http://127.0.0.1:${centralPort}`,
        },
        stdio: ["ignore", "pipe", "pipe"],
      })
      let output = ""
      let backendPort
      let displayPort
      const ready = new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () =>
            reject(new Error(`Player backend startup timed out: ${output}`)),
          10_000,
        )
        const consume = (chunk) => {
          output += chunk.toString()
          const backendMatch = output.match(/PLAYER_BACKEND_READY:(\d+)/)
          const displayMatch = output.match(/PLAYER_DISPLAY_READY:(\d+)/)
          if (backendMatch) backendPort ??= Number(backendMatch[1])
          if (displayMatch) displayPort ??= Number(displayMatch[1])
          if (backendPort && displayPort) {
            clearTimeout(timeout)
            resolve()
          }
        }
        backend.stdout.on("data", consume)
        backend.stderr.on("data", consume)
        backend.once("error", reject)
        backend.once("exit", (code) => {
          clearTimeout(timeout)
          reject(new Error(`Player backend exited (${code}): ${output}`))
        })
      })

      try {
        await ready
        const apiUrl = `http://127.0.0.1:${backendPort}/player-api`
        const displayUrl = `http://127.0.0.1:${displayPort}`
        const pairing = await fetch(`${apiUrl}/pair/start`, {
          method: "POST",
          headers: { Origin: allowedOrigin },
        })
        assert.equal(pairing.status, 200)
        if (process.platform !== "win32") {
          assert.equal((await stat(dataDir)).mode & 0o777, 0o700)
          assert.equal(
            (await stat(path.join(dataDir, "state.json"))).mode & 0o777,
            0o600,
          )
        }
        const renewedPairing = await fetch(`${apiUrl}/pair/status`, {
          headers: { Origin: allowedOrigin },
        })
        assert.equal(renewedPairing.status, 200)
        assert.equal((await renewedPairing.json()).paired, false)
        assert.equal(pairInitCalls, 2)

        const paired = await fetch(`${apiUrl}/pair/status`, {
          headers: { Origin: allowedOrigin },
        })
        assert.equal((await paired.json()).paired, true)

        const heartbeat = await fetch(`${apiUrl}/heartbeat`, {
          method: "POST",
          headers: {
            Origin: allowedOrigin,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            currentLayoutRevision: "layout-a:1",
            currentCalendarRevision: "calendar-revision-1",
            telemetry: { online: true, viewport: "1280x720" },
          }),
        })
        assert.equal(heartbeat.status, 200)
        assert.deepEqual(await heartbeat.json(), {
          accepted: true,
          layoutRevision: "layout-a:2",
          calendarRevision: "calendar-revision-2",
        })
        assert.deepEqual(receivedHeartbeat, {
          deviceId,
          status: "online",
          playerVersion: "2.0.0",
          currentLayoutRevision: "layout-a:1",
          currentCalendarRevision: "calendar-revision-1",
          metrics: { viewportWidth: 1280, viewportHeight: 720 },
        })

        const logResponse = await fetch(`${apiUrl}/logs`, {
          method: "POST",
          headers: {
            Origin: allowedOrigin,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            level: "error",
            source: "player.startup",
            message: "Snapshot loading failed",
            context: { client: "player" },
          }),
        })
        assert.equal(logResponse.status, 201)
        assert.deepEqual(receivedLogs, [
          {
            level: "error",
            source: "player.startup",
            message: "Snapshot loading failed",
            context: { client: "player" },
          },
        ])

        const displayRoot = await fetch(displayUrl, { redirect: "manual" })
        assert.equal(displayRoot.status, 302)
        assert.equal(displayRoot.headers.get("location"), "/display")
        const displayPage = await fetch(`${displayUrl}/display`)
        assert.equal(displayPage.status, 200)
        assert.equal(await displayPage.text(), "<main>display</main>")
        const displayLogResponse = await fetch(
          `${displayUrl}/display-api/logs`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              level: "warn",
              source: "player.display",
              message: "Network display log",
              context: { client: "player" },
            }),
          },
        )
        assert.equal(displayLogResponse.status, 201)
        assert.deepEqual(await displayLogResponse.json(), { accepted: true })
        assert.equal(receivedLogs.at(-1).message, "Network display log")
        const displayHeartbeat = await fetch(
          `${displayUrl}/display-api/heartbeat`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              currentLayoutRevision: "layout-a:1",
              currentCalendarRevision: "calendar-revision-1",
              telemetry: { online: true, viewport: "1280x720" },
            }),
          },
        )
        assert.equal(displayHeartbeat.status, 200)
        assert.deepEqual(await displayHeartbeat.json(), {
          accepted: true,
          layoutRevision: "layout-a:2",
          calendarRevision: "calendar-revision-2",
        })
        assert.deepEqual(receivedHeartbeat.metrics, {
          viewportWidth: 1280,
          viewportHeight: 720,
        })
        const displayCommandAck = await fetch(
          `${displayUrl}/display-api/command-ack`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              commandId: "display-command-1",
              success: true,
            }),
          },
        )
        assert.equal(displayCommandAck.status, 200)
        assert.deepEqual(receivedCommandAcks, [
          { commandId: "display-command-1", success: true },
        ])
        const sameInstance = await fetch(
          `${displayUrl}/display-api/runtime?instanceId=instance-a`,
        )
        assert.equal(sameInstance.status, 200)
        const displaySnapshot = await sameInstance.json()
        assert.equal(displaySnapshot.bootstrap.screen.id, "screen-instance-a")
        assert.equal(displaySnapshot.context.instanceId, "instance-a")
        assert.equal(
          JSON.stringify(displaySnapshot).includes(currentToken),
          false,
        )

        calendarMeetings = [
          {
            id: "meeting-added-midday",
            name: "Rendez-vous ajouté aujourd’hui",
            data: {
              startsAt: "2026-10-17T11:00:00.000Z",
              endsAt: "2026-10-17T12:00:00.000Z",
              status: "scheduled",
            },
          },
        ]
        const synchronizedSnapshot = await fetch(`${apiUrl}/runtime`, {
          headers: { Origin: allowedOrigin },
        })
        assert.equal(synchronizedSnapshot.status, 200)
        const updatedSnapshot = await synchronizedSnapshot.json()
        assert.equal(updatedSnapshot.offline, false)
        assert.equal(
          updatedSnapshot.context.meetings[0].id,
          "meeting-added-midday",
        )

        snapshotFailureStatus = 503
        const cachedDisplaySnapshot = await fetch(
          `${displayUrl}/display-api/runtime`,
        )
        assert.equal(cachedDisplaySnapshot.status, 200)
        const offlineSnapshot = await cachedDisplaySnapshot.json()
        assert.equal(offlineSnapshot.offline, true)
        assert.equal(offlineSnapshot.bootstrap.layout.id, "layout-a")
        assert.equal(
          offlineSnapshot.context.meetings[0].id,
          "meeting-added-midday",
        )
        const statusDuringOutage = await fetch(`${apiUrl}/status`, {
          headers: { Origin: allowedOrigin },
        })
        assert.equal((await statusDuringOutage.json()).paired, true)
        snapshotFailureStatus = 0

        const crossInstanceRequest = await fetch(
          `${displayUrl}/display-api/runtime?instanceId=instance-b`,
        )
        assert.equal(crossInstanceRequest.status, 200)
        const crossInstanceSnapshot = await crossInstanceRequest.json()
        assert.equal(
          crossInstanceSnapshot.bootstrap.screen.id,
          "screen-instance-a",
        )
        assert.equal(crossInstanceSnapshot.context.instanceId, "instance-a")
        assert.equal(
          JSON.stringify(crossInstanceSnapshot).includes(currentToken),
          false,
        )

        const failedRenewal = await fetch(`${apiUrl}/rotate-token`, {
          method: "POST",
          headers: {
            Origin: allowedOrigin,
            "Content-Type": "application/json",
          },
          body: "{}",
        })
        assert.equal(failedRenewal.status, 503)
        const statusAfterOutage = await fetch(`${apiUrl}/status`, {
          headers: { Origin: allowedOrigin },
        })
        assert.equal((await statusAfterOutage.json()).paired, true)

        const successfulRenewal = await fetch(
          `${displayUrl}/display-api/rotate-token`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: "{}",
          },
        )
        assert.equal(successfulRenewal.status, 200)
        assert.equal((await successfulRenewal.json()).renewed, true)
        assert.equal(renewalCalls, 2)
        const afterRenewal = await fetch(`${displayUrl}/display-api/runtime`)
        assert.equal(afterRenewal.status, 200)

        renewalChallengeError = {
          status: 409,
          code: "DEVICE_KEY_UNAVAILABLE",
          message: "A new pairing is required.",
        }
        const pairingRequiredRenewal = await fetch(`${apiUrl}/rotate-token`, {
          method: "POST",
          headers: {
            Origin: allowedOrigin,
            "Content-Type": "application/json",
          },
          body: "{}",
        })
        assert.equal(pairingRequiredRenewal.status, 409)
        assert.equal(
          (await pairingRequiredRenewal.json()).error.code,
          "DEVICE_KEY_UNAVAILABLE",
        )
        const statusRequiringPairing = await fetch(`${apiUrl}/status`, {
          headers: { Origin: allowedOrigin },
        })
        assert.equal((await statusRequiringPairing.json()).paired, false)
        const rePairing = await fetch(`${apiUrl}/pair/start`, {
          method: "POST",
          headers: { Origin: allowedOrigin },
        })
        assert.equal(rePairing.status, 200)

        authorized = false
        const revokedHost = await fetch(`${displayUrl}/display-api/runtime`)
        assert.equal(revokedHost.status, 401)
        const statusAfterRevocation = await fetch(`${apiUrl}/status`, {
          headers: { Origin: allowedOrigin },
        })
        assert.equal((await statusAfterRevocation.json()).paired, false)
        const displayAfterRevocation = await fetch(
          `${displayUrl}/display-api/runtime`,
        )
        assert.equal(displayAfterRevocation.status, 401)

        pairingState = "rejected"
        const reset = await fetch(`${apiUrl}/reset`, {
          method: "POST",
          headers: { Origin: allowedOrigin },
        })
        assert.equal(reset.status, 200)
        const newPairing = await fetch(`${apiUrl}/pair/start`, {
          method: "POST",
          headers: { Origin: allowedOrigin },
        })
        assert.equal(newPairing.status, 200)
        const rejectedPairing = await fetch(`${apiUrl}/pair/status`, {
          headers: { Origin: allowedOrigin },
        })
        assert.equal((await rejectedPairing.json()).ticket.state, "rejected")
        assert.equal(pairInitCalls, 4)
        assert.equal(pairStatusCalls, 3)
        assert.deepEqual(pairPlatforms, ["web", "web", "web", "web"])
        const stillRejected = await fetch(`${apiUrl}/pair/status`, {
          headers: { Origin: allowedOrigin },
        })
        assert.equal((await stillRejected.json()).ticket.state, "rejected")
        assert.equal(pairInitCalls, 4)
        assert.equal(pairStatusCalls, 3)
      } finally {
        if (backend.exitCode === null) {
          const exited = once(backend, "exit")
          backend.kill("SIGTERM")
          await exited
        }
        await new Promise((resolve, reject) =>
          central.close((error) => (error ? reject(error) : resolve())),
        )
        await rm(dataDir, { recursive: true, force: true })
        await rm(staticDir, { recursive: true, force: true })
      }
    },
  )
  try {
    const port = await new Promise((resolve, reject) => {
      if (backendPort) {
        resolve(backendPort)
        return
      }
      if (backend.exitCode !== null) {
        reject(
          new Error(`Player backend exited (${backend.exitCode}): ${output}`),
        )
        return
      }
      const timeout = setTimeout(
        () => reject(new Error(`Player backend startup timed out: ${output}`)),
        10_000,
      )
      let startupOutput = output
      backend.stdout.on("data", (chunk) => {
        startupOutput += chunk.toString()
        const match = startupOutput.match(/PLAYER_BACKEND_READY:(\d+)/)
        if (!match) return
        clearTimeout(timeout)
        resolve(Number(match[1]))
      })
      backend.once("error", reject)
      backend.once("exit", (code) => {
        clearTimeout(timeout)
        reject(new Error(`Player backend exited (${code}): ${output}`))
      })
    })
    const url = `http://127.0.0.1:${port}/player-api/status`
    const allowed = await fetch(url, {
      headers: { Origin: allowedOrigin },
    })
    assert.equal(allowed.status, 200)
    assert.equal(
      allowed.headers.get("access-control-allow-origin"),
      allowedOrigin,
    )
    assert.equal(allowed.headers.get("vary"), "Origin")
    const startupStatus = await allowed.json()
    assert.equal(startupStatus.configured, false)
    assert.ok(["searching", "unavailable"].includes(startupStatus.discovery))
    const realtimeTicket = await fetch(
      `http://127.0.0.1:${port}/player-api/ws-ticket`,
      {
        method: "POST",
        headers: {
          Origin: allowedOrigin,
          "Content-Type": "application/json",
        },
        body: "{}",
      },
    )
    assert.equal(realtimeTicket.status, 401)

    const localhostAllowed = await fetch(url, {
      headers: { Origin: "http://localhost:4173" },
    })
    assert.equal(localhostAllowed.status, 200)
    assert.equal(
      localhostAllowed.headers.get("access-control-allow-origin"),
      "http://localhost:4173",
    )

    const manualServerConfiguration = await fetch(
      `http://127.0.0.1:${port}/player-api/server`,
      {
        method: "POST",
        headers: {
          Origin: allowedOrigin,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ serverUrl: "http://192.168.1.40:4173/" }),
      },
    )
    assert.equal(manualServerConfiguration.status, 404)

    const playerPage = await fetch(`http://127.0.0.1:${port}/`, {
      headers: { Origin: allowedOrigin },
    })
    assert.equal(playerPage.status, 200)
    assert.equal(await playerPage.text(), "<main>packaged player</main>")

    const deniedOrigin = await fetch(url, {
      headers: { Origin: "https://attacker.example" },
    })
    assert.equal(deniedOrigin.status, 403)
    assert.equal(deniedOrigin.headers.get("access-control-allow-origin"), null)

    const noOrigin = await fetch(url)
    assert.equal(noOrigin.status, 403)

    const sameOriginWithoutOriginHeader = await getWithHeaders(url, {
      Host: new URL(allowedOrigin).host,
      "Sec-Fetch-Site": "same-origin",
    })
    assert.equal(sameOriginWithoutOriginHeader.statusCode, 200)
    assert.equal(
      sameOriginWithoutOriginHeader.headers["access-control-allow-origin"],
      undefined,
    )

    const crossSiteWithoutOriginHeader = await getWithHeaders(url, {
      Host: new URL(allowedOrigin).host,
      "Sec-Fetch-Site": "cross-site",
    })
    assert.equal(crossSiteWithoutOriginHeader.statusCode, 403)

    const unlistedHostWithoutOriginHeader = await getWithHeaders(url, {
      Host: "attacker.example",
      "Sec-Fetch-Site": "same-origin",
    })
    assert.equal(unlistedHostWithoutOriginHeader.statusCode, 403)

    const preflight = await fetch(url, {
      method: "OPTIONS",
      headers: {
        Origin: allowedOrigin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    })
    assert.equal(preflight.status, 204)
    assert.equal(
      preflight.headers.get("access-control-allow-origin"),
      allowedOrigin,
    )
    assert.equal(
      preflight.headers.get("access-control-allow-methods"),
      "GET, POST, OPTIONS",
    )
    assert.notEqual(preflight.headers.get("access-control-allow-origin"), "*")
  } finally {
    if (backend.exitCode === null) {
      const exited = once(backend, "exit")
      backend.kill("SIGTERM")
      await exited
    }
    await rm(dataDir, { recursive: true, force: true })
    await rm(staticDir, { recursive: true, force: true })
  }
})
