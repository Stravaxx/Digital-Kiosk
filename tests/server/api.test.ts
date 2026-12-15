import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  scryptSync,
  sign,
} from "node:crypto"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { FastifyInstance } from "fastify"
import { buildApp } from "../../server/app.js"
import { loadConfig } from "../../server/config.js"
import {
  DEFAULT_INSTANCE_ID,
  instanceResourceId,
} from "../../server/db/instances.js"
import { decryptStoredSecret } from "../../server/security/secret-storage.js"
import {
  ApiCredential,
  Asset,
  Audit,
  Command,
  DeviceToken,
  Instance,
  InstanceMembership,
  LogEntry,
  PairingTicket,
  PasswordResetToken,
  ResourceRecord,
  Session,
  User,
} from "../../server/db/entities.js"
import { hashOpaque, sha256 } from "../../server/security/crypto.js"

function cookieFrom(response: { headers: Record<string, unknown> }) {
  const header = response.headers["set-cookie"]
  const value = Array.isArray(header) ? header[0] : String(header)
  return value.split(";")[0]
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`
  }
  return JSON.stringify(value)
}

function mobileSignatureHeaders(
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"],
  proofId: string,
  method: string,
  url: string,
  body: Buffer,
) {
  const timestamp = String(Date.now())
  const nonce = randomBytes(24).toString("base64url")
  const bodyHash = createHash("sha256").update(body).digest("hex")
  const message = `${method.toUpperCase()}\n${url}\n${timestamp}\n${nonce}\n${bodyHash}`
  return {
    "x-dk-mobile-id": proofId,
    "x-dk-mobile-timestamp": timestamp,
    "x-dk-mobile-nonce": nonce,
    "x-dk-mobile-signature": sign(null, Buffer.from(message), privateKey).toString(
      "base64url",
    ),
  }
}

function multipartFilePayload(filename: string, mime: string, content: Buffer) {
  const boundary = `digital-kiosk-${randomUUID()}`
  return {
    boundary,
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`,
      ),
      content,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  }
}

async function getProductionSecurityHeaders(publicOrigin: string) {
  const directory = await mkdtemp(join(tmpdir(), "digital-kiosk-csp-test-"))
  const baseConfig = loadConfig({
    NODE_ENV: "test",
    PORT: "8461",
    HOST: "127.0.0.1",
    DB_DRIVER: "sqlite",
    DK_DATA_DIR: directory,
    PUBLIC_ORIGIN: publicOrigin,
    SESSION_SECRET: "production-session-secret-with-at-least-32-characters",
    TOKEN_PEPPER: "production-token-pepper-with-at-least-32-characters",
    CSRF_SECRET: "production-csrf-secret-with-at-least-32-characters",
    BOOTSTRAP_SECRET: "production-bootstrap-secret-with-at-least-32-characters",
    DB_SYNCHRONIZE: "true",
  })
  const productionApp = await buildApp({
    config: { ...baseConfig, nodeEnv: "production" },
  })

  try {
    await productionApp.ready()
    const response = await productionApp.inject({
      method: "GET",
      url: "/api/health",
    })
    return {
      contentSecurityPolicy: response.headers["content-security-policy"],
      strictTransportSecurity: response.headers["strict-transport-security"],
    }
  } finally {
    await productionApp.close()
    await rm(directory, { recursive: true, force: true })
  }
}

describe("Digital Kiosk API v2", () => {
  let app: FastifyInstance
  let directory: string

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "digital-kiosk-test-"))
    const config = loadConfig({
      NODE_ENV: "test",
      PORT: "8461",
      HOST: "127.0.0.1",
      DB_DRIVER: "sqlite",
      DK_DATA_DIR: directory,
      SESSION_SECRET: "test-session-secret-with-at-least-32-characters",
      TOKEN_PEPPER: "test-token-pepper-with-at-least-32-characters",
      CSRF_SECRET: "test-csrf-secret-with-at-least-32-characters",
      DESKTOP_MONITOR_TOKEN:
        "test-desktop-monitor-token-with-at-least-32-characters",
      DB_SYNCHRONIZE: "true",
    })
    app = await buildApp({ config })
    await app.ready()
  })

  afterEach(async () => {
    await app.close()
    await rm(directory, { recursive: true, force: true })
  })

  it("exposes health and starts without business fixtures", async () => {
    expect(app.printRoutes()).toMatch(/player-sync \(GET, HEAD\)/)
    expect(app.printRoutes()).toMatch(/ws-ticket \(POST\)/)
    const health = await app.inject({ method: "GET", url: "/api/health" })
    expect(health.statusCode).toBe(200)
    expect(health.json()).toMatchObject({ ok: true, version: "2.0.5" })
    const unauthenticatedRealtimeTicket = await app.inject({
      method: "POST",
      url: "/api/player/ws-ticket",
      payload: {},
    })
    expect(unauthenticatedRealtimeTicket.statusCode).toBe(401)
    const readiness = await app.inject({
      method: "GET",
      url: "/api/readiness",
    })

    expect(readiness.statusCode).toBe(200)
    expect(readiness.json()).toEqual({
      ready: true,
      database: true,
      storage: true,
    })
    expect(health.headers["content-security-policy"]).toContain(
      "https://api.open-meteo.com",
    )
    expect(health.headers["content-security-policy"]).toContain(
      "https://www.youtube-nocookie.com",
    )
    expect(health.headers["content-security-policy"]).not.toMatch(
      /(?:^|[ ;])https:(?:[ ;]|$)/,
    )
    expect(health.headers["content-security-policy"]).not.toContain(
      "upgrade-insecure-requests",
    )
    expect(health.headers["strict-transport-security"]).toBeUndefined()

    const playerPreflight = await app.inject({
      method: "OPTIONS",
      url: "/api/player/bootstrap",
      headers: {
        origin: "http://127.0.0.1:8461",
        "access-control-request-method": "GET",
        "access-control-request-headers":
          "authorization,x-mobile-poll-token,x-dk-player-version,x-dk-player-protocol,x-dk-bootstrap-secret",
      },
    })
    expect(playerPreflight.statusCode).toBe(204)
    expect(playerPreflight.headers["access-control-allow-headers"]).toContain(
      "X-DK-Player-Version",
    )
    expect(playerPreflight.headers["access-control-allow-headers"]).toContain(
      "X-Mobile-Poll-Token",
    )
    expect(playerPreflight.headers["access-control-allow-headers"]).toContain(
      "X-DK-Player-Protocol",
    )
    expect(playerPreflight.headers["access-control-allow-headers"]).toContain(
      "X-DK-Bootstrap-Secret",
    )

    const status = await app.inject({ method: "GET", url: "/api/auth/status" })
    expect(status.json()).toEqual({
      initialized: false,
      instanceName: null,
    })

    const settings = await app.inject({ method: "GET", url: "/api/settings" })
    expect(settings.json().capabilities).toMatchObject({
      weatherProvider: true,
      pairingV2: true,
      oidc: false,
      smtp: false,
      customRoles: true,
    })
    const oidcLogin = await app.inject({
      method: "GET",
      url: "/api/auth/oidc",
    })
    expect(oidcLogin.statusCode).toBe(404)
  })

  it("does not force HTTPS based on the configured production origin", async () => {
    for (const publicOrigin of [
      "http://kiosk.example.test:4173",
      "https://kiosk.example.test",
    ]) {
      const headers = await getProductionSecurityHeaders(publicOrigin)
      expect(headers.contentSecurityPolicy).not.toContain(
        "upgrade-insecure-requests",
      )
      expect(headers.strictTransportSecurity).toBeUndefined()
    }
  })

  it("limits the Electron monitor credential to read-only monitoring in the default instance", async () => {
    const token = "test-desktop-monitor-token-with-at-least-32-characters"
    const secondInstanceId = randomUUID()
    const now = new Date()
    await app.db.getRepository(Instance).save({
      id: secondInstanceId,
      name: "Deuxième instance",
      createdBy: "test",
      createdAt: now,
      updatedAt: now,
    })
    await app.db.getRepository(ResourceRecord).save([
      {
        id: randomUUID(),
        instanceId: "default",
        kind: "screen",
        name: "Écran local",
        data: { status: "online", lastHeartbeatAt: now.toISOString() },
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: randomUUID(),
        instanceId: secondInstanceId,
        kind: "screen",
        name: "Écran autre instance",
        data: { status: "online" },
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
    ])

    const headers = { authorization: `DesktopMonitor ${token}` }
    const fleet = await app.inject({
      method: "GET",
      url: "/api/monitoring/fleet",
      headers,
    })
    expect(fleet.statusCode).toBe(200)
    expect(fleet.json()).toEqual({
      online: 1,
      degraded: 0,
      offline: 0,
      pending: 0,
      total: 1,
    })

    const clients = await app.inject({
      method: "GET",
      url: "/api/monitoring/connected-clients",
      headers,
    })
    expect(clients.statusCode).toBe(200)
    expect(clients.json().records).toHaveLength(1)
    expect(clients.json().records[0].name).toBe("Écran local")
    const usage = await app.inject({
      method: "GET",
      url: "/api/monitoring/system-usage",
      headers,
    })
    expect(usage.statusCode).toBe(200)

    const unrelatedOperations = await app.inject({
      method: "GET",
      url: "/api/ops/sla",
      headers,
    })
    expect(unrelatedOperations.statusCode).toBe(401)
    const mutation = await app.inject({
      method: "PUT",
      url: "/api/alerts/config",
      headers,
      payload: {},
    })
    expect(mutation.statusCode).toBe(401)
    const invalidToken = await app.inject({
      method: "GET",
      url: "/api/monitoring/fleet",
      headers: { authorization: "DesktopMonitor invalid-monitor-token" },
    })
    expect(invalidToken.statusCode).toBe(401)
  })

  it("accepts arbitrary web origins only in development", async () => {
    const origin = "https://preview.example.test"
    const originalNodeEnv = app.config.nodeEnv

    try {
      app.config.nodeEnv = "development"
      const preflight = await app.inject({
        method: "OPTIONS",
        url: "/api/auth/login",
        headers: { origin },
      })

      expect(preflight.statusCode).toBe(204)
      expect(preflight.headers["access-control-allow-origin"]).toBe(origin)

      const login = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        headers: { origin },
        payload: { username: "missing-user", password: "not-a-password" },
      })
      expect(login.statusCode).toBe(401)

      app.config.nodeEnv = "production"
      const productionPreflight = await app.inject({
        method: "OPTIONS",
        url: "/api/auth/login",
        headers: { origin },
      })
      expect(productionPreflight.statusCode).toBe(403)

      const invalidOrigin = await app.inject({
        method: "OPTIONS",
        url: "/api/auth/login",
        headers: { origin: "null" },
      })
      expect(invalidOrigin.statusCode).toBe(403)
    } finally {
      app.config.nodeEnv = originalNodeEnv
    }
  })

  it("isolates instance resources and allows switching only to memberships", async () => {
    const credentials = {
      username: "multi-instance-admin",
      displayName: "Administrateur multi-instance",
      password: "A-secure-test-password-2026",
      instanceName: "Kiosk multi-instance",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const bootstrapStatus = await app.inject({
      method: "GET",
      url: "/api/auth/status",
    })
    expect(bootstrapStatus.json().instanceName).toBe(credentials.instanceName)
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const cookie = cookieFrom(login)
    const instanceHeaders = {
      cookie,
      "x-csrf-token": login.json().csrfToken as string,
    }
    const createdInstance = await app.inject({
      method: "POST",
      url: "/api/auth/instances",
      headers: instanceHeaders,
      payload: { name: "deuxième instance" },
    })
    expect(createdInstance.statusCode).toBe(201)
    const instanceId = createdInstance.json().instance.id as string
    const duplicateInstance = await app.inject({
      method: "POST",
      url: "/api/auth/instances",
      headers: instanceHeaders,
      payload: { name: "DEUXIÈME INSTANCE" },
    })
    expect(duplicateInstance.statusCode).toBe(409)
    expect(duplicateInstance.json().error.code).toBe("INSTANCE_NAME_CONFLICT")

    const defaultRoom = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: instanceHeaders,
      payload: { name: "Salle par défaut", number: "D-01" },
    })
    expect(defaultRoom.statusCode).toBe(201)
    const defaultRoomId = defaultRoom.json().record.id as string
    const apiKey = await app.inject({
      method: "POST",
      url: "/api/auth/api-keys",
      headers: instanceHeaders,
      payload: { ownerId: "instance-scope-test", scopes: ["rooms:read"] },
    })
    expect(apiKey.statusCode).toBe(201)
    const layout = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers: instanceHeaders,
      payload: {
        name: "Layout à transférer",
        data: {
          schemaVersion: 1,
          format: "landscape",
          resolution: { width: 1920, height: 1080 },
          widgets: [],
        },
      },
    })
    expect(layout.statusCode).toBe(201)
    const layoutId = layout.json().record.id as string
    const screen = await app.inject({
      method: "POST",
      url: "/api/screens",
      headers: instanceHeaders,
      payload: {
        name: "Écran à transférer",
        roomId: defaultRoomId,
        layoutId,
      },
    })
    expect(screen.statusCode).toBe(201)
    const screenId = screen.json().record.id as string
    const now = new Date()
    await app.db.getRepository(DeviceToken).save({
      id: "4d73f92b-cc5f-4eb1-88d8-f9ce31cc04b7",
      instanceId: "default",
      deviceId: "transferable-device",
      screenId,
      tokenHash: sha256("transferable-device-token"),
      revokedAt: null,
      lastSeenAt: now,
      createdAt: now,
    })
    await app.db.getRepository(Command).save({
      id: "0ea30adf-0a26-492b-8503-bcf3445c9d5e",
      instanceId: "default",
      screenId,
      command: "refresh",
      payload: {},
      idempotencyKey: "default:transferable-command",
      state: "pending",
      result: {},
      createdBy: credentials.username,
      createdAt: now,
      acknowledgedAt: null,
    })
    const deniedTransfer = await app.inject({
      method: "POST",
      url: `/api/screens/${screenId}/transfer`,
      headers: instanceHeaders,
      payload: { targetInstanceId: "not-a-member" },
    })
    expect(deniedTransfer.statusCode).toBe(403)
    const transferred = await app.inject({
      method: "POST",
      url: `/api/screens/${screenId}/transfer`,
      headers: instanceHeaders,
      payload: { targetInstanceId: instanceId },
    })
    expect(transferred.statusCode).toBe(200)
    expect(transferred.json().record).toMatchObject({
      instanceId,
      data: {
        roomId: null,
        layoutId: null,
        status: "pending",
      },
    })
    const sourceScreenLookup = await app.inject({
      method: "GET",
      url: `/api/screens/${screenId}`,
      headers: { cookie },
    })
    expect(sourceScreenLookup.statusCode).toBe(404)
    expect(await app.db.getRepository(DeviceToken).findOneByOrFail({
        id: "4d73f92b-cc5f-4eb1-88d8-f9ce31cc04b7",
      })).toMatchObject({ revokedAt: expect.any(Date) })
    expect(await app.db.getRepository(Command).findOneByOrFail({
        id: "0ea30adf-0a26-492b-8503-bcf3445c9d5e",
      })).toMatchObject({
      state: "failed",
      result: { error: "SCREEN_TRANSFERRED" },
    })

    const listedInstances = await app.inject({
      method: "GET",
      url: "/api/auth/instances",
      headers: { cookie },
    })
    expect(listedInstances.json().records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "default", active: true }),
        expect.objectContaining({ id: instanceId, active: false }),
      ]),
    )

    const activated = await app.inject({
      method: "POST",
      url: `/api/auth/instances/${instanceId}/activate`,
      headers: instanceHeaders,
    })
    expect(activated.statusCode).toBe(200)
    const secondaryHeaders = {
      cookie,
      "x-csrf-token": activated.json().csrfToken as string,
    }
    const isolatedRooms = await app.inject({
      method: "GET",
      url: "/api/rooms",
      headers: { cookie },
    })
    expect(isolatedRooms.statusCode).toBe(200)
    expect(isolatedRooms.json().records).toEqual([])
    const isolatedRoomLookup = await app.inject({
      method: "GET",
      url: `/api/rooms/${defaultRoomId}`,
      headers: { cookie },
    })
    expect(isolatedRoomLookup.statusCode).toBe(404)
    const isolatedRoomUpdate = await app.inject({
      method: "PUT",
      url: `/api/rooms/${defaultRoomId}`,
      headers: secondaryHeaders,
      payload: { name: "Accès interdit", number: "X-01" },
    })
    expect(isolatedRoomUpdate.statusCode).toBe(404)
    const isolatedRoomDelete = await app.inject({
      method: "DELETE",
      url: `/api/rooms/${defaultRoomId}`,
      headers: secondaryHeaders,
    })
    expect(isolatedRoomDelete.statusCode).toBe(404)
    const isolatedLayoutLookup = await app.inject({
      method: "GET",
      url: `/api/layouts/${layoutId}`,
      headers: { cookie },
    })
    expect(isolatedLayoutLookup.statusCode).toBe(404)
    const isolatedLayoutOverwrite = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers: secondaryHeaders,
      payload: {
        id: layoutId,
        name: "Layout interdit",
        data: {
          schemaVersion: 1,
          format: "landscape",
          resolution: { width: 1920, height: 1080 },
          widgets: [],
        },
      },
    })
    expect(isolatedLayoutOverwrite.statusCode).toBe(409)
    const isolatedLayoutDelete = await app.inject({
      method: "DELETE",
      url: `/api/layouts/${layoutId}`,
      headers: secondaryHeaders,
    })
    expect(isolatedLayoutDelete.statusCode).toBe(404)
    const isolatedApiKeys = await app.inject({
      method: "GET",
      url: "/api/auth/api-keys",
      headers: { cookie },
    })
    expect(isolatedApiKeys.statusCode).toBe(200)
    expect(isolatedApiKeys.json().records).toEqual([])
    expect(
      await app.db
        .getRepository(ResourceRecord)
        .findOneBy({ id: layoutId, instanceId: "default" }),
    ).toMatchObject({ name: "Layout à transférer" })

    const secondaryRoom = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: secondaryHeaders,
      payload: { name: "Salle secondaire", number: "S-01" },
    })
    expect(secondaryRoom.statusCode).toBe(201)
    const deniedActivation = await app.inject({
      method: "POST",
      url: "/api/auth/instances/not-a-member/activate",
      headers: secondaryHeaders,
    })
    expect(deniedActivation.statusCode).toBe(401)

    const defaultRoomStillExists = await app.db
      .getRepository(ResourceRecord)
      .findOneBy({ id: defaultRoom.json().record.id, instanceId: "default" })
    expect(defaultRoomStillExists).not.toBeNull()
  })

  it("ignores legacy maintenance settings and removes the maintenance endpoints", async () => {
    const credentials = {
      username: "instance-maintenance-admin",
      displayName: "Administrateur maintenance",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const cookie = cookieFrom(login)
    let headers = {
      cookie,
      "x-csrf-token": login.json().csrfToken as string,
    }
    const createdInstance = await app.inject({
      method: "POST",
      url: "/api/auth/instances",
      headers,
      payload: { name: "Instance sans maintenance" },
    })
    expect(createdInstance.statusCode).toBe(201)
    const secondInstanceId = createdInstance.json().instance.id as string

    const now = new Date()
    await app.db.getRepository(ResourceRecord).save([
      {
        id: instanceResourceId("default", "instance.maintenance"),
        instanceId: "default",
        kind: "setting",
        name: "Legacy maintenance",
        data: { enabled: true },
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: instanceResourceId(secondInstanceId, "instance.maintenance"),
        instanceId: secondInstanceId,
        kind: "setting",
        name: "Legacy maintenance",
        data: { enabled: true },
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
    ])

    const removedToggle = await app.inject({
      method: "POST",
      url: "/api/system/maintenance/toggle",
      headers,
      payload: { enabled: true },
    })
    expect(removedToggle.statusCode).toBe(404)
    const removedSettingsKey = await app.inject({
      method: "GET",
      url: "/api/system/kv/instance.maintenance",
      headers: { cookie },
    })
    expect(removedSettingsKey.statusCode).toBe(404)
    const removedStatusEndpoint = await app.inject({
      method: "GET",
      url: "/api/system/maintenance/status",
      headers: { cookie },
    })
    expect(removedStatusEndpoint.statusCode).toBe(404)

    const defaultMutation = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: { name: "Salle active", number: "M-01" },
    })
    expect(defaultMutation.statusCode).toBe(201)

    const activateSecond = await app.inject({
      method: "POST",
      url: `/api/auth/instances/${secondInstanceId}/activate`,
      headers,
    })
    expect(activateSecond.statusCode).toBe(200)
    headers = {
      cookie,
      "x-csrf-token": activateSecond.json().csrfToken as string,
    }
    const secondInstanceMutation = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: { name: "Salle autorisée", number: "M-02" },
    })
    expect(secondInstanceMutation.statusCode).toBe(201)
  })

  it("rejects cross-instance room and meeting ID reuse", async () => {
    const credentials = {
      username: "instance-resource-id-admin",
      displayName: "Administrateur des identifiants",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const cookie = cookieFrom(login)
    let headers = {
      cookie,
      "x-csrf-token": login.json().csrfToken as string,
    }
    const foreignRoomResponse = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: { name: "Salle source", number: "SRC-01" },
    })
    expect(foreignRoomResponse.statusCode).toBe(201)
    const foreignRoom = foreignRoomResponse.json().record
    const foreignMeetingResponse = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        title: "Événement source",
        roomId: foreignRoom.id,
        startsAt: "2026-06-10T09:00:00.000Z",
        endsAt: "2026-06-10T10:00:00.000Z",
        timeZone: "Europe/Paris",
      },
    })
    expect(foreignMeetingResponse.statusCode).toBe(201)
    const foreignMeeting = foreignMeetingResponse.json().record

    const createdInstance = await app.inject({
      method: "POST",
      url: "/api/auth/instances",
      headers,
      payload: { name: "Instance cible" },
    })
    expect(createdInstance.statusCode).toBe(201)
    const secondInstanceId = createdInstance.json().instance.id as string
    const activated = await app.inject({
      method: "POST",
      url: `/api/auth/instances/${secondInstanceId}/activate`,
      headers,
    })
    expect(activated.statusCode).toBe(200)
    headers = {
      cookie,
      "x-csrf-token": activated.json().csrfToken as string,
    }
    const targetRoomResponse = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: { name: "Salle cible", number: "DST-01" },
    })
    expect(targetRoomResponse.statusCode).toBe(201)
    const targetRoomId = targetRoomResponse.json().record.id as string

    const reusedRoomId = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: { id: foreignRoom.id, name: "Remplacement", number: "DST-02" },
    })
    expect(reusedRoomId.statusCode).toBe(409)

    const reusedMeetingId = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        id: foreignMeeting.id,
        title: "Remplacement",
        roomId: targetRoomId,
        startsAt: "2026-06-11T09:00:00.000Z",
        endsAt: "2026-06-11T10:00:00.000Z",
        timeZone: "Europe/Paris",
      },
    })
    expect(reusedMeetingId.statusCode).toBe(409)

    expect(await app.db.getRepository(ResourceRecord).findOneByOrFail({
        id: foreignRoom.id,
      })).toMatchObject({
      instanceId: "default",
      kind: "room",
      name: "Salle source",
    })
    expect(await app.db.getRepository(ResourceRecord).findOneByOrFail({
        id: foreignMeeting.id,
      })).toMatchObject({
      instanceId: "default",
      kind: "meeting",
      name: "Événement source",
    })
  })

  it("keeps shared account credentials outside instance administrator scope", async () => {
    const credentials = {
      username: "shared-account-admin",
      displayName: "Administrateur multi-instance",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const createdInstance = await app.inject({
      method: "POST",
      url: "/api/auth/instances",
      headers,
      payload: { name: "Instance secondaire" },
    })
    const instanceId = createdInstance.json().instance.id as string

    for (const [username, displayName] of [
      ["shared-account", "Compte partagé"],
      ["default-only-account", "Compte local"],
    ]) {
      const createdUser = await app.inject({
        method: "POST",
        url: "/api/auth/users",
        headers,
        payload: {
          username,
          displayName,
          password: "A-secure-user-password-2026",
          role: "viewer",
          permissions: [],
          groupIds: [],
        },
      })
      expect(createdUser.statusCode).toBe(201)
    }

    const addedMember = await app.inject({
      method: "POST",
      url: `/api/auth/instances/${instanceId}/members`,
      headers,
      payload: {
        username: "shared-account",
        role: "viewer",
        permissions: [],
        groupIds: [],
      },
    })
    expect(addedMember.statusCode).toBe(201)

    const profileUpdate = await app.inject({
      method: "PUT",
      url: "/api/auth/users/shared-account",
      headers,
      payload: {
        displayName: "Nom modifié depuis une instance",
        password: "A-different-test-password-2026",
      },
    })
    expect(profileUpdate.statusCode).toBe(409)
    expect(profileUpdate.json().error.code).toBe(
      "SHARED_ACCOUNT_PROFILE_LOCKED",
    )

    const passwordReset = await app.inject({
      method: "POST",
      url: "/api/auth/users/shared-account/password-reset",
      headers,
    })
    expect(passwordReset.statusCode).toBe(409)
    expect(passwordReset.json().error.code).toBe(
      "SHARED_ACCOUNT_RESET_FORBIDDEN",
    )

    const activation = await app.inject({
      method: "POST",
      url: `/api/auth/instances/${instanceId}/activate`,
      headers,
    })
    const secondaryHeaders = {
      cookie: headers.cookie,
      "x-csrf-token": activation.json().csrfToken as string,
    }
    const unrelatedPasswordReset = await app.inject({
      method: "POST",
      url: "/api/auth/users/default-only-account/password-reset",
      headers: secondaryHeaders,
    })
    expect(unrelatedPasswordReset.statusCode).toBe(404)

    const originalLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: "shared-account",
        password: "A-secure-user-password-2026",
      },
    })
    expect(originalLogin.statusCode).toBe(200)
    const changedLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: "shared-account",
        password: "A-different-test-password-2026",
      },
    })
    expect(changedLogin.statusCode).toBe(401)
  })

  it("disables schema synchronization in production and rejects enabling it", () => {
    const production = {
      NODE_ENV: "production",
      DK_DATA_DIR: directory,
      SESSION_SECRET: "production-session-secret-with-32-characters",
      BOOTSTRAP_SECRET: "production-bootstrap-secret-with-32-characters",
      TOKEN_PEPPER: "production-token-pepper-with-32-characters",
      CSRF_SECRET: "production-csrf-secret-with-32-characters",
    }
    expect(loadConfig(production).db.synchronize).toBe(false)
    expect(() => loadConfig({ ...production, DB_SYNCHRONIZE: "true" })).toThrow(
      "DB_SYNCHRONIZE=true est interdit en production",
    )
    const { BOOTSTRAP_SECRET: _bootstrapSecret, ...withoutBootstrapSecret } =
      production
    expect(() => loadConfig(withoutBootstrapSecret)).toThrow(
      "BOOTSTRAP_SECRET doit être défini en production",
    )
  })

  it("requires the bootstrap secret when a production request reaches the server through loopback", async () => {
    const originalNodeEnv = app.config.nodeEnv
    const originalBootstrapSecret = app.config.bootstrapSecret
    const secret = "production-bootstrap-secret-with-32-characters"
    app.config.nodeEnv = "production"
    app.config.bootstrapSecret = secret

    try {
      const payload = {
        username: "proxy-bootstrap-admin",
        displayName: "Administrateur proxy",
        password: "A-secure-test-password-2026",
      }
      const denied = await app.inject({
        method: "POST",
        url: "/api/auth/bootstrap",
        remoteAddress: "127.0.0.1",
        payload,
      })
      expect(denied.statusCode).toBe(403)
      expect(denied.json().error.code).toBe("BOOTSTRAP_NOT_AUTHORIZED")

      const authorized = await app.inject({
        method: "POST",
        url: "/api/auth/bootstrap",
        remoteAddress: "127.0.0.1",
        headers: { "x-dk-bootstrap-secret": secret },
        payload,
      })
      expect(authorized.statusCode).toBe(201)
    } finally {
      app.config.nodeEnv = originalNodeEnv
      app.config.bootstrapSecret = originalBootstrapSecret
    }
  })

  it("uses migrations by default in development while keeping test synchronization available", () => {
    expect(
      loadConfig({ NODE_ENV: "development", DK_DATA_DIR: directory }).db
        .synchronize,
    ).toBe(false)
    expect(
      loadConfig({ NODE_ENV: "test", DK_DATA_DIR: directory }).db.synchronize,
    ).toBe(true)
  })

  it("loads an explicit server log level and rejects unknown values", () => {
    expect(
      loadConfig({
        NODE_ENV: "development",
        DK_DATA_DIR: directory,
        LOG_LEVEL: "debug",
      }).logLevel,
    ).toBe("debug")
    expect(() =>
      loadConfig({
        NODE_ENV: "development",
        DK_DATA_DIR: directory,
        LOG_LEVEL: "verbose",
      }),
    ).toThrow()
  })

  it("allows only the fixed Capacitor Player origins to initialize pairing", async () => {
    for (const [platform, origin] of [
      ["ios", "capacitor://localhost"],
      ["android", "https://localhost"],
      ["android-legacy", "http://localhost"],
    ]) {
      const response = await app.inject({
        method: "POST",
        url: "/api/player/pair/init",
        headers: { origin },
        payload: {
          deviceId: randomUUID(),
          deviceName: `Player ${platform}`,
          platform,
          publicKey:
            "-----BEGIN PUBLIC KEY----- test public key -----END PUBLIC KEY-----",
        },
      })

      expect(response.statusCode).toBe(201)
      expect(response.headers["access-control-allow-origin"]).toBe(origin)
    }

    const untrusted = await app.inject({
      method: "POST",
      url: "/api/player/pair/init",
      headers: { origin: "https://untrusted.example" },
      payload: {
        deviceId: randomUUID(),
        deviceName: "Untrusted Player",
        platform: "test",
        publicKey:
          "-----BEGIN PUBLIC KEY----- test public key -----END PUBLIC KEY-----",
      },
    })
    expect(untrusted.statusCode).toBe(403)
    expect(untrusted.json().error.code).toBe("ORIGIN_DENIED")
  })

  it("returns About metadata and reports unavailable GitHub traffic honestly", async () => {
    const credentials = {
      username: "about-admin",
      displayName: "Administrateur",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })

    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const originalFetch = globalThis.fetch
    const requests: string[] = []
    let githubUnavailable = true
    globalThis.fetch = async (input) => {
      const url = String(input)
      requests.push(url)
      if (githubUnavailable) {
        return new Response("GitHub unavailable", { status: 502 })
      }
      if (url.endsWith("/releases/latest")) {
        return new Response(
          JSON.stringify({
            tag_name: "v2.0.0",
            name: "Version 2.0.0",
            published_at: "2026-10-09T12:00:00Z",
            body: "## Ajouts\\n- Admin V2",
            html_url:
              "https://github.com/Stravaxx/Digital-Kiosk/releases/tag/v2.0.0",
          }),
          { status: 200 },
        )
      }
      return new Response(
        JSON.stringify({ stargazers_count: 12, forks_count: 3 }),
        { status: 200 },
      )
    }
    try {
      const unavailable = await app.inject({
        method: "GET",
        url: "/api/about",
        headers: { cookie: cookieFrom(login) },
      })
      expect(unavailable.statusCode).toBe(200)
      expect(unavailable.json()).toMatchObject({
        applicationVersion: "2.0.5",
        github: null,
        githubUnavailableReason: expect.stringContaining("GitHub"),
      })
      expect(unavailable.json().packages.packages.length).toBeGreaterThan(0)

      githubUnavailable = false
      requests.length = 0
      const response = await app.inject({
        method: "GET",
        url: "/api/about",
        headers: { cookie: cookieFrom(login) },
      })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toMatchObject({
        applicationVersion: "2.0.5",
        github: {
          stars: 12,
          forks: 3,
          maintainers: [
            {
              name: "Stravaxx",
              url: "https://github.com/Stravaxx",
              sinceVersion: "1.0.0",
            },
          ],
          views: null,
          viewsUnavailableReason: expect.stringContaining(
            "jeton serveur autorisé",
          ),
          release: {
            tag: "v2.0.0",
            name: "Version 2.0.0",
          },
        },
      })
      expect(response.json().packages.packages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: "react", development: false }),
          expect.objectContaining({ name: "vitest", development: true }),
        ]),
      )
      expect(requests).toHaveLength(2)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it("stores SMTP secrets encrypted and validates opt-in report subscriptions", async () => {
    const credentials = {
      username: "reports-admin",
      displayName: "Administrateur rapports",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const unauthenticated = await app.inject({
      method: "GET",
      url: "/api/ops/reports/smtp",
    })
    expect(unauthenticated.statusCode).toBe(401)
    const unavailableSmtp = await app.inject({
      method: "POST",
      url: "/api/ops/reports/smtp/test",
      headers,
      payload: { recipient: "ops@example.test" },
    })
    expect(unavailableSmtp.statusCode).toBe(503)
    expect(unavailableSmtp.json().error.code).toBe("SMTP_NOT_CONFIGURED")

    const savedSmtp = await app.inject({
      method: "PUT",
      url: "/api/ops/reports/smtp",
      headers,
      payload: {
        host: "smtp.example.test",
        port: 587,
        secure: false,
        username: "mailer",
        from: "kiosk@example.test",
        password: "secret-for-tests-only",
      },
    })
    expect(savedSmtp.statusCode).toBe(200)
    expect(JSON.stringify(savedSmtp.json())).not.toContain(
      "secret-for-tests-only",
    )
    expect(savedSmtp.json().config.hasPassword).toBe(true)
    const smtpRecord = await app.db.getRepository(ResourceRecord).findOneBy({
      id: "ops.smtp",
      kind: "setting",
    })
    expect(smtpRecord?.data.password).not.toBe("secret-for-tests-only")
    expect(smtpRecord?.data.password).toMatchObject({
      ciphertext: expect.any(String),
      iv: expect.any(String),
      tag: expect.any(String),
    })

    const duplicateRecipients = await app.inject({
      method: "PUT",
      url: "/api/ops/reports/subscription",
      headers,
      payload: {
        enabled: true,
        frequency: "weekly",
        dayOfWeek: 1,
        timeUtc: "08:00",
        recipients: ["ops@example.test", "OPS@example.test"],
        format: "pdf",
      },
    })
    expect(duplicateRecipients.statusCode).toBe(400)
    expect(duplicateRecipients.json().error.code).toBe(
      "DUPLICATE_REPORT_RECIPIENT",
    )

    const invalidTime = await app.inject({
      method: "PUT",
      url: "/api/ops/reports/subscription",
      headers,
      payload: {
        enabled: true,
        frequency: "weekly",
        dayOfWeek: 1,
        timeUtc: "25:00",
        recipients: ["ops@example.test"],
        format: "pdf",
      },
    })
    expect(invalidTime.statusCode).toBe(400)

    const missingRecipient = await app.inject({
      method: "PUT",
      url: "/api/ops/reports/subscription",
      headers,
      payload: {
        enabled: true,
        frequency: "weekly",
        dayOfWeek: 1,
        timeUtc: "08:00",
        recipients: [],
        format: "pdf",
      },
    })
    expect(missingRecipient.statusCode).toBe(400)

    const savedSubscription = await app.inject({
      method: "PUT",
      url: "/api/ops/reports/subscription",
      headers,
      payload: {
        enabled: true,
        frequency: "weekly",
        dayOfWeek: 1,
        timeUtc: "08:00",
        recipients: ["ops@example.test"],
        format: "pdf",
      },
    })
    expect(savedSubscription.statusCode).toBe(200)
    expect(savedSubscription.json().subscription).toMatchObject({
      enabled: true,
      frequency: "weekly",
      format: "pdf",
      recipients: ["ops@example.test"],
      nextRunAt: expect.any(String),
    })
    const disabledSubscription = await app.inject({
      method: "PUT",
      url: "/api/ops/reports/subscription",
      headers,
      payload: {
        enabled: false,
        frequency: "weekly",
        dayOfWeek: 1,
        timeUtc: "08:00",
        recipients: [],
        format: "pdf",
      },
    })
    expect(disabledSubscription.statusCode).toBe(200)
    expect(disabledSubscription.json().subscription).toMatchObject({
      enabled: false,
      recipients: [],
      nextRunAt: null,
    })
    const history = await app.inject({
      method: "GET",
      url: "/api/ops/reports/history",
      headers: { cookie: cookieFrom(login) },
    })
    expect(history.statusCode).toBe(200)
    expect(history.json()).toMatchObject({ records: [], meta: { total: 0 } })
    const failedReportId = "report-retry-window-test"
    const createdAt = new Date()
    await app.db.getRepository(ResourceRecord).save({
      id: failedReportId,
      instanceId: "default",
      kind: "report-delivery",
      name: "Rapport automatisé",
      data: {
        status: "failed",
        recipients: ["ops@example.test"],
        format: "pdf",
        scheduledAt: createdAt.toISOString(),
        attempts: 1,
      },
      version: 1,
      createdAt,
      updatedAt: createdAt,
    })
    const throttledRetry = await app.inject({
      method: "POST",
      url: `/api/ops/reports/${failedReportId}/retry`,
      headers,
      payload: {},
    })
    expect(throttledRetry.statusCode).toBe(429)
    expect(throttledRetry.json().error.code).toBe("REPORT_RETRY_LIMIT")
  })

  it("records alert acknowledgement, silence expiry, and resolution transitions", async () => {
    const credentials = {
      username: "alerts-admin",
      displayName: "Administrateur alertes",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const alertId = "00000000-0000-4000-8000-000000000111"
    const now = new Date()
    await app.db.getRepository(ResourceRecord).save({
      id: alertId,
      instanceId: "default",
      kind: "alert",
      name: "Écran hors ligne",
      data: { generated: true, status: "new" },
      version: 1,
      createdAt: now,
      updatedAt: now,
    })

    const acknowledged = await app.inject({
      method: "POST",
      url: `/api/alerts/${alertId}/ack`,
      headers,
      payload: {},
    })
    expect(acknowledged.statusCode).toBe(200)
    expect(acknowledged.json().record.data).toMatchObject({
      status: "in-progress",
      ackBy: credentials.username,
    })

    const silenced = await app.inject({
      method: "POST",
      url: `/api/alerts/${alertId}/silence`,
      headers,
      payload: {},
    })
    expect(silenced.statusCode).toBe(200)
    expect(
      Date.parse(silenced.json().record.data.silencedUntil),
    ).toBeGreaterThan(Date.now())

    const resolved = await app.inject({
      method: "POST",
      url: `/api/alerts/${alertId}/resolve`,
      headers,
      payload: {},
    })
    expect(resolved.statusCode).toBe(200)
    expect(resolved.json().record.data).toMatchObject({
      status: "resolved",
      resolveBy: credentials.username,
    })
    expect(resolved.json().record.data.resolveAt).toEqual(expect.any(String))

    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/alerts/${alertId}`,
      headers,
    })
    expect(deleted.statusCode).toBe(200)
    expect(deleted.json()).toEqual({ removed: true })
    const visibleAlerts = await app.inject({
      method: "GET",
      url: "/api/alerts",
      headers: { cookie: headers.cookie },
    })
    expect(
      visibleAlerts
        .json()
        .records.some((record: { id: string }) => record.id === alertId),
    ).toBe(false)
  })

  it("accepts only valid signed update manifests and sanitizes release notes", async () => {
    const credentials = {
      username: "updates-admin",
      displayName: "Administrateur mises à jour",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    app.config.updates = {
      manifestUrl: "https://updates.example.test/manifest.json",
      publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
    }
    const payload = {
      version: "2.0.6",
      publishedAt: new Date(Date.now() - 60_000).toISOString(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
      downloadUrl: "https://updates.example.test/digital-kiosk-2.0.6.zip",
      sha256: "a".repeat(64),
      releaseNotes:
        "<h2>Nouveautés</h2><script>unsafe()</script><p>Correction</p>",
    }
    const signature = sign(
      null,
      Buffer.from(canonicalJson(payload)),
      privateKey,
    ).toString("base64")
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ payload, signature }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    try {
      const headers = {
        cookie: cookieFrom(login),
        "x-csrf-token": login.json().csrfToken as string,
      }
      const status = await app.inject({
        method: "GET",
        url: "/api/system/update/status",
        headers,
      })
      expect(status.statusCode).toBe(200)
      expect(status.json()).toMatchObject({
        configured: true,
        state: "manifest-verified-manual-install",
        installAvailable: false,
        rollbackAvailable: false,
      })
      const connectedUsers = await app.inject({
        method: "GET",
        url: "/api/monitoring/connected-users",
        headers,
      })
      expect(connectedUsers.statusCode).toBe(200)
      expect(connectedUsers.json().records).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            username: credentials.username,
            displayName: credentials.displayName,
            role: "admin",
          }),
        ]),
      )
      const result = await app.inject({
        method: "POST",
        url: "/api/system/update/check",
        headers,
        payload: {},
      })
      expect(result.statusCode).toBe(200)
      expect(result.json()).toMatchObject({
        signatureVerified: true,
        currentVersion: "2.0.5",
        isUpdateAvailable: true,
        installAvailable: false,
        candidate: {
          version: "2.0.6",
          releaseNotes: "<h2>Nouveautés</h2><p>Correction</p>",
        },
      })

      const olderPayload = { ...payload, version: "1.9.9" }
      const olderSignature = sign(
        null,
        Buffer.from(canonicalJson(olderPayload)),
        privateKey,
      ).toString("base64")
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({ payload: olderPayload, signature: olderSignature }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        )
      const olderResult = await app.inject({
        method: "POST",
        url: "/api/system/update/check",
        headers,
        payload: {},
      })
      expect(olderResult.statusCode).toBe(200)
      expect(olderResult.json()).toMatchObject({
        currentVersion: "2.0.5",
        isUpdateAvailable: false,
        installAvailable: false,
      })
      const olderState = await app.inject({
        method: "GET",
        url: "/api/system/update/state",
        headers,
      })
      expect(olderState.json()).toMatchObject({
        isUpdateAvailable: false,
        installable: false,
      })

      globalThis.fetch = async () =>
        new Response(JSON.stringify({ payload, signature: "invalid" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      const invalid = await app.inject({
        method: "POST",
        url: "/api/system/update/check",
        headers,
        payload: {},
      })
      expect(invalid.statusCode).toBe(502)
      expect(invalid.json().error.code).toBe("UPDATE_SIGNATURE_INVALID")
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it("allows update:write without update:read to inspect update status", async () => {
    const credentials = {
      username: "update-writer",
      displayName: "Lecteur et installateur",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const membership = await app.db
      .getRepository(InstanceMembership)
      .findOneBy({ instanceId: "default", username: credentials.username })
    expect(membership).not.toBeNull()
    membership!.role = "update-writer"
    membership!.permissions = ["update:write"]
    await app.db.getRepository(InstanceMembership).save(membership!)

    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const status = await app.inject({
      method: "GET",
      url: "/api/system/update/status",
      headers,
    })
    const state = await app.inject({
      method: "GET",
      url: "/api/system/update/state",
      headers,
    })
    expect(status.statusCode).toBe(200)
    expect(state.statusCode).toBe(200)

    const check = await app.inject({
      method: "POST",
      url: "/api/system/update/check",
      headers,
      payload: {},
    })
    expect(check.statusCode).toBe(503)
    expect(check.json().error.code).toBe("UPDATE_PROVIDER_UNCONFIGURED")
  })

  it("returns room labels and clips usage to the selected period", async () => {
    const credentials = {
      username: "usage-admin",
      displayName: "Administrateur",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const room = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: {
        name: "Salle Atlas",
        number: "A-12",
        location: "Bâtiment A · étage 1",
      },
    })
    const roomId = room.json().record.id as string
    const meeting = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        title: "Réunion longue",
        roomId,
        startsAt: "2026-10-12T10:00:00.000Z",
        endsAt: "2026-10-12T14:00:00.000Z",
        timeZone: "Europe/Paris",
      },
    })
    expect(meeting.statusCode).toBe(201)
    const usage = await app.inject({
      method: "GET",
      url:
        `/api/metrics/rooms/usage?roomId=${roomId}` +
        "&from=2026-10-12T11%3A00%3A00.000Z" +
        "&to=2026-10-12T12%3A00%3A00.000Z",
      headers: { cookie: cookieFrom(login) },
    })
    expect(usage.statusCode).toBe(200)
    expect(usage.json().records).toEqual([
      expect.objectContaining({
        roomId,
        roomName: "Salle Atlas",
        roomNumber: "A-12",
        roomLocation: "Bâtiment A · étage 1",
        eventCount: 1,
        durationMinutes: 60,
      }),
    ])
    const invalidRange = await app.inject({
      method: "GET",
      url:
        "/api/metrics/rooms/usage?from=2026-10-12T12%3A00%3A00.000Z" +
        "&to=2026-10-12T11%3A00%3A00.000Z",
      headers: { cookie: cookieFrom(login) },
    })
    expect(invalidRange.statusCode).toBe(400)
  })

  it("expands recurring meetings within bounded calendar ranges", async () => {
    const credentials = {
      username: "recurrence-admin",
      displayName: "Administrateur calendrier",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })

    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const publishCalendar = vi.spyOn(app.realtime, "publish")
    const room = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: { name: "Salle récurrence", number: "R-01" },
    })
    expect(room.statusCode).toBe(201)
    expect(publishCalendar).toHaveBeenCalledTimes(1)
    expect(publishCalendar).toHaveBeenCalledWith(
      expect.any(String),
      "calendar",
    )
    publishCalendar.mockClear()
    const roomId = room.json().record.id as string
    const created = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        title: "Point hebdomadaire",
        roomId,
        startsAt: "2026-06-01T07:00:00.000Z",
        endsAt: "2026-06-01T08:00:00.000Z",
        timeZone: "UTC",
        recurrence: { frequency: "weekly", interval: 1, count: 3 },
      },
    })
    expect(created.statusCode).toBe(201)
    expect(publishCalendar).toHaveBeenCalledTimes(1)
    expect(publishCalendar).toHaveBeenCalledWith(expect.any(String), "calendar")

    const page = await app.inject({
      method: "GET",
      url:
        `/api/meetings?roomId=${roomId}&limit=2&offset=1` +
        "&from=2026-06-01T00%3A00%3A00.000Z" +
        "&to=2026-07-01T00%3A00%3A00.000Z",
      headers: { cookie: headers.cookie },
    })
    expect(page.statusCode).toBe(200)
    expect(page.json().meta).toMatchObject({ total: 3, limit: 2, offset: 1 })
    expect(page.json().records).toHaveLength(2)
    expect(page.json().records[0]).toMatchObject({
      id: created.json().record.id,
      occurrenceId: expect.stringContaining(created.json().record.id),
      data: { startsAt: "2026-06-08T07:00:00.000Z" },
    })

    const invalidRange = await app.inject({
      method: "GET",
      url: `/api/meetings?roomId=${roomId}&from=2026-06-01T00%3A00%3A00.000Z`,
      headers: { cookie: headers.cookie },
    })
    expect(invalidRange.statusCode).toBe(400)

    const occurrenceUpdate = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        id: created.json().record.id,
        expectedVersion: created.json().record.version,
        title: "Point hebdomadaire",
        roomId,
        startsAt: "2026-06-01T07:00:00.000Z",
        endsAt: "2026-06-01T08:00:00.000Z",
        timeZone: "UTC",
        recurrence: { frequency: "weekly", interval: 1, count: 3 },
        occurrenceOverrides: [
          {
            occurrenceStartsAt: "2026-06-08T07:00:00.000Z",
            status: "cancelled",
          },
        ],
      },
    })
    expect(occurrenceUpdate.statusCode).toBe(200)
    expect(publishCalendar).toHaveBeenCalledTimes(2)
    const cancelledOccurrences = await app.inject({
      method: "GET",
      url:
        `/api/meetings?roomId=${roomId}&status=cancelled` +
        "&from=2026-06-01T00%3A00%3A00.000Z" +
        "&to=2026-07-01T00%3A00%3A00.000Z",
      headers: { cookie: headers.cookie },
    })
    expect(cancelledOccurrences.statusCode).toBe(200)
    expect(cancelledOccurrences.json().records).toHaveLength(1)
    expect(cancelledOccurrences.json().records[0]).toMatchObject({
      occurrenceId: expect.stringContaining("2026-06-08T07:00:00.000Z"),
      data: {
        startsAt: "2026-06-08T07:00:00.000Z",
        status: "cancelled",
      },
    })
    const allOccurrences = await app.inject({
      method: "GET",
      url:
        `/api/meetings?roomId=${roomId}&from=2026-06-01T00%3A00%3A00.000Z` +
        "&to=2026-07-01T00%3A00%3A00.000Z",
      headers: { cookie: headers.cookie },
    })
    expect(
      allOccurrences
        .json()
        .records.map(
          (item: { data: { status?: string } }) =>
            item.data.status ?? "scheduled",
        ),
    ).toEqual(["scheduled", "cancelled", "scheduled"])
    const seriesPayload = {
      id: created.json().record.id as string,
      title: "Point hebdomadaire",
      roomId,
      startsAt: "2026-06-01T07:00:00.000Z",
      endsAt: "2026-06-01T08:00:00.000Z",
      timeZone: "UTC",
      recurrence: { frequency: "weekly", interval: 1, count: 3 },
      occurrenceOverrides: [
        {
          occurrenceStartsAt: "2026-06-08T07:00:00.000Z",
          status: "cancelled",
        },
      ],
    }
    const seriesCancelled = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        ...seriesPayload,
        expectedVersion: occurrenceUpdate.json().record.version,
        status: "cancelled",
      },
    })
    expect(seriesCancelled.statusCode).toBe(200)
    const cancelledSeriesOccurrences = await app.inject({
      method: "GET",
      url:
        `/api/meetings?roomId=${roomId}&from=2026-06-01T00%3A00%3A00.000Z` +
        "&to=2026-07-01T00%3A00%3A00.000Z",
      headers: { cookie: headers.cookie },
    })
    expect(cancelledSeriesOccurrences.statusCode).toBe(200)
    expect(
      cancelledSeriesOccurrences
        .json()
        .records.map((item: { data: { status?: string } }) => item.data.status),
    ).toEqual(["cancelled", "cancelled", "cancelled"])

    const seriesRestored = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        ...seriesPayload,
        expectedVersion: seriesCancelled.json().record.version,
        status: "scheduled",
      },
    })
    expect(seriesRestored.statusCode).toBe(200)
    const restoredSeriesOccurrences = await app.inject({
      method: "GET",
      url:
        `/api/meetings?roomId=${roomId}&from=2026-06-01T00%3A00%3A00.000Z` +
        "&to=2026-07-01T00%3A00%3A00.000Z",
      headers: { cookie: headers.cookie },
    })
    expect(restoredSeriesOccurrences.statusCode).toBe(200)
    expect(
      restoredSeriesOccurrences
        .json()
        .records.map((item: { data: { status?: string } }) => item.data.status),
    ).toEqual(["scheduled", "cancelled", "scheduled"])

    const removed = await app.inject({
      method: "DELETE",
      url: `/api/meetings/${created.json().record.id}`,
      headers,
    })
    expect(removed.statusCode).toBe(200)
    expect(publishCalendar).toHaveBeenCalledTimes(5)

    const tomorrow = new Date()
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
    tomorrow.setUTCHours(10, 0, 0, 0)
    const followingDay = new Date(tomorrow)
    followingDay.setUTCDate(followingDay.getUTCDate() + 1)
    const noShowSeries = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        title: "Événement avec occurrence future",
        roomId,
        startsAt: tomorrow.toISOString(),
        endsAt: new Date(tomorrow.getTime() + 60 * 60_000).toISOString(),
        timeZone: "UTC",
        recurrence: { frequency: "daily", interval: 1, count: 2 },
      },
    })
    expect(noShowSeries.statusCode).toBe(201)
    const futureNoShow = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        id: noShowSeries.json().record.id,
        expectedVersion: noShowSeries.json().record.version,
        title: "Événement avec occurrence future",
        roomId,
        startsAt: tomorrow.toISOString(),
        endsAt: new Date(tomorrow.getTime() + 60 * 60_000).toISOString(),
        timeZone: "UTC",
        recurrence: { frequency: "daily", interval: 1, count: 2 },
        occurrenceOverrides: [
          {
            occurrenceStartsAt: followingDay.toISOString(),
            organizerNoShow: true,
          },
        ],
      },
    })
    expect(futureNoShow.statusCode).toBe(400)
    expect(futureNoShow.json().error.code).toBe("NO_SHOW_NOT_TODAY")
  })

  it("previews recurrence, detects room conflicts and imports iCalendar batches idempotently", async () => {
    const credentials = {
      username: "calendar-integrations-admin",
      displayName: "Administrateur calendrier",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const room = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: { name: "Salle intégrations", number: "INT-01" },
    })
    const roomId = room.json().record.id as string
    const existing = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        title: "Réunion déjà prévue",
        roomId,
        startsAt: "2026-12-15T09:00:00.000Z",
        endsAt: "2026-12-15T10:00:00.000Z",
        timeZone: "UTC",
      },
    })
    expect(existing.statusCode).toBe(201)

    const candidate = {
      title: "Nouvelle réunion",
      roomId,
      startsAt: "2026-12-15T09:30:00.000Z",
      endsAt: "2026-12-15T10:30:00.000Z",
      timeZone: "UTC",
      recurrence: { frequency: "weekly", interval: 1, count: 2 },
    }
    const preview = await app.inject({
      method: "POST",
      url: "/api/meetings/preview",
      headers,
      payload: candidate,
    })
    expect(preview.statusCode).toBe(200)
    expect(preview.json().records).toHaveLength(2)

    const conflicts = await app.inject({
      method: "POST",
      url: "/api/meetings/conflicts",
      headers,
      payload: candidate,
    })
    expect(conflicts.statusCode).toBe(200)
    expect(conflicts.json().records).toHaveLength(1)
    expect(conflicts.json().records[0]).toMatchObject({
      id: existing.json().record.id,
      title: "Réunion déjà prévue",
    })

    const importedEvent = {
      title: "Événement importé",
      roomId,
      startsAt: "2026-12-20T09:00:00.000Z",
      endsAt: "2026-12-20T10:00:00.000Z",
      timeZone: "UTC",
      externalUid: "external-calendar-event-42",
    }
    const imported = await app.inject({
      method: "POST",
      url: "/api/meetings/import",
      headers,
      payload: { meetings: [importedEvent, importedEvent] },
    })
    expect(imported.statusCode).toBe(200)
    expect(imported.json()).toEqual({ imported: 1, duplicates: 1 })
    const duplicateImport = await app.inject({
      method: "POST",
      url: "/api/meetings/import",
      headers,
      payload: { meetings: [importedEvent] },
    })
    expect(duplicateImport.json()).toEqual({ imported: 0, duplicates: 1 })
  })

  it("uses expected versions to prevent meeting updates from overwriting newer edits", async () => {
    const credentials = {
      username: "meeting-version-admin",
      displayName: "Administrateur calendrier",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const room = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: { name: "Salle versions", number: "V-01" },
    })
    const created = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        title: "Version initiale",
        roomId: room.json().record.id,
        startsAt: "2026-06-01T09:00:00.000Z",
        endsAt: "2026-06-01T10:00:00.000Z",
        timeZone: "UTC",
      },
    })
    const record = created.json().record
    const updatePayload = {
      id: record.id,
      expectedVersion: record.version,
      roomId: room.json().record.id,
      startsAt: "2026-06-01T09:00:00.000Z",
      endsAt: "2026-06-01T10:00:00.000Z",
      timeZone: "UTC",
      status: "scheduled",
    }
    const saved = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: { ...updatePayload, title: "Version B" },
    })
    expect(saved.statusCode).toBe(200)
    expect(saved.json().record.version).toBe(record.version + 1)

    const stale = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: { ...updatePayload, title: "Version A" },
    })
    expect(stale.statusCode).toBe(409)
    expect(stale.json().error).toMatchObject({
      code: "MEETING_VERSION_CONFLICT",
      details: {
        current: { title: "Version B", version: record.version + 1 },
        submitted: { title: "Version A" },
      },
    })

    const concurrentUpdates = await Promise.all(
      ["Version C", "Version D"].map((title) =>
        app.inject({
          method: "POST",
          url: "/api/meetings",
          headers,
          payload: {
            ...updatePayload,
            expectedVersion: saved.json().record.version,
            title,
          },
        }),
      ),
    )
    expect(
      concurrentUpdates.map((response) => response.statusCode).sort(),
    ).toEqual([200, 409])
  })

  it("paginates calendars without a global event-count ceiling", async () => {
    const credentials = {
      username: "unbounded-calendar-admin",
      displayName: "Administrateur calendrier",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const room = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: { name: "Salle sans plafond", number: "U-01" },
    })
    const roomId = room.json().record.id as string
    const now = new Date()
    await app.db.getRepository(ResourceRecord).save(
      Array.from({ length: 260 }, (_, index) => ({
        id: `meeting-unbounded-${index}`,
        instanceId: "default",
        kind: "meeting",
        name: `Événement ${index}`,
        data: {
          roomId,
          startsAt: "2026-06-15T09:00:00.000Z",
          endsAt: "2026-06-15T10:00:00.000Z",
          timeZone: "UTC",
        },
        version: 1,
        createdAt: now,
        updatedAt: now,
      })),
    )

    const firstPage = await app.inject({
      method: "GET",
      url:
        `/api/meetings?roomId=${roomId}&limit=200` +
        "&from=2026-06-15T00%3A00%3A00.000Z" +
        "&to=2026-06-16T00%3A00%3A00.000Z",
      headers: { cookie: headers.cookie },
    })
    expect(firstPage.statusCode).toBe(200)
    expect(firstPage.json().meta).toMatchObject({
      total: 260,
      limit: 200,
      offset: 0,
    })
    expect(firstPage.json().records).toHaveLength(200)

    const secondPage = await app.inject({
      method: "GET",
      url:
        `/api/meetings?roomId=${roomId}&limit=200&offset=200` +
        "&from=2026-06-15T00%3A00%3A00.000Z" +
        "&to=2026-06-16T00%3A00%3A00.000Z",
      headers: { cookie: headers.cookie },
    })
    expect(secondPage.statusCode).toBe(200)
    expect(secondPage.json().meta).toMatchObject({
      total: 260,
      limit: 200,
      offset: 200,
    })
    expect(secondPage.json().records).toHaveLength(60)
  })

  it("bootstraps atomically and rejects a second administrator", async () => {
    const payload = {
      username: "admin-test",
      displayName: "Administrateur de test",
      password: "A-secure-test-password-2026",
      instanceName: "Kiosque de test",
      locale: "en",
      timeZone: "Europe/Paris",
    }
    const invalidTimeZone = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: { ...payload, timeZone: "Mars/Olympus" },
    })
    expect(invalidTimeZone.statusCode).toBe(400)

    const first = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload,
    })
    expect(first.statusCode).toBe(201)
    const generalSettings = await app.db
      .getRepository(ResourceRecord)
      .findOneBy({
        id: instanceResourceId(DEFAULT_INSTANCE_ID, "instance.general"),
      })
    expect(generalSettings?.data).toMatchObject({
      instanceName: "Kiosque de test",
      locale: "en",
      timeZone: "Europe/Paris",
    })
    const status = await app.inject({
      method: "GET",
      url: "/api/auth/status",
    })
    expect(status.json().instanceName).toBe("Kiosque de test")

    const second = await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: { ...payload, username: "second-admin" },
    })
    expect(second.statusCode).toBe(409)
    expect(second.json().error.code).toBe("ALREADY_INITIALIZED")
  })

  it("updates profiles and completes a one-time password recovery flow", async () => {
    const credentials = {
      username: "profile-admin",
      displayName: "Administrateur",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const cookie = cookieFrom(login)
    const csrfToken = login.json().csrfToken as string

    const profile = await app.inject({
      method: "PUT",
      url: "/api/auth/profile",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: { displayName: "Nouvel administrateur", locale: "en" },
    })
    expect(profile.statusCode).toBe(200)
    expect(profile.json().user).toMatchObject({
      displayName: "Nouvel administrateur",
      locale: "en",
      federated: false,
    })

    const badCurrentPassword = await app.inject({
      method: "PUT",
      url: "/api/auth/profile",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        currentPassword: "incorrect-password",
        password: "A-new-secure-password-2026",
      },
    })
    expect(badCurrentPassword.statusCode).toBe(401)
    expect(badCurrentPassword.json().error.code).toBe(
      "CURRENT_PASSWORD_INVALID",
    )

    const issued = await app.inject({
      method: "POST",
      url: `/api/auth/users/${credentials.username}/password-reset`,
      headers: { cookie, "x-csrf-token": csrfToken },
    })
    expect(issued.statusCode).toBe(200)
    const resetUrl = new URL(issued.json().resetUrl as string)
    const token = new URLSearchParams(resetUrl.hash.slice(1)).get("token")
    expect(token).toBeTruthy()
    const storedToken = await app.db
      .getRepository(PasswordResetToken)
      .findOneByOrFail({ username: credentials.username })
    expect(storedToken.idHash).not.toBe(token)
    storedToken.expiresAt = new Date(Date.now() - 60_000)
    await app.db.getRepository(PasswordResetToken).save(storedToken)

    const expired = await app.inject({
      method: "POST",
      url: "/api/auth/password-reset/complete",
      payload: { token, password: "A-reset-secure-password-2026" },
    })
    expect(expired.statusCode).toBe(400)
    expect(expired.json().error.code).toBe("PASSWORD_RESET_INVALID")

    const renewed = await app.inject({
      method: "POST",
      url: `/api/auth/users/${credentials.username}/password-reset`,
      headers: { cookie, "x-csrf-token": csrfToken },
    })
    const renewedUrl = new URL(renewed.json().resetUrl as string)
    const renewedToken = new URLSearchParams(renewedUrl.hash.slice(1)).get(
      "token",
    )

    const completed = await app.inject({
      method: "POST",
      url: "/api/auth/password-reset/complete",
      payload: {
        token: renewedToken,
        password: "A-reset-secure-password-2026",
      },
    })
    expect(completed.statusCode).toBe(200)
    expect(completed.json()).toEqual({ reset: true })
    const replay = await app.inject({
      method: "POST",
      url: "/api/auth/password-reset/complete",
      payload: {
        token: renewedToken,
        password: "Another-secure-password-2026",
      },
    })
    expect(replay.statusCode).toBe(400)
    expect(replay.json().error.code).toBe("PASSWORD_RESET_INVALID")

    const oldSession = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie },
    })
    expect(oldSession.statusCode).toBe(401)
    const resetLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: "A-reset-secure-password-2026",
      },
    })
    expect(resetLogin.statusCode).toBe(200)

    const changedPassword = await app.inject({
      method: "PUT",
      url: "/api/auth/profile",
      headers: {
        cookie: cookieFrom(resetLogin),
        "x-csrf-token": resetLogin.json().csrfToken as string,
      },
      payload: {
        currentPassword: "A-reset-secure-password-2026",
        password: "A-profile-change-password-2026",
      },
    })
    expect(changedPassword.statusCode).toBe(200)
    expect(changedPassword.json().sessionInvalidated).toBe(true)
    const changedPasswordLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: "A-profile-change-password-2026",
      },
    })
    expect(changedPasswordLogin.statusCode).toBe(200)
  })

  it("locks OIDC-managed profile fields while retaining local language choice", async () => {
    const credentials = {
      username: "federated-profile-admin",
      displayName: "Compte fédéré",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    await app.db.getRepository(ResourceRecord).save({
      id: "federated-profile-identity",
      kind: "oidc-identity",
      name: credentials.username,
      data: { issuer: "https://identity.example.test" },
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const cookie = cookieFrom(login)
    const csrfToken = login.json().csrfToken as string

    const session = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie },
    })
    expect(session.json().user.federated).toBe(true)

    const rename = await app.inject({
      method: "PUT",
      url: "/api/auth/profile",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: { displayName: "Modified name" },
    })
    expect(rename.statusCode).toBe(409)
    expect(rename.json().error.code).toBe("FEDERATED_PROFILE_LOCKED")

    const changePassword = await app.inject({
      method: "PUT",
      url: "/api/auth/profile",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        currentPassword: credentials.password,
        password: "A-new-secure-password-2026",
      },
    })
    expect(changePassword.statusCode).toBe(409)
    expect(changePassword.json().error.code).toBe("FEDERATED_PASSWORD_LOCKED")

    const locale = await app.inject({
      method: "PUT",
      url: "/api/auth/profile",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: { locale: "en" },
    })
    expect(locale.statusCode).toBe(200)
    expect(locale.json().user.locale).toBe("en")
  })

  it("upgrades a V1 scrypt password hash after successful login", async () => {
    const username = "legacy-admin"
    const password = "A-secure-test-password-2026"
    const salt = randomBytes(16).toString("hex")
    await app.db.getRepository(User).save({
      username,
      displayName: "Compte historique",
      passwordHash: `scrypt$${salt}$${scryptSync(password, salt, 64).toString("hex")}`,
      role: "admin",
      permissions: [],
      groupIds: [],
      disabled: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    const createdAt = new Date()
    await app.db.getRepository(InstanceMembership).save({
      instanceId: "default",
      username,
      role: "admin",
      permissions: [],
      groupIds: [],
      disabled: false,
      createdAt,
      updatedAt: createdAt,
    })

    const response = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username, password },
    })

    expect(response.statusCode).toBe(200)
    const upgraded = await app.db
      .getRepository(User)
      .findOneByOrFail({ username })
    expect(upgraded.passwordHash).toMatch(/^\$argon2id\$/)
  })

  it("uses an HttpOnly session and enforces CSRF on mutations", async () => {
    const credentials = {
      username: "admin-test",
      displayName: "Administrateur de test",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })

    const invalid = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: credentials.username, password: "incorrect" },
    })
    expect(invalid.statusCode).toBe(401)

    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    expect(login.statusCode).toBe(200)
    expect(String(login.headers["set-cookie"])).toContain("HttpOnly")
    const cookie = cookieFrom(login)
    const csrfToken = login.json().csrfToken as string

    const withoutCsrf = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: { cookie },
      payload: { name: "Salle test", number: "T-01" },
    })
    expect(withoutCsrf.statusCode).toBe(403)
    expect(withoutCsrf.json().error.code).toBe("CSRF_REQUIRED")

    const invalidCsrf = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: { cookie, "x-csrf-token": "incorrect-token" },
      payload: { name: "Salle test", number: "T-INVALID" },
    })
    expect(invalidCsrf.statusCode).toBe(403)
    expect(invalidCsrf.json().error.code).toBe("CSRF_INVALID")

    const created = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: { name: "Salle test", number: "T-01" },
    })
    expect(created.statusCode).toBe(201)
    const roomId = created.json().record.id as string

    const updated = await app.inject({
      method: "PUT",
      url: `/api/rooms/${roomId}`,
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        name: "Salle Atlas",
        number: "T-02",
        location: "Bâtiment A",
        groupIds: [],
      },
    })
    expect(updated.statusCode).toBe(200)
    expect(updated.json().record).toMatchObject({
      id: roomId,
      name: "Salle Atlas",
      data: { number: "T-02", location: "Bâtiment A", groupIds: [] },
    })

    const list = await app.inject({
      method: "GET",
      url: "/api/rooms",
      headers: { cookie },
    })
    expect(list.statusCode).toBe(200)
    expect(list.json().records).toHaveLength(1)
    expect(list.json().records[0]).toMatchObject({
      id: roomId,
      name: "Salle Atlas",
      data: { number: "T-02", location: "Bâtiment A", groupIds: [] },
    })
  })

  it("creates, updates, and validates reusable layout templates", async () => {
    const credentials = {
      username: "template-admin",
      displayName: "Administrateur des modèles",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const data = {
      schemaVersion: 1,
      format: "landscape",
      layoutMode: "freeform",
      displayTemplate: "classic",
      screenComposition: "calendar",
      resolution: { width: 1920, height: 1080 },
      widgets: [
        {
          id: "c2a8d748-93d4-45b6-9a49-c6310844100a",
          type: "clock",
          name: "Horloge",
          x: 0,
          y: 0,
          width: 20,
          height: 20,
          zIndex: 0,
          lowVision: false,
          config: {},
        },
      ],
    }
    const created = await app.inject({
      method: "POST",
      url: "/api/templates",
      headers,
      payload: { name: "Accueil", data },
    })
    expect(created.statusCode, JSON.stringify(created.json())).toBe(201)
    const templateId = created.json().record.id as string
    expect(created.json().record.data).toEqual(data)
    const listed = await app.inject({
      method: "GET",
      url: "/api/templates",
      headers: { cookie: headers.cookie },
    })
    expect(listed.statusCode).toBe(200)
    expect(listed.json().records).toHaveLength(1)
    const detail = await app.inject({
      method: "GET",
      url: `/api/templates/${templateId}`,
      headers: { cookie: headers.cookie },
    })
    expect(detail.statusCode).toBe(200)
    expect(detail.json().record).toMatchObject({ id: templateId, data })

    const updatedData = {
      ...data,
      widgets: [{ ...data.widgets[0], name: "Horloge principale" }],
    }
    const updated = await app.inject({
      method: "POST",
      url: "/api/templates",
      headers,
      payload: {
        id: templateId,
        name: "Accueil principal",
        data: updatedData,
      },
    })
    expect(updated.statusCode).toBe(200)
    expect(updated.json().record).toMatchObject({
      id: templateId,
      name: "Accueil principal",
      version: 2,
      data: updatedData,
    })

    const invalid = await app.inject({
      method: "POST",
      url: "/api/templates",
      headers,
      payload: {
        name: "Hors limites",
        data: {
          ...data,
          widgets: [{ ...data.widgets[0], x: 90 }],
        },
      },
    })
    expect(invalid.statusCode).toBe(400)
  })

  it("publishes an immutable layout snapshot while later edits remain drafts", async () => {
    const credentials = {
      username: "layout-publisher",
      displayName: "Administrateur des layouts",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const data = {
      schemaVersion: 1,
      format: "landscape",
      displayTemplate: "classic",
      screenComposition: "calendar",
      resolution: { width: 1920, height: 1080 },
      widgets: [
        {
          id: "c2a8d748-93d4-45b6-9a49-c6310844100a",
          type: "clock",
          name: "Horloge publiée",
          x: 0,
          y: 0,
          width: 20,
          height: 20,
          zIndex: 0,
          lowVision: false,
          config: {},
        },
      ],
      state: "active",
    }
    const created = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers,
      payload: { name: "Accueil", data },
    })
    expect(created.statusCode).toBe(201)
    expect(created.json().record.data.state).toBe("active")
    expect(created.json().record.publishedData).toEqual(created.json().record.data)
    const id = created.json().record.id as string
    const published = await app.inject({
      method: "POST",
      url: `/api/layouts/${id}/publish`,
      headers,
    })
    expect(published.statusCode).toBe(200)
    expect(published.json().record).toMatchObject({
      publishedName: "Accueil",
      publishedVersion: 1,
      publishedData: { ...data, state: "active" },
      publishedAt: expect.any(String),
    })

    const updatedData = {
      ...data,
      widgets: [{ ...data.widgets[0], name: "Horloge brouillon" }],
    }
    const updated = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers,
      payload: { id, version: 1, name: "Accueil modifié", data: updatedData },
    })
    expect(updated.statusCode).toBe(200)
    expect(updated.json().record).toMatchObject({
      name: "Accueil modifié",
      version: 2,
      data: { ...updatedData, state: "active" },
      publishedData: { ...updatedData, state: "active" },
      publishedName: "Accueil modifié",
      publishedVersion: 2,
    })

    const staleUpdate = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers,
      payload: {
        id,
        version: 1,
        name: "Modification obsolète",
        data,
      },
    })
    expect(staleUpdate.statusCode).toBe(409)
    expect(staleUpdate.json().error.code).toBe("RESOURCE_VERSION_CONFLICT")
    expect(await app.db.getRepository(ResourceRecord).findOneBy({
        id,
        instanceId: "default",
      })).toMatchObject({
      name: "Accueil modifié",
      version: 2,
      data: { ...updatedData, state: "active" },
    })

    const latestUpdate = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers,
      payload: { id, version: 2, name: "Accueil modifié", data: updatedData },
    })
    expect(latestUpdate.statusCode).toBe(200)
    expect(latestUpdate.json().record).toMatchObject({
      name: "Accueil modifié",
      version: 3,
      data: { ...updatedData, state: "active" },
      publishedName: "Accueil modifié",
      publishedVersion: 3,
      publishedData: { ...updatedData, state: "active" },
    })

    const concurrentUpdates = await Promise.all(
      ["Concurrent A", "Concurrent B"].map((name) =>
        app.inject({
          method: "POST",
          url: "/api/layouts",
          headers,
          payload: { id, version: 3, name, data: updatedData },
        }),
      ),
    )
    expect(
      concurrentUpdates.map((response) => response.statusCode).sort(),
    ).toEqual([200, 409])
    const afterConcurrentUpdates = await app.db
      .getRepository(ResourceRecord)
      .findOneBy({ id, instanceId: "default" })
    expect(afterConcurrentUpdates?.version).toBe(4)
    expect(["Concurrent A", "Concurrent B"]).toContain(
      afterConcurrentUpdates?.name,
    )
  })

  it("deletes a layout and atomically unassigns its screens", async () => {
    const credentials = {
      username: "layout-deleter",
      displayName: "Administrateur des layouts",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const now = new Date()
    const layoutId = randomUUID()
    const screenId = randomUUID()
    await app.db.getRepository(ResourceRecord).save([
      {
        id: layoutId,
        instanceId: "default",
        kind: "layout",
        name: "Layout à supprimer",
        data: { state: "draft" },
        version: 1,
        publishedData: null,
        publishedName: null,
        publishedVersion: null,
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: screenId,
        instanceId: "default",
        kind: "screen",
        name: "Écran affecté",
        data: { layoutId, currentLayoutId: layoutId },
        version: 1,
        publishedData: null,
        publishedName: null,
        publishedVersion: null,
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ])

    const response = await app.inject({
      method: "DELETE",
      url: `/api/layouts/${layoutId}`,
      headers,
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ removed: true })
    expect(
      await app.db
        .getRepository(ResourceRecord)
        .findOneBy({ id: layoutId, instanceId: "default" }),
    ).toBeNull()
    expect(
      await app.db
        .getRepository(ResourceRecord)
        .findOneBy({ id: screenId, instanceId: "default" }),
    ).toMatchObject({
      version: 2,
      data: { layoutId: null, currentLayoutId: null },
    })
  })

  it("publishes a room-based wayfinding layout and persists it on a screen", async () => {
    const credentials = {
      username: "wayfinding-publisher",
      displayName: "Administrateur wayfinding",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const room = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: { name: "Bibliothèque", number: "B-12", location: "Aile est" },
    })
    expect(room.statusCode).toBe(201)
    const roomId = room.json().record.id as string
    const saved = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers,
      payload: {
        name: "Orientation bibliothèque",
        data: {
          format: "landscape",
          layoutMode: "flow",
          screenComposition: "mixed",
          resolution: { width: 1920, height: 1080 },
          widgets: [
            {
              id: "c2a8d748-93d4-45b6-9a49-c6310844100a",
              type: "wayfinding",
              name: "Bibliothèque",
              x: 4,
              y: 8,
              width: 92,
              height: 80,
              zIndex: 0,
              locked: true,
              flowOrder: 0,
              columnSpan: 12,
              config: { roomId, direction: "left" },
            },
          ],
        },
      },
    })
    expect(saved.statusCode).toBe(201)
    expect(saved.json().record.data.state).toBe("active")
    const layoutId = saved.json().record.id as string
    const published = await app.inject({
      method: "POST",
      url: `/api/layouts/${layoutId}/publish`,
      headers,
    })
    expect(published.statusCode).toBe(200)
    expect(published.json().record.publishedData.widgets[0].config).toEqual({
      roomId,
      direction: "left",
    })
    const screen = await app.inject({
      method: "POST",
      url: "/api/screens",
      headers,
      payload: { name: "Hallway display", roomId },
    })
    expect(screen.statusCode).toBe(201)
    const assigned = await app.inject({
      method: "PUT",
      url: `/api/screens/${screen.json().record.id}`,
      headers,
      payload: { name: "Hallway display", roomId, layoutId },
    })
    expect(assigned.statusCode).toBe(200)
    expect(assigned.json().record.data).toMatchObject({ roomId, layoutId })
  })

  it("validates external playlist items against the media source allowlist", async () => {
    const credentials = {
      username: "external-playlist-admin",
      displayName: "Admin sources externes",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const group = await app.inject({
      method: "POST",
      url: "/api/auth/groups",
      headers,
      payload: {
        name: "Playlist target group",
        data: { description: "", permissions: [] },
      },
    })
    expect(group.statusCode).toBe(201)
    const screen = await app.inject({
      method: "POST",
      url: "/api/screens",
      headers,
      payload: { name: "Playlist target screen" },
    })
    expect(screen.statusCode).toBe(201)
    const valid = await app.inject({
      method: "POST",
      url: "/api/playlists",
      headers,
      payload: {
        name: "Playlist externe",
        data: {
          items: [
            {
              id: "6c3ac10d-4aee-4b1d-a365-9b7bc512d286",
              url: "https://youtu.be/abcdefghijk",
              order: 0,
              durationSeconds: 60,
            },
          ],
          screenIds: [screen.json().record.id],
          groupIds: [group.json().record.id],
        },
      },
    })
    expect(valid.statusCode).toBe(201)
    const playlistId = valid.json().record.id as string
    const publication = await app.inject({
      method: "POST",
      url: `/api/playlists/${playlistId}/publish`,
      headers,
    })
    expect(publication.statusCode).toBe(200)
    expect(publication.json().record).toMatchObject({
      publishedName: "Playlist externe",
      publishedVersion: 1,
      publishedData: {
        ...valid.json().record.data,
        state: "published",
      },
    })
    const changed = await app.inject({
      method: "POST",
      url: "/api/playlists",
      headers,
      payload: {
        id: playlistId,
        name: "Playlist modifiée",
        data: {
          items: [
            {
              id: "6c3ac10d-4aee-4b1d-a365-9b7bc512d286",
              url: "https://youtu.be/abcdefghijk",
              order: 0,
              durationSeconds: 120,
            },
          ],
          screenIds: [screen.json().record.id],
          groupIds: [group.json().record.id],
        },
      },
    })
    expect(changed.statusCode).toBe(200)
    expect(changed.json().record.publishedData.items[0].durationSeconds).toBe(
      60,
    )
    expect(changed.json().record.publishedName).toBe("Playlist externe")
    const unpublish = await app.inject({
      method: "POST",
      url: `/api/playlists/${playlistId}/unpublish`,
      headers,
    })
    expect(unpublish.statusCode).toBe(200)
    expect(unpublish.json().record.publishedData).toBeNull()
    const invalidTarget = await app.inject({
      method: "POST",
      url: "/api/playlists",
      headers,
      payload: {
        name: "Playlist ciblée invalide",
        data: {
          items: [
            {
              id: "9eac7232-92e8-485d-acdf-2edbcf647535",
              url: "https://youtu.be/abcdefghijk",
              order: 0,
            },
          ],
          groupIds: ["00000000-0000-4000-8000-000000000001"],
        },
      },
    })
    expect(invalidTarget.statusCode).toBe(400)
    expect(invalidTarget.json().error.code).toBe("PLAYLIST_GROUP_INVALID")
    const invalid = await app.inject({
      method: "POST",
      url: "/api/playlists",
      headers,
      payload: {
        name: "Playlist bloquée",
        data: {
          items: [
            {
              id: "9eac7232-92e8-485d-acdf-2edbcf647535",
              url: "https://untrusted.example/video.mp4",
              order: 0,
            },
          ],
        },
      },
    })
    expect(invalid.statusCode).toBe(400)
  })

  it("retires transformed media import while preserving standard upload", async () => {
    const credentials = {
      username: "assets-admin",
      displayName: "Admin médias",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const response = await app.inject({
      method: "POST",
      url: "/api/assets/import",
      headers: {
        cookie: cookieFrom(login),
        "x-csrf-token": login.json().csrfToken as string,
      },
    })
    expect(response.statusCode).toBe(410)
    expect(response.json().error.code).toBe("IMPORT_TRANSFORM_UNAVAILABLE")
  })

  it("rejects screen assignments to missing rooms or layouts", async () => {
    const credentials = {
      username: "screen-assignment-admin",
      displayName: "Administrateur des écrans",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const room = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: { name: "Salle valide", number: "OK-01" },
    })
    const layout = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers,
      payload: {
        name: "Layout valide",
        data: {
          schemaVersion: 1,
          format: "landscape",
          resolution: { width: 1920, height: 1080 },
          widgets: [],
        },
      },
    })
    expect(room.statusCode).toBe(201)
    expect(layout.statusCode).toBe(201)
    const roomId = room.json().record.id as string
    const layoutId = layout.json().record.id as string
    const screen = await app.inject({
      method: "POST",
      url: "/api/screens",
      headers,
      payload: {
        name: "Écran valide",
        roomId,
        layoutId,
        displaySettings: { lowVision: true, theme: "light", logoBanner: true },
      },
    })
    expect(screen.statusCode).toBe(201)
    const screenId = screen.json().record.id as string
    expect(screen.json().record.data.displaySettings).toEqual({
      lowVision: true,
      theme: "light",
      logoBanner: true,
    })

    const invalidRoomCreate = await app.inject({
      method: "POST",
      url: "/api/screens",
      headers,
      payload: {
        name: "Écran avec salle invalide",
        roomId: "c071b91f-2c55-40fa-8cb7-ec887ac5b33d",
      },
    })
    expect(invalidRoomCreate.statusCode).toBe(404)
    expect(invalidRoomCreate.json().error.code).toBe("ROOM_NOT_FOUND")

    const invalidLayoutCreate = await app.inject({
      method: "POST",
      url: "/api/screens",
      headers,
      payload: {
        name: "Écran avec layout invalide",
        layoutId: "c071b91f-2c55-40fa-8cb7-ec887ac5b33d",
      },
    })
    expect(invalidLayoutCreate.statusCode).toBe(404)
    expect(invalidLayoutCreate.json().error.code).toBe("LAYOUT_NOT_FOUND")

    const invalidAssignmentUpdate = await app.inject({
      method: "PUT",
      url: `/api/screens/${screenId}`,
      headers,
      payload: {
        name: "Écran valide",
        roomId: null,
        layoutId: "c071b91f-2c55-40fa-8cb7-ec887ac5b33d",
      },
    })
    expect(invalidAssignmentUpdate.statusCode).toBe(404)
    expect(invalidAssignmentUpdate.json().error.code).toBe("LAYOUT_NOT_FOUND")
    const unchanged = await app.inject({
      method: "GET",
      url: `/api/screens/${screenId}`,
      headers: { cookie: headers.cookie },
    })
    expect(unchanged.statusCode).toBe(200)
    expect(unchanged.json().record.data).toMatchObject({ roomId, layoutId })

    const renamedScreen = await app.inject({
      method: "PUT",
      url: `/api/screens/${screenId}`,
      headers,
      payload: { name: "Machine accueil" },
    })
    expect(renamedScreen.statusCode).toBe(200)
    expect(renamedScreen.json().record.name).toBe("Machine accueil")

    const updatedDisplaySettings = await app.inject({
      method: "PUT",
      url: `/api/screens/${screenId}`,
      headers,
      payload: {
        name: "Machine accueil",
        displaySettings: { lowVision: false, theme: "institutional" },
      },
    })
    expect(updatedDisplaySettings.statusCode).toBe(200)
    expect(updatedDisplaySettings.json().record.data).toMatchObject({
      roomId,
      layoutId,
      displaySettings: { lowVision: false, theme: "institutional" },
    })
    const invalidDisplaySettings = await app.inject({
      method: "PUT",
      url: `/api/screens/${screenId}`,
      headers,
      payload: {
        name: "Machine accueil",
        displaySettings: { lowVision: false, theme: "neon" },
      },
    })
    expect(invalidDisplaySettings.statusCode).toBe(400)

    const meeting = {
      title: "Réunion de validation",
      roomId,
      startsAt: "2026-06-10T09:00:00.000Z",
      endsAt: "2026-06-10T10:00:00.000Z",
      timeZone: "Europe/Paris",
    }
    const invalidMeetingLayout = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        ...meeting,
        layoutId: "c071b91f-2c55-40fa-8cb7-ec887ac5b33d",
      },
    })
    expect(invalidMeetingLayout.statusCode).toBe(400)
    expect(invalidMeetingLayout.json().error.code).toBe("LAYOUT_INVALID")

    const invalidMeetingDuration = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        ...meeting,
        startsAt: meeting.endsAt,
        endsAt: meeting.startsAt,
      },
    })
    expect(invalidMeetingDuration.statusCode).toBe(400)
    const hiddenMeeting = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        ...meeting,
        title: "Réunion non diffusée",
        displayOnScreens: false,
      },
    })
    expect(hiddenMeeting.statusCode).toBe(201)
    expect(hiddenMeeting.json().record.data.displayOnScreens).toBe(false)
    const legacyMeetingUpdate = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        ...meeting,
        id: hiddenMeeting.json().record.id,
        expectedVersion: 1,
        title: "Réunion non diffusée modifiée",
      },
    })
    expect(legacyMeetingUpdate.statusCode).toBe(200)
    expect(legacyMeetingUpdate.json().record.data.displayOnScreens).toBe(false)
  })

  it("filters asset pages and technical logs by their requested criteria", async () => {
    const credentials = {
      username: "resource-filter-admin",
      displayName: "Administrateur des ressources",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const cookie = cookieFrom(login)
    const now = new Date()
    const assetRepository = app.db.getRepository(Asset)
    for (const [id, originalName, index] of [
      ["b71a98e5-04c7-44bf-9645-3e74e88d7d21", "poster-été.png", 0],
      ["d42e9c5e-7f7f-4caa-b21c-d6882988a024", "poster-hiver.png", 1],
      ["88eb482e-a59d-4f91-9d1f-066fe188ec5d", "plan-salle.pdf", 2],
    ] as const) {
      await assetRepository.save({
        id,
        instanceId: "default",
        originalName,
        storedName: `${id}.bin`,
        mime: originalName.endsWith(".pdf") ? "application/pdf" : "image/png",
        size: 128,
        sha256: "a".repeat(64),
        status: "ready",
        metadata: {},
        createdAt: new Date(now.getTime() + index),
        updatedAt: new Date(now.getTime() + index),
      })
    }
    const matchingAssets = await app.inject({
      method: "GET",
      url: "/api/assets?search=POSTER&limit=1&offset=0",
      headers: { cookie },
    })
    expect(matchingAssets.statusCode).toBe(200)
    expect(matchingAssets.json().meta.total).toBe(2)
    expect(matchingAssets.json().records).toHaveLength(1)

    const logRepository = app.db.getRepository(LogEntry)
    const baseTime = new Date("2026-10-12T08:00:00.000Z")
    await logRepository.save([
      {
        id: "7a2bf52b-422f-4f26-a04e-cdad27bdc2b1",
        instanceId: "default",
        level: "error",
        source: "player-renderer",
        message: "Impossible de charger le layout",
        context: {},
        createdAt: baseTime,
      },
      {
        id: "1e54ab7a-e17c-463a-a3f5-c22552d5d97d",
        instanceId: "default",
        level: "info",
        source: "player-renderer",
        message: "Layout chargé",
        context: {},
        createdAt: new Date(baseTime.getTime() + 60_000),
      },
      {
        id: "54f18d7c-3ecc-4e1d-9e95-425284f57498",
        instanceId: "default",
        level: "error",
        source: "api",
        message: "Échec du traitement",
        context: {},
        createdAt: new Date(baseTime.getTime() + 3_600_000),
      },
    ])
    const matchingLogs = await app.inject({
      method: "GET",
      url: "/api/logs?level=error&source=player&search=layout&from=2026-10-12T08%3A00%3A00.000Z&to=2026-10-12T09%3A00%3A00.000Z",
      headers: { cookie },
    })
    expect(matchingLogs.statusCode).toBe(200)
    expect(matchingLogs.json().meta.total).toBe(1)
    expect(matchingLogs.json().records[0].id).toBe(
      "7a2bf52b-422f-4f26-a04e-cdad27bdc2b1",
    )

    const diagnostic = await app.inject({
      method: "POST",
      url: "/api/logs",
      headers: {
        cookie,
        "x-csrf-token": login.json().csrfToken as string,
      },
      payload: {
        level: "error",
        source: "player",
        message: "diagnostic-redaction Bearer token-123 password=secret-123",
        context: {
          accessToken: "token-456",
          nested: { safe: "visible", clientSecret: "secret-456" },
        },
      },
    })
    expect(diagnostic.statusCode).toBe(201)
    expect(diagnostic.json().record.message).toContain("Bearer [REDACTED]")
    expect(diagnostic.json().record.message).toContain("password=[REDACTED]")
    expect(diagnostic.json().record.context).toEqual({
      accessToken: "[REDACTED]",
      nested: { safe: "visible", clientSecret: "[REDACTED]" },
    })

    const invalidLogRange = await app.inject({
      method: "GET",
      url: "/api/logs?from=2026-10-12T09%3A00%3A00.000Z&to=2026-10-12T08%3A00%3A00.000Z",
      headers: { cookie },
    })
    expect(invalidLogRange.statusCode).toBe(400)
  })

  it("validates and reloads general instance settings", async () => {
    const credentials = {
      username: "settings-admin",
      displayName: "Administrateur des réglages",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    await app.db.getRepository(ResourceRecord).save({
      id: instanceResourceId("default", "instance.general"),
      instanceId: "default",
      kind: "setting",
      name: "Réglages généraux",
      data: {
        instanceName: "Digital Kiosk",
        locale: "fr",
        timeZone: "",
        legacyWeatherConfig: { city: "Paris" },
      },
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    const invalid = await app.inject({
      method: "PUT",
      url: "/api/system/kv/instance.general",
      headers,
      payload: {
        instanceName: "Digital Kiosk",
        locale: "fr",
        timeZone: "Invalid/Timezone",
      },
    })
    expect(invalid.statusCode).toBe(400)
    expect(invalid.json().error.fieldErrors).toMatchObject({
      timeZone: expect.any(String),
    })

    const saved = await app.inject({
      method: "PUT",
      url: "/api/system/kv/instance.general",
      headers,
      payload: {
        instanceName: "Digital Kiosk",
        locale: "en",
        timeZone: "Europe/Paris",
        weatherLocation: {
          id: 2988507,
          name: "Paris",
          country: "France",
          latitude: 48.8566,
          longitude: 2.3522,
        },
      },
    })
    expect(saved.statusCode).toBe(200)
    expect(saved.json().value.legacyWeatherConfig).toEqual({ city: "Paris" })
    expect(saved.json().value.weatherLocation).toEqual({
      id: 2988507,
      name: "Paris",
      country: "France",
      latitude: 48.8566,
      longitude: 2.3522,
    })
    expect(saved.json().value.logoBanner).toMatchObject({
      enabled: false,
      caption: "",
      logos: [],
    })
    const settings = await app.inject({
      method: "GET",
      url: "/api/settings",
      headers: { cookie: headers.cookie },
    })
    expect(settings.json()).toMatchObject({
      instanceName: "Digital Kiosk",
      locale: "en",
      timeZone: "Europe/Paris",
      weatherLocation: {
        id: 2988507,
        name: "Paris",
        country: "France",
        latitude: 48.8566,
        longitude: 2.3522,
      },
    })
    const publicAuthStatus = await app.inject({
      method: "GET",
      url: "/api/auth/status",
    })
    expect(publicAuthStatus.json()).toMatchObject({
      initialized: true,
      instanceName: "Digital Kiosk",
    })
    const instanceNames = await app.inject({
      method: "GET",
      url: "/api/auth/instances",
      headers: { cookie: headers.cookie },
    })
    expect(instanceNames.json().records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "default",
          name: "Digital Kiosk",
        }),
      ]),
    )
    const otherInstance = await app.inject({
      method: "POST",
      url: "/api/auth/instances",
      headers,
      payload: { name: "Production" },
    })
    expect(otherInstance.statusCode).toBe(201)
    const duplicateRename = await app.inject({
      method: "PUT",
      url: "/api/system/kv/instance.general",
      headers,
      payload: {
        instanceName: "production",
        locale: "en",
        timeZone: "Europe/Paris",
      },
    })
    expect(duplicateRename.statusCode).toBe(409)
    expect(duplicateRename.json().error.code).toBe("INSTANCE_NAME_CONFLICT")
    const defaultAlerts = await app.inject({
      method: "GET",
      url: "/api/alerts/config",
      headers: { cookie: headers.cookie },
    })
    expect(defaultAlerts.statusCode).toBe(200)
    expect(defaultAlerts.json().config).toEqual({
      offlineAfterSeconds: 300,
      storageWarningPercent: 85,
    })
    const savedAlerts = await app.inject({
      method: "PUT",
      url: "/api/alerts/config",
      headers,
      payload: {
        offlineAfterSeconds: 600,
        storageWarningPercent: 80,
        cpuWarningPercent: 70,
      },
    })
    expect(savedAlerts.statusCode).toBe(200)
    const reloadedAlerts = await app.inject({
      method: "GET",
      url: "/api/alerts/config",
      headers: { cookie: headers.cookie },
    })
    expect(reloadedAlerts.json().config).toEqual({
      offlineAfterSeconds: 600,
      storageWarningPercent: 80,
    })
  })

  it("limits API keys to their scopes and enforces revocation", async () => {
    const credentials = {
      username: "api-key-admin",
      displayName: "Administrateur des clés",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const created = await app.inject({
      method: "POST",
      url: "/api/auth/api-keys",
      headers,
      payload: {
        ownerId: "integration-test",
        scopes: ["rooms:read"],
      },
    })
    expect(created.statusCode).toBe(201)
    const { credential, token } = created.json() as {
      credential: { id: string }
      token: string
    }
    const allowed = await app.inject({
      method: "GET",
      url: "/api/rooms",
      headers: { authorization: `Bearer ${token}` },
    })
    expect(allowed.statusCode).toBe(200)
    const denied = await app.inject({
      method: "GET",
      url: "/api/screens",
      headers: { authorization: `Bearer ${token}` },
    })
    expect(denied.statusCode).toBe(403)
    const listed = await app.inject({
      method: "GET",
      url: "/api/auth/api-keys",
      headers: { cookie: headers.cookie },
    })
    expect(listed.statusCode).toBe(200)
    expect(listed.json().records[0]).not.toHaveProperty("token")
    const revoked = await app.inject({
      method: "DELETE",
      url: `/api/auth/api-keys/${credential.id}`,
      headers,
    })
    expect(revoked.statusCode).toBe(200)
    const revokedAccess = await app.inject({
      method: "GET",
      url: "/api/rooms",
      headers: { authorization: `Bearer ${token}` },
    })
    expect(revokedAccess.statusCode).toBe(401)
  })

  it("revokes active sessions when an administrator disables a user", async () => {
    const credentials = {
      username: "session-admin",
      displayName: "Administrateur des sessions",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const adminLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const adminHeaders = {
      cookie: cookieFrom(adminLogin),
      "x-csrf-token": adminLogin.json().csrfToken as string,
    }
    const created = await app.inject({
      method: "POST",
      url: "/api/auth/users",
      headers: adminHeaders,
      payload: {
        username: "disabled-user",
        displayName: "Compte à désactiver",
        password: "A-secure-user-password-2026",
        role: "viewer",
        permissions: [],
        groupIds: [],
      },
    })
    expect(created.statusCode).toBe(201)
    const userLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: "disabled-user",
        password: "A-secure-user-password-2026",
      },
    })
    const userCookie = cookieFrom(userLogin)
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/api/auth/session",
          headers: { cookie: userCookie },
        })
      ).statusCode,
    ).toBe(200)
    const disabled = await app.inject({
      method: "PUT",
      url: "/api/auth/users/disabled-user",
      headers: adminHeaders,
      payload: { disabled: true },
    })
    expect(disabled.statusCode).toBe(200)
    const rejectedSession = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie: userCookie },
    })
    expect(rejectedSession.statusCode).toBe(401)
  })

  it("manages custom roles without allowing changes to system roles", async () => {
    const credentials = {
      username: "custom-role-admin",
      displayName: "Administrateur des rôles",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const adminLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const adminHeaders = {
      cookie: cookieFrom(adminLogin),
      "x-csrf-token": adminLogin.json().csrfToken as string,
    }
    const customRole = await app.inject({
      method: "POST",
      url: "/api/auth/roles",
      headers: adminHeaders,
      payload: {
        id: "room-editor",
        name: "Éditeur de salles",
        permissions: ["rooms:read", "rooms:write"],
      },
    })
    expect(customRole.statusCode).toBe(201)
    const longCustomRole = await app.inject({
      method: "POST",
      url: "/api/auth/roles",
      headers: adminHeaders,
      payload: {
        id: "content-review-and-scheduling",
        name: "Contenu et planification",
        permissions: ["meetings:read"],
      },
    })
    expect(longCustomRole.statusCode).toBe(201)
    const protectedSystemRole = await app.inject({
      method: "POST",
      url: "/api/auth/roles",
      headers: adminHeaders,
      payload: {
        id: "admin",
        name: "Faux administrateur",
        permissions: ["*"],
      },
    })
    expect(protectedSystemRole.statusCode).toBe(400)

    const createdUser = await app.inject({
      method: "POST",
      url: "/api/auth/users",
      headers: adminHeaders,
      payload: {
        username: "room-editor-user",
        displayName: "Éditeur de salles",
        password: "A-secure-user-password-2026",
        role: "room-editor",
        permissions: [],
        groupIds: [],
      },
    })
    expect(createdUser.statusCode).toBe(201)
    const userLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: "room-editor-user",
        password: "A-secure-user-password-2026",
      },
    })
    const userHeaders = {
      cookie: cookieFrom(userLogin),
      "x-csrf-token": userLogin.json().csrfToken as string,
    }
    const canWriteRooms = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: userHeaders,
      payload: { name: "Salle personnalisée", number: "CUSTOM-01" },
    })
    expect(canWriteRooms.statusCode).toBe(201)
    const cannotWriteScreens = await app.inject({
      method: "POST",
      url: "/api/screens",
      headers: userHeaders,
      payload: { name: "Écran interdit" },
    })
    expect(cannotWriteScreens.statusCode).toBe(403)

    const inUseRole = await app.inject({
      method: "DELETE",
      url: "/api/auth/roles/room-editor",
      headers: adminHeaders,
    })
    expect(inUseRole.statusCode).toBe(409)
    const updatedRole = await app.inject({
      method: "PUT",
      url: "/api/auth/roles/room-editor",
      headers: adminHeaders,
      payload: {
        name: "Éditeur en lecture seule",
        permissions: ["rooms:read"],
      },
    })
    expect(updatedRole.statusCode).toBe(200)
    const revokedPermission = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: userHeaders,
      payload: { name: "Salle bloquée", number: "CUSTOM-02" },
    })
    expect(revokedPermission.statusCode).toBe(403)

    const deletedUser = await app.inject({
      method: "DELETE",
      url: "/api/auth/users/room-editor-user",
      headers: adminHeaders,
    })
    expect(deletedUser.statusCode).toBe(200)
    const deletedRole = await app.inject({
      method: "DELETE",
      url: "/api/auth/roles/room-editor",
      headers: adminHeaders,
    })
    expect(deletedRole.statusCode).toBe(200)
    const deletedLongRole = await app.inject({
      method: "DELETE",
      url: "/api/auth/roles/content-review-and-scheduling",
      headers: adminHeaders,
    })
    expect(deletedLongRole.statusCode).toBe(200)
  })

  it("enforces viewer role permissions on protected administrative routes", async () => {
    const credentials = {
      username: "permission-admin",
      displayName: "Administrateur permissions",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const adminLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const adminCookie = cookieFrom(adminLogin)
    const adminCsrf = adminLogin.json().csrfToken as string
    const groupResponse = await app.inject({
      method: "POST",
      url: "/api/auth/groups",
      headers: { cookie: adminCookie, "x-csrf-token": adminCsrf },
      payload: {
        name: "Gestionnaires des salles",
        data: {
          description: "Permission héritée pour le test.",
          permissions: ["rooms:write", "security:write"],
        },
      },
    })
    expect(groupResponse.statusCode).toBe(201)
    const inheritedGroupId = groupResponse.json().record.id as string
    const wildcardGroup = await app.inject({
      method: "POST",
      url: "/api/auth/groups",
      headers: { cookie: adminCookie, "x-csrf-token": adminCsrf },
      payload: { name: "Groupe invalide", data: { permissions: ["*"] } },
    })
    expect(wildcardGroup.statusCode).toBe(400)
    const createUser = await app.inject({
      method: "POST",
      url: "/api/auth/users",
      headers: { cookie: adminCookie, "x-csrf-token": adminCsrf },
      payload: {
        username: "read-only-viewer",
        displayName: "Lecteur de test",
        password: "A-secure-viewer-password-2026",
        role: "viewer",
        permissions: [],
        groupIds: [],
      },
    })
    expect(createUser.statusCode).toBe(201)
    const createGroupMember = await app.inject({
      method: "POST",
      url: "/api/auth/users",
      headers: { cookie: adminCookie, "x-csrf-token": adminCsrf },
      payload: {
        username: "group-room-writer",
        displayName: "Gestionnaire de salle",
        password: "A-secure-group-password-2026",
        role: "viewer",
        permissions: [],
        groupIds: [inheritedGroupId],
      },
    })
    expect(createGroupMember.statusCode).toBe(201)

    const viewerLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: "read-only-viewer",
        password: "A-secure-viewer-password-2026",
      },
    })
    const viewerCookie = cookieFrom(viewerLogin)
    const viewerCsrf = viewerLogin.json().csrfToken as string

    const canReadRooms = await app.inject({
      method: "GET",
      url: "/api/rooms",
      headers: { cookie: viewerCookie },
    })
    expect(canReadRooms.statusCode).toBe(200)
    const canReadScreens = await app.inject({
      method: "GET",
      url: "/api/screens",
      headers: { cookie: viewerCookie },
    })
    expect(canReadScreens.statusCode).toBe(200)
    const canReadLayouts = await app.inject({
      method: "GET",
      url: "/api/layouts",
      headers: { cookie: viewerCookie },
    })
    expect(canReadLayouts.statusCode).toBe(200)

    const cannotWriteRooms = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: { cookie: viewerCookie, "x-csrf-token": viewerCsrf },
      payload: { name: "Salle interdite", number: "DENIED-01" },
    })
    expect(cannotWriteRooms.statusCode).toBe(403)
    expect(cannotWriteRooms.json().error.code).toBe("FORBIDDEN")
    const cannotListPairingRequests = await app.inject({
      method: "GET",
      url: "/api/player/pair/requests",
      headers: { cookie: viewerCookie },
    })
    expect(cannotListPairingRequests.statusCode).toBe(403)
    const cannotApprovePairing = await app.inject({
      method: "POST",
      url: "/api/player/pair/approve",
      headers: { cookie: viewerCookie, "x-csrf-token": viewerCsrf },
      payload: {},
    })
    expect(cannotApprovePairing.statusCode).toBe(403)
    const cannotCreateScreen = await app.inject({
      method: "POST",
      url: "/api/screens",
      headers: { cookie: viewerCookie, "x-csrf-token": viewerCsrf },
      payload: { name: "Écran interdit" },
    })
    expect(cannotCreateScreen.statusCode).toBe(403)

    const cannotReadUserDirectory = await app.inject({
      method: "GET",
      url: "/api/auth/users",
      headers: { cookie: viewerCookie },
    })
    expect(cannotReadUserDirectory.statusCode).toBe(403)

    const groupMemberLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: "group-room-writer",
        password: "A-secure-group-password-2026",
      },
    })
    const groupMemberCookie = cookieFrom(groupMemberLogin)
    const groupMemberCsrf = groupMemberLogin.json().csrfToken as string
    const canWriteThroughGroup = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: {
        cookie: groupMemberCookie,
        "x-csrf-token": groupMemberCsrf,
      },
      payload: { name: "Salle via groupe", number: "GROUP-01" },
    })
    expect(canWriteThroughGroup.statusCode).toBe(201)
    const cannotEscalateToAdmin = await app.inject({
      method: "POST",
      url: "/api/auth/users",
      headers: {
        cookie: groupMemberCookie,
        "x-csrf-token": groupMemberCsrf,
      },
      payload: {
        username: "forbidden-admin",
        displayName: "Administrateur interdit",
        password: "A-secure-forbidden-admin-2026",
        role: "admin",
        permissions: [],
        groupIds: [],
      },
    })
    expect(cannotEscalateToAdmin.statusCode).toBe(403)
    expect(cannotEscalateToAdmin.json().error.code).toBe("ADMIN_ROLE_REQUIRED")
  })

  it("publishes a message with an existing playlist for Player consumption", async () => {
    const credentials = {
      username: "content-replacement-admin",
      displayName: "Administrateur diffusion",
      password: "A-secure-content-admin-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const initial = await app.inject({
      method: "GET",
      url: "/api/content/replacement",
      headers: { cookie: headers.cookie },
    })
    expect(initial.statusCode).toBe(200)
    expect(initial.json().record).toEqual({
      message: "",
      sourceType: "media",
      sourceId: "",
      publishedAt: null,
    })
    const playlist = await app.inject({
      method: "POST",
      url: "/api/playlists",
      headers,
      payload: {
        name: "Playlist express",
        data: { items: [] },
      },
    })
    expect(playlist.statusCode).toBe(201)
    const sourceId = playlist.json().record.id as string
    const draftPlaylist = await app.inject({
      method: "POST",
      url: "/api/playlists",
      headers,
      payload: {
        name: "Playlist brouillon",
        data: { items: [], state: "draft" },
      },
    })
    expect(draftPlaylist.statusCode).toBe(201)
    const draftReplacement = await app.inject({
      method: "POST",
      url: "/api/content/replacement/publish",
      headers,
      payload: {
        message: "Ne pas diffuser le brouillon",
        sourceType: "playlist",
        sourceId: draftPlaylist.json().record.id,
      },
    })
    expect(draftReplacement.statusCode).toBe(409)
    expect(draftReplacement.json().error.code).toBe("PLAYLIST_NOT_PUBLISHED")
    const publication = await app.inject({
      method: "POST",
      url: "/api/content/replacement/publish",
      headers,
      payload: {
        message: "Bienvenue dans le bâtiment",
        sourceType: "playlist",
        sourceId,
      },
    })
    expect(publication.statusCode).toBe(200)
    expect(publication.json().record).toMatchObject({
      message: "Bienvenue dans le bâtiment",
      sourceType: "playlist",
      sourceId,
      publishedAt: expect.any(String),
    })
    const missingPlaylist = await app.inject({
      method: "POST",
      url: "/api/content/replacement/publish",
      headers,
      payload: {
        message: "Référence invalide",
        sourceType: "playlist",
        sourceId: randomUUID(),
      },
    })
    expect(missingPlaylist.statusCode).toBe(404)
    expect(missingPlaylist.json().error.code).toBe("PLAYLIST_NOT_FOUND")
    const published = await app.inject({
      method: "GET",
      url: "/api/content/replacement",
      headers: { cookie: headers.cookie },
    })
    expect(published.json().record).toEqual(publication.json().record)
    const unpublished = await app.inject({
      method: "POST",
      url: "/api/content/replacement/unpublish",
      headers,
      payload: {},
    })
    expect(unpublished.statusCode).toBe(200)
    expect(unpublished.json()).toEqual({ cleared: true })
    const cleared = await app.inject({
      method: "GET",
      url: "/api/content/replacement",
      headers: { cookie: headers.cookie },
    })
    expect(cleared.json().record).toEqual({
      message: "",
      sourceType: "media",
      sourceId: "",
      publishedAt: null,
    })

    const broadcastSettings = {
      defaultItemDurationSeconds: 45,
      heartbeatIntervalSeconds: 90,
      transitionEffect: "slide",
      transitionDurationMs: 1200,
    }
    const updatedBroadcast = await app.inject({
      method: "PUT",
      url: "/api/system/kv/instance.broadcast",
      headers,
      payload: broadcastSettings,
    })
    expect(updatedBroadcast.statusCode).toBe(200)
    const broadcast = await app.inject({
      method: "GET",
      url: "/api/system/kv/instance.broadcast",
      headers: { cookie: headers.cookie },
    })
    expect(broadcast.json().value).toEqual(broadcastSettings)
  })

  it("stores global OIDC settings with an encrypted client secret", async () => {
    const credentials = {
      username: "global-oidc-admin",
      displayName: "Administrateur OIDC",
      password: "A-secure-oidc-admin-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const clientSecret = "test-oidc-client-secret-with-sufficient-length"
    const security = await app.inject({
      method: "PUT",
      url: "/api/system/kv/instance.security",
      headers,
      payload: {
        oidc: {
          enabled: true,
          provider: "authentik",
          connectionMode: "discovery",
          configurationUrl:
            "https://auth.example.test/application/o/digital-kiosk/.well-known/openid-configuration",
          issuer: "https://auth.example.test/application/o/digital-kiosk/",
          clientId: "digital-kiosk",
          clientSecret,
          redirectUri: "https://kiosk.example.test/api/auth/oidc/callback",
          roleClaim: "roles",
          roleMap: { administrators: "admin" },
          groupClaim: "groups",
          groupMap: {
            "digital-kiosk-admins": "7e19a6b2-8c19-4bcb-9f38-76cf40d0c601",
          },
          defaultRole: "viewer",
        },
      },
    })
    expect(security.statusCode).toBe(200)
    expect(JSON.stringify(security.json())).not.toContain(clientSecret)
    expect(security.json().value.oidc).toMatchObject({
      enabled: true,
      provider: "authentik",
      connectionMode: "discovery",
      configurationUrl:
        "https://auth.example.test/application/o/digital-kiosk/.well-known/openid-configuration",
      clientSecretConfigured: true,
      source: "database",
    })
    const capabilities = await app.inject({
      method: "GET",
      url: "/api/settings",
      headers: { cookie: headers.cookie },
    })
    expect(capabilities.json().capabilities.oidc).toBe(true)

    const retainedSecretUpdate = await app.inject({
      method: "PUT",
      url: "/api/system/kv/instance.security",
      headers,
      payload: {
        oidc: {
          enabled: true,
          provider: "authentik",
          connectionMode: "discovery",
          configurationUrl:
            "https://auth.example.test/application/o/digital-kiosk/.well-known/openid-configuration",
          issuer: "https://auth.example.test/application/o/digital-kiosk/",
          clientId: "digital-kiosk",
          redirectUri: "https://kiosk.example.test/api/auth/oidc/callback",
          roleClaim: "roles",
          roleMap: { administrators: "admin" },
          groupClaim: "groups",
          groupMap: {
            "digital-kiosk-admins": "7e19a6b2-8c19-4bcb-9f38-76cf40d0c601",
          },
          defaultRole: "viewer",
        },
      },
    })
    expect(retainedSecretUpdate.statusCode).toBe(200)
    expect(JSON.stringify(retainedSecretUpdate.json())).not.toContain(
      clientSecret,
    )

    const record = await app.db.getRepository(ResourceRecord).findOneBy({
      id: instanceResourceId("default", "instance.security"),
      kind: "setting",
      instanceId: "default",
    })
    const encrypted = record?.data.oidc as {
      clientSecretEncrypted: {
        version: 1
        ciphertext: string
        iv: string
        tag: string
      }
    }
    expect(encrypted.clientSecretEncrypted.ciphertext).not.toContain(
      clientSecret,
    )
    expect(
      decryptStoredSecret(
        encrypted.clientSecretEncrypted,
        app.config.sessionSecret,
        "oidc-client-secret",
      ),
    ).toBe(clientSecret)
    const issuer = "https://auth.example.test/application/o/digital-kiosk/"
    const discoveryDocument = {
      issuer,
      authorization_endpoint: "https://auth.example.test/authorize",
      token_endpoint: "https://auth.example.test/token",
      userinfo_endpoint: "https://auth.example.test/userinfo",
      jwks_uri: "https://auth.example.test/jwks",
      response_types_supported: ["code"],
      subject_types_supported: ["public"],
      id_token_signing_alg_values_supported: ["RS256"],
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify(discoveryDocument), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
      ),
    )
    try {
      const oidcStart = await app.inject({
        method: "GET",
        url: "/api/auth/oidc",
      })
      expect(oidcStart.statusCode).toBe(302)
      expect(oidcStart.headers.location).toContain(
        "https://auth.example.test/authorize",
      )
      expect(oidcStart.headers.location).toContain("client_id=digital-kiosk")
      expect(oidcStart.headers.location).not.toContain(clientSecret)
    } finally {
      vi.unstubAllGlobals()
    }

    const secondInstance = await app.inject({
      method: "POST",
      url: "/api/auth/instances",
      headers,
      payload: { name: "Autre instance" },
    })
    expect(secondInstance.statusCode).toBe(201)
    const active = await app.inject({
      method: "POST",
      url: `/api/auth/instances/${secondInstance.json().instance.id}/activate`,
      headers,
    })
    expect(active.statusCode).toBe(200)
    const cannotEditGlobalOidc = await app.inject({
      method: "PUT",
      url: "/api/system/kv/instance.security",
      headers: {
        cookie: headers.cookie,
        "x-csrf-token": active.json().csrfToken as string,
      },
      payload: { oidc: { enabled: false } },
    })
    expect(cannotEditGlobalOidc.statusCode).toBe(403)
  })

  it("stores uploaded media, protects playlist references, and rejects unsupported files", async () => {
    const credentials = {
      username: "media-upload-admin",
      displayName: "Administrateur média",
      password: "A-secure-media-admin-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const image = await readFile(
      join(process.cwd(), "public/branding/kiosk-icon.png"),
    )
    const multipart = multipartFilePayload(
      "Kiosk image.png",
      "image/png",
      image,
    )
    const upload = await app.inject({
      method: "POST",
      url: "/api/assets",
      headers: {
        ...headers,
        "content-type": `multipart/form-data; boundary=${multipart.boundary}`,
      },
      payload: multipart.payload,
    })
    expect(upload.statusCode).toBe(201)
    const asset = upload.json().records[0] as {
      id: string
      mime: string
      originalName: string
      size: number
    }
    expect(asset).toMatchObject({
      mime: "image/png",
      originalName: "Kiosk image.png",
      size: image.length,
    })

    const usageAfterUpload = await app.inject({
      method: "GET",
      url: "/api/storage/stats",
      headers: { cookie: headers.cookie },
    })
    expect(usageAfterUpload.json().usedBytes).toBe(image.length)

    const playlist = await app.inject({
      method: "POST",
      url: "/api/playlists",
      headers,
      payload: {
        name: "Playlist média importé",
        data: {
          items: [
            {
              id: randomUUID(),
              assetId: asset.id,
              durationSeconds: 30,
              order: 0,
            },
          ],
          screenIds: [],
          groupIds: [],
        },
      },
    })
    expect(playlist.statusCode).toBe(201)
    const usageAfterReference = await app.inject({
      method: "GET",
      url: "/api/storage/stats",
      headers: { cookie: headers.cookie },
    })
    expect(usageAfterReference.json().usedBytes).toBe(image.length)

    const referencedDelete = await app.inject({
      method: "DELETE",
      url: `/api/assets/${asset.id}`,
      headers,
    })
    expect(referencedDelete.statusCode).toBe(409)
    expect(referencedDelete.json().error.code).toBe("ASSET_IN_USE")

    const policy = await app.inject({
      method: "PUT",
      url: "/api/system/kv/storage.policy",
      headers,
      payload: {
        maxUploadBytes: 1_048_576,
        quotaBytes: 1_048_576,
        retentionDays: 30,
      },
    })
    expect(policy.statusCode).toBe(200)
    const oversized = multipartFilePayload(
      "too-large.png",
      "image/png",
      Buffer.alloc(1_048_577),
    )
    const oversizedUpload = await app.inject({
      method: "POST",
      url: "/api/assets",
      headers: {
        ...headers,
        "content-type": `multipart/form-data; boundary=${oversized.boundary}`,
      },
      payload: oversized.payload,
    })
    expect(oversizedUpload.statusCode).toBe(413)
    expect(oversizedUpload.json().error.code).toBe("FILE_TOO_LARGE")

    const blob = await app.inject({
      method: "GET",
      url: `/api/assets/${asset.id}/blob`,
      headers: { cookie: headers.cookie },
    })
    expect(blob.statusCode).toBe(200)
    expect(blob.headers["content-type"]).toBe("image/png")
    expect(blob.headers["content-security-policy"]).toContain(
      "frame-ancestors 'self'",
    )
    expect(blob.headers["content-security-policy"]).toContain(
      "object-src 'none'",
    )
    expect(blob.headers["x-frame-options"]).toBe("SAMEORIGIN")
    expect(blob.rawPayload.equals(image)).toBe(true)

    const unsupported = multipartFilePayload(
      "not-media.txt",
      "text/plain",
      Buffer.from("not a supported media file"),
    )
    const rejectedUpload = await app.inject({
      method: "POST",
      url: "/api/assets",
      headers: {
        ...headers,
        "content-type": `multipart/form-data; boundary=${unsupported.boundary}`,
      },
      payload: unsupported.payload,
    })
    expect(rejectedUpload.statusCode).toBe(400)
    expect(rejectedUpload.json().error.code).toBe("FILE_TYPE_REJECTED")

    const deletePlaylist = await app.inject({
      method: "DELETE",
      url: `/api/playlists/${playlist.json().record.id}`,
      headers,
    })
    expect(deletePlaylist.statusCode).toBe(200)
    const deleteAsset = await app.inject({
      method: "DELETE",
      url: `/api/assets/${asset.id}`,
      headers,
    })
    expect(deleteAsset.statusCode).toBe(200)
    const finalUsage = await app.inject({
      method: "GET",
      url: "/api/storage/stats",
      headers: { cookie: headers.cookie },
    })
    expect(finalUsage.json().usedBytes).toBe(0)
  })

  it("reports local storage capacity and rejects quotas beyond allocable space", async () => {
    const credentials = {
      username: "storage-capacity-admin",
      displayName: "Administrateur stockage",
      password: "A-secure-storage-admin-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const stats = await app.inject({
      method: "GET",
      url: "/api/storage/stats",
      headers: { cookie: headers.cookie },
    })
    expect(stats.statusCode).toBe(200)
    expect(stats.json()).toMatchObject({
      diskCapacityBytes: expect.any(Number),
      diskAvailableBytes: expect.any(Number),
      quotaLimitBytes: expect.any(Number),
      maxUploadBytes: expect.any(Number),
    })
    expect(stats.json().quotaLimitBytes).toBeLessThanOrEqual(
      stats.json().diskCapacityBytes,
    )
    const beyondCapacity = await app.inject({
      method: "PUT",
      url: "/api/system/kv/storage.policy",
      headers,
      payload: {
        maxUploadBytes: 1_048_576,
        quotaBytes: stats.json().diskCapacityBytes + 1,
        retentionDays: 30,
      },
    })
    expect(beyondCapacity.statusCode).toBe(400)
    expect(beyondCapacity.json().error.code).toBe(
      "STORAGE_QUOTA_EXCEEDS_CAPACITY",
    )
  })

  it("checks viewer read and write access across every Admin API domain", async () => {
    const credentials = {
      username: "route-matrix-viewer",
      displayName: "Lecteur matrice routes",
      password: "A-secure-viewer-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: {
        username: "route-matrix-admin",
        displayName: "Admin matrice routes",
        password: "A-secure-test-password-2026",
      },
    })
    const adminLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: "route-matrix-admin",
        password: "A-secure-test-password-2026",
      },
    })
    const adminHeaders = {
      cookie: cookieFrom(adminLogin),
      "x-csrf-token": adminLogin.json().csrfToken as string,
    }
    const created = await app.inject({
      method: "POST",
      url: "/api/auth/users",
      headers: adminHeaders,
      payload: {
        ...credentials,
        role: "viewer",
        permissions: [],
        groupIds: [],
      },
    })
    expect(created.statusCode).toBe(201)
    const operatorCreated = await app.inject({
      method: "POST",
      url: "/api/auth/users",
      headers: adminHeaders,
      payload: {
        username: "route-matrix-operator",
        displayName: "Opérateur matrice routes",
        password: "A-secure-operator-password-2026",
        role: "operator",
        permissions: [],
        groupIds: [],
      },
    })
    expect(operatorCreated.statusCode).toBe(201)
    const viewerLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const viewerHeaders = {
      cookie: cookieFrom(viewerLogin),
      "x-csrf-token": viewerLogin.json().csrfToken as string,
    }
    expect(viewerLogin.json().user.role).toBe("viewer")
    const operatorLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: "route-matrix-operator",
        password: "A-secure-operator-password-2026",
      },
    })
    const operatorHeaders = {
      cookie: cookieFrom(operatorLogin),
      "x-csrf-token": operatorLogin.json().csrfToken as string,
    }

    const viewerCanReadStoragePolicy = await app.inject({
      method: "GET",
      url: "/api/system/kv/storage.policy",
      headers: { cookie: viewerHeaders.cookie },
    })
    expect(viewerCanReadStoragePolicy.statusCode).toBe(200)
    expect(viewerCanReadStoragePolicy.json().value).toMatchObject({
      maxUploadBytes: 512 * 1024 * 1024,
      quotaBytes: 10 * 1024 * 1024 * 1024,
      retentionDays: 7,
      storage: "local",
    })
    const updatedStoragePolicy = await app.inject({
      method: "PUT",
      url: "/api/storage/policy",
      headers: adminHeaders,
      payload: {
        maxUploadBytes: 1_048_576,
        quotaBytes: 1_048_576,
        retentionDays: 14,
      },
    })
    expect(updatedStoragePolicy.statusCode).toBe(200)
    expect(updatedStoragePolicy.json().policy.retentionDays).toBe(14)
    const invalidStoragePolicy = await app.inject({
      method: "PUT",
      url: "/api/storage/policy",
      headers: adminHeaders,
      payload: {
        maxUploadBytes: 512 * 1024 * 1024,
        quotaBytes: 10 * 1024 * 1024 * 1024,
        retentionDays: 91,
      },
    })
    expect(invalidStoragePolicy.statusCode).toBe(400)
    const invalidGenericStoragePolicy = await app.inject({
      method: "PUT",
      url: "/api/system/kv/storage.policy",
      headers: adminHeaders,
      payload: {
        maxUploadBytes: 512 * 1024 * 1024,
        quotaBytes: 10 * 1024 * 1024 * 1024,
        retentionDays: 0,
      },
    })
    expect(invalidGenericStoragePolicy.statusCode).toBe(400)
    const retainedStoragePolicy = await app.inject({
      method: "GET",
      url: "/api/system/kv/storage.policy",
      headers: { cookie: viewerHeaders.cookie },
    })
    expect(retainedStoragePolicy.json().value.retentionDays).toBe(14)
    const viewerCannotReadGeneralSettings = await app.inject({
      method: "GET",
      url: "/api/system/kv/instance.general",
      headers: { cookie: viewerHeaders.cookie },
    })
    expect(viewerCannotReadGeneralSettings.statusCode).toBe(403)
    const operatorCanReadStoragePolicy = await app.inject({
      method: "GET",
      url: "/api/system/kv/storage.policy",
      headers: { cookie: operatorHeaders.cookie },
    })
    expect(operatorCanReadStoragePolicy.statusCode).toBe(200)
    const removedMaintenanceSetting = await app.inject({
      method: "GET",
      url: "/api/system/kv/instance.maintenance",
      headers: { cookie: operatorHeaders.cookie },
    })
    expect(removedMaintenanceSetting.statusCode).toBe(404)
    const operatorCanWriteAlertThresholds = await app.inject({
      method: "PUT",
      url: "/api/alerts/config",
      headers: operatorHeaders,
      payload: {
        offlineAfterSeconds: 450,
        storageWarningPercent: 82,
      },
    })
    expect(operatorCanWriteAlertThresholds.statusCode).toBe(200)
    const operatorCannotWriteStoragePolicy = await app.inject({
      method: "PUT",
      url: "/api/storage/policy",
      headers: operatorHeaders,
      payload: {
        maxUploadBytes: 1_048_576,
        quotaBytes: 5_242_880,
      },
    })
    expect(operatorCannotWriteStoragePolicy.statusCode).toBe(403)

    const readableRoutes = [
      "/api/activity",
      "/api/monitoring/system-usage",
      "/api/monitoring/fleet",
      "/api/monitoring/connected-clients",
      "/api/ops/sla",
      "/api/alerts/config",
      "/api/alerts",
      "/api/logs",
      "/api/rooms",
      "/api/meetings",
      "/api/screens",
      "/api/screens/00000000-0000-4000-8000-000000000001",
      "/api/player/relay/clients",
      "/api/assets",
      "/api/assets/00000000-0000-4000-8000-000000000001/blob",
      "/api/playlists",
      "/api/playlists/00000000-0000-4000-8000-000000000001",
      "/api/layouts",
      "/api/templates",
      "/api/storage/stats",
      "/api/storage/policy",
    ]
    for (const url of readableRoutes) {
      const response = await app.inject({
        method: "GET",
        url,
        headers: { cookie: viewerHeaders.cookie },
      })
      expect(
        [401, 403],
        `${url} should be readable to viewer (received ${response.statusCode})`,
      ).not.toContain(response.statusCode)
    }

    const forbiddenReads = [
      "/api/auth/permissions",
      "/api/auth/users",
      "/api/auth/groups",
      "/api/auth/api-keys",
      "/api/player/pair/requests",
    ]
    for (const url of forbiddenReads) {
      const response = await app.inject({
        method: "GET",
        url,
        headers: { cookie: viewerHeaders.cookie },
      })
      expect(
        response.statusCode,
        `${url}: ${JSON.stringify(response.json())}`,
      ).toBe(403)
    }

    const forbiddenWrites: Array<{
      method: "POST" | "PUT" | "DELETE"
      url: string
      payload?: Record<string, unknown>
    }> = [
      { method: "POST", url: "/api/rooms", payload: {} },
      {
        method: "PUT",
        url: "/api/rooms/00000000-0000-4000-8000-000000000001",
        payload: {},
      },
      {
        method: "DELETE",
        url: "/api/rooms/00000000-0000-4000-8000-000000000001",
      },
      { method: "POST", url: "/api/meetings", payload: {} },
      {
        method: "DELETE",
        url: "/api/meetings/00000000-0000-4000-8000-000000000001",
      },
      { method: "POST", url: "/api/screens", payload: {} },
      {
        method: "PUT",
        url: "/api/screens/00000000-0000-4000-8000-000000000001",
        payload: {},
      },
      {
        method: "DELETE",
        url: "/api/screens/00000000-0000-4000-8000-000000000001",
      },
      {
        method: "POST",
        url: "/api/screens/00000000-0000-4000-8000-000000000001/command",
        payload: {},
      },
      { method: "POST", url: "/api/screens/commands/bulk", payload: {} },
      { method: "POST", url: "/api/assets", payload: {} },
      { method: "POST", url: "/api/assets/import", payload: {} },
      {
        method: "DELETE",
        url: "/api/assets/00000000-0000-4000-8000-000000000001",
      },
      { method: "POST", url: "/api/playlists", payload: {} },
      {
        method: "POST",
        url: "/api/playlists/00000000-0000-4000-8000-000000000001/publish",
        payload: {},
      },
      {
        method: "POST",
        url: "/api/playlists/00000000-0000-4000-8000-000000000001/unpublish",
        payload: {},
      },
      {
        method: "DELETE",
        url: "/api/playlists/00000000-0000-4000-8000-000000000001",
      },
      { method: "POST", url: "/api/layouts", payload: {} },
      {
        method: "DELETE",
        url: "/api/layouts/00000000-0000-4000-8000-000000000001",
      },
      { method: "POST", url: "/api/templates", payload: {} },
      {
        method: "DELETE",
        url: "/api/templates/00000000-0000-4000-8000-000000000001",
      },
      { method: "POST", url: "/api/auth/users", payload: {} },
      {
        method: "PUT",
        url: "/api/auth/users/route-matrix-viewer",
        payload: {},
      },
      { method: "DELETE", url: "/api/auth/users/route-matrix-viewer" },
      { method: "POST", url: "/api/auth/groups", payload: {} },
      {
        method: "DELETE",
        url: "/api/auth/groups/00000000-0000-4000-8000-000000000001",
      },
      { method: "POST", url: "/api/auth/roles", payload: {} },
      {
        method: "PUT",
        url: "/api/auth/roles/route-matrix-role",
        payload: {},
      },
      { method: "DELETE", url: "/api/auth/roles/route-matrix-role" },
      { method: "POST", url: "/api/auth/api-keys", payload: {} },
      {
        method: "DELETE",
        url: "/api/auth/api-keys/00000000-0000-4000-8000-000000000001",
      },
      { method: "PUT", url: "/api/alerts/config", payload: {} },
      {
        method: "POST",
        url: "/api/alerts/00000000-0000-4000-8000-000000000001/ack",
        payload: {},
      },
      {
        method: "POST",
        url: "/api/alerts/00000000-0000-4000-8000-000000000001/silence",
        payload: {},
      },
      {
        method: "POST",
        url: "/api/alerts/00000000-0000-4000-8000-000000000001/resolve",
        payload: {},
      },
      { method: "DELETE", url: "/api/logs" },
      {
        method: "POST",
        url: "/api/player/pair/approve",
        payload: {},
      },
      {
        method: "DELETE",
        url: "/api/player/relay/clients/00000000-0000-4000-8000-000000000001",
      },
      {
        method: "PUT",
        url: "/api/system/kv/instance.general",
        payload: {},
      },
      {
        method: "PUT",
        url: "/api/system/kv/instance.security",
        payload: {},
      },
      {
        method: "PUT",
        url: "/api/system/kv/instance.broadcast",
        payload: {},
      },
      { method: "POST", url: "/api/storage/clear-cache" },
    ]
    for (const route of forbiddenWrites) {
      const response = await app.inject({
        method: route.method,
        url: route.url,
        headers: viewerHeaders,
        ...(route.payload ? { payload: route.payload } : {}),
      })
      expect(response.statusCode, `${route.method} ${route.url}`).toBe(403)
    }

    const operatorForbiddenRoutes: Array<{
      method: "GET" | "POST" | "PUT" | "DELETE"
      url: string
      payload?: Record<string, unknown>
    }> = [
      { method: "GET", url: "/api/auth/permissions" },
      { method: "GET", url: "/api/auth/users" },
      { method: "GET", url: "/api/auth/groups" },
      { method: "GET", url: "/api/auth/api-keys" },
      { method: "GET", url: "/api/audit" },
      { method: "GET", url: "/api/system/kv/instance.general" },
      { method: "GET", url: "/api/system/kv/instance.security" },
      { method: "GET", url: "/api/system/kv/instance.broadcast" },
      {
        method: "PUT",
        url: "/api/system/kv/instance.general",
        payload: {},
      },
      {
        method: "PUT",
        url: "/api/system/kv/instance.security",
        payload: {},
      },
      {
        method: "PUT",
        url: "/api/system/kv/instance.broadcast",
        payload: {},
      },
      { method: "POST", url: "/api/storage/clear-cache" },
      { method: "DELETE", url: "/api/logs" },
    ]
    for (const route of operatorForbiddenRoutes) {
      const response = await app.inject({
        method: route.method,
        url: route.url,
        headers:
          route.method === "GET"
            ? { cookie: operatorHeaders.cookie }
            : operatorHeaders,
        ...(route.payload ? { payload: route.payload } : {}),
      })
      expect(response.statusCode, `${route.method} ${route.url}`).toBe(403)
    }

    const operatorAllowedWrites: Array<{
      method: "POST" | "PUT" | "DELETE"
      url: string
      payload?: Record<string, unknown>
    }> = [
      {
        method: "POST",
        url: "/api/rooms",
        payload: { name: "Salle opérateur", number: "OP-01" },
      },
      {
        method: "POST",
        url: "/api/meetings",
        payload: {
          title: "Événement opérateur",
          startsAt: "2026-10-12T10:00:00.000Z",
          endsAt: "2026-10-12T11:00:00.000Z",
          timeZone: "Europe/Paris",
        },
      },
      {
        method: "POST",
        url: "/api/layouts",
        payload: { name: "Layout opérateur", data: { widgets: [] } },
      },
      {
        method: "POST",
        url: "/api/playlists",
        payload: {
          name: "Playlist opérateur",
          data: {
            items: [
              {
                id: "00000000-0000-4000-8000-000000000001",
                assetId: "00000000-0000-4000-8000-000000000002",
                order: 0,
              },
            ],
          },
        },
      },
      {
        method: "POST",
        url: "/api/alerts/00000000-0000-4000-8000-000000000001/ack",
        payload: {},
      },
    ]
    for (const route of operatorAllowedWrites) {
      const response = await app.inject({
        method: route.method,
        url: route.url,
        headers: operatorHeaders,
        payload: route.payload,
      })
      expect(
        [401, 403, 500],
        `${route.method} ${route.url} should pass authorization (received ${response.statusCode})`,
      ).not.toContain(response.statusCode)
    }
  })

  it("prevents removing or disabling the final active administrator", async () => {
    const credentials = {
      username: "last-admin",
      displayName: "Dernier administrateur",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }

    const demote = await app.inject({
      method: "PUT",
      url: `/api/auth/users/${credentials.username}`,
      headers,
      payload: { role: "viewer" },
    })
    expect(demote.statusCode).toBe(409)
    expect(demote.json().error.code).toBe("LAST_ADMIN")

    const disable = await app.inject({
      method: "PUT",
      url: `/api/auth/users/${credentials.username}`,
      headers,
      payload: { disabled: true },
    })
    expect(disable.statusCode).toBe(409)
    expect(disable.json().error.code).toBe("LAST_ADMIN")
  })

  it("retires insecure legacy pairing routes", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/screens/pair/claim",
    })
    expect(response.statusCode).toBe(410)
    expect(response.json().error.code).toBe("LEGACY_ROUTE_RETIRED")
  })

  it("expires Player pairing tickets before approval and claim", async () => {
    const credentials = {
      username: "pairing-expiry-admin",
      displayName: "Administrateur pairing",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const { publicKey, privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    })
    const deviceId = "test-device-expired-ticket-001"
    const initialized = await app.inject({
      method: "POST",
      url: "/api/player/pair/init",
      payload: {
        deviceId,
        deviceName: "Player expiré",
        platform: "test",
        publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
      },
    })
    expect(initialized.statusCode).toBe(201)
    const ticket = initialized.json() as {
      ticketId: string
      pin: string
      nonce: string
    }
    const repository = app.db.getRepository(PairingTicket)
    const storedTicket = await repository.findOneBy({ id: ticket.ticketId })
    if (!storedTicket) throw new Error("Pairing ticket was not persisted.")
    expect(storedTicket.deviceFingerprint).toBe(
      sha256(
        publicKey.export({ type: "spki", format: "pem" }).toString().trim(),
      ),
    )
    expect(storedTicket.attemptCount).toBe(0)
    storedTicket.expiresAt = new Date(Date.now() - 1)
    await repository.save(storedTicket)
    const csrfToken = login.json().csrfToken as string

    const approval = await app.inject({
      method: "POST",
      url: "/api/player/pair/approve",
      headers: { cookie: cookieFrom(login), "x-csrf-token": csrfToken },
      payload: { ticketId: ticket.ticketId, screenName: "Écran expiré" },
    })
    expect(approval.statusCode).toBe(409)
    expect(approval.json().error.code).toBe("PAIR_EXPIRED")

    const status = await app.inject({
      method: "GET",
      url: `/api/player/pair/status?ticketId=${ticket.ticketId}&nonce=${ticket.nonce}`,
    })
    expect(status.statusCode).toBe(200)
    expect(status.json().ticket.state).toBe("expired")

    const proof = sign(
      "sha256",
      Buffer.from(`${ticket.ticketId}.${ticket.nonce}.${deviceId}`),
      privateKey,
    ).toString("base64")
    const claim = await app.inject({
      method: "POST",
      url: "/api/player/pair/claim",
      payload: {
        ticketId: ticket.ticketId,
        pin: ticket.pin,
        nonce: ticket.nonce,
        deviceId,
        proof,
      },
    })
    expect(claim.statusCode).toBe(409)
    expect(claim.json().error.code).toBe("PAIR_EXPIRED")
  })

  it("does not exchange refused or expired mobile approvals", async () => {
    const username = "mobile-expiry-admin"
    const password = "MobileExpiryPass2026!"
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: { username, password, displayName: "Admin mobile" },
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username, password },
    })
    const cookie = cookieFrom(login)
    const csrfToken = login.json().csrfToken as string
    const signingKey = generateKeyPairSync("ed25519")
    const publicKey = signingKey.publicKey
      .export({ format: "der", type: "spki" })
      .subarray(-32)
      .toString("base64url")
    const init = async (deviceId: string) => {
      const url = "/api/mobile/connect/init"
      const body = Buffer.from(JSON.stringify({
        deviceId,
        deviceName: "Compagnon de test",
        platform: "test",
        publicKey,
      }))
      return app.inject({
        method: "POST",
        url,
        headers: {
          "content-type": "application/json",
          ...mobileSignatureHeaders(
            signingKey.privateKey,
            `init:${deviceId}`,
            "POST",
            url,
            body,
          ),
        },
        payload: body,
      })
    }
    const decide = (requestId: string, approved: boolean) =>
      app.inject({
        method: "POST",
        url: "/api/mobile/connect/approve",
        headers: { cookie, "x-csrf-token": csrfToken },
        payload: { requestId, approved },
      })
    const poll = (requestId: string) => {
      const url = `/api/mobile/connect/status?requestId=${requestId}`
      return app.inject({
        method: "GET",
        url,
        headers: mobileSignatureHeaders(
          signingKey.privateKey,
          requestId,
          "GET",
          url,
          Buffer.alloc(0),
        ),
      })
    }
    const attemptExchange = (requestId: string) => {
      const url = "/api/mobile/connect/exchange"
      const body = Buffer.from(JSON.stringify({ requestId }))
      return app.inject({
        method: "POST",
        url,
        headers: {
          "content-type": "application/json",
          ...mobileSignatureHeaders(
            signingKey.privateKey,
            requestId,
            "POST",
            url,
            body,
          ),
        },
        payload: body,
      })
    }

    const refusedInit = await init("mobile-device-refused-0001")
    expect(refusedInit.statusCode).toBe(201)
    const refusedRequest = refusedInit.json() as {
      requestId: string
      pollToken: string
    }
    const refusal = await decide(refusedRequest.requestId, false)
    expect(refusal.statusCode).toBe(200)
    expect(refusal.json().state).toBe("refused")
    const refusedStatus = await poll(refusedRequest.requestId)
    expect(refusedStatus.statusCode).toBe(200)
    expect(refusedStatus.json()).toMatchObject({ state: "refused" })
    expect(refusedStatus.json()).not.toHaveProperty("exchangeToken")
    const refusedExchange = await attemptExchange(refusedRequest.requestId)
    expect(refusedExchange.statusCode).toBe(409)
    expect(refusedExchange.json().error.code).toBe(
      "MOBILE_REQUEST_NOT_APPROVED",
    )

    const expiredInit = await init("mobile-device-expired-0001")
    expect(expiredInit.statusCode).toBe(201)
    const expiredRequest = expiredInit.json() as {
      requestId: string
      pollToken: string
    }
    const record = await app.db
      .getRepository(ResourceRecord)
      .findOneBy({ id: expiredRequest.requestId, kind: "mobile-connect" })
    if (!record) throw new Error("Mobile approval request was not persisted.")
    record.data.expiresAt = new Date(Date.now() - 1).toISOString()
    await app.db.getRepository(ResourceRecord).save(record)

    const expiredStatus = await poll(expiredRequest.requestId)
    expect(expiredStatus.statusCode).toBe(200)
    expect(expiredStatus.json()).toMatchObject({ state: "expired" })
    expect(expiredStatus.json()).not.toHaveProperty("exchangeToken")
    const expiredApproval = await decide(expiredRequest.requestId, true)
    expect(expiredApproval.statusCode).toBe(409)
    expect(expiredApproval.json().error.code).toBe("MOBILE_REQUEST_NOT_PENDING")
    const expiredExchange = await attemptExchange(expiredRequest.requestId)
    expect(expiredExchange.statusCode).toBe(409)
    expect(expiredExchange.json().error.code).toBe(
      "MOBILE_REQUEST_NOT_APPROVED",
    )

    const approvedInit = await init("mobile-device-approved-expired-0001")
    expect(approvedInit.statusCode).toBe(201)
    const approvedRequest = approvedInit.json() as {
      requestId: string
      pollToken: string
    }
    const approval = await decide(approvedRequest.requestId, true)
    expect(approval.statusCode).toBe(200)
    const approvedStatus = await poll(approvedRequest.requestId)
    expect(approvedStatus.statusCode).toBe(200)
    const approvedRecord = await app.db
      .getRepository(ResourceRecord)
      .findOneBy({ id: approvedRequest.requestId, kind: "mobile-connect" })
    if (!approvedRecord) {
      throw new Error("Approved mobile request was not persisted.")
    }
    approvedRecord.data.expiresAt = new Date(Date.now() - 1).toISOString()
    await app.db.getRepository(ResourceRecord).save(approvedRecord)

    const staleExchange = await attemptExchange(approvedRequest.requestId)
    expect(staleExchange.statusCode).toBe(409)
    expect(staleExchange.json().error.code).toBe("MOBILE_REQUEST_EXPIRED")
    const expiredApprovalRecord = await app.db
      .getRepository(ResourceRecord)
      .findOneBy({ id: approvedRequest.requestId, kind: "mobile-connect" })
    expect(expiredApprovalRecord?.data.state).toBe("expired")
    expect(await app.db.getRepository(ApiCredential).countBy({
        ownerType: "mobile-manager",
        ownerId: "mobile-device-approved-expired-0001",
      })).toBe(0)
  })

  it("pairs a Player with admin approval, nonce and device proof", async () => {
    const credentials = {
      username: "pairing-admin",
      displayName: "Administrateur pairing",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const cookie = cookieFrom(login)
    const csrfToken = login.json().csrfToken as string
    const now = new Date()
    const selectedGroupId = "003c38dd-55ea-40c8-93f7-f4683851ac9d"
    const otherGroupId = "b98477ec-d02b-4ded-8917-9a35b4ec69d8"
    const selectedRoomId = "d3f0f5a7-60a1-47d6-a830-d4d7a3fa2bc3"
    const otherRoomId = "c3bfccdb-245c-4e99-aa1c-9ab1f8e15f8e"
    const selectedPlaylistId = "d6c499dc-67a2-4eef-8f54-f292480e9b7d"
    const otherPlaylistId = "61dcb622-eddf-4da7-93dd-03bd2a08ee94"
    const saveResource = async (
      id: string,
      kind: string,
      name: string,
      data: Record<string, unknown>,
    ) => app.db.getRepository(ResourceRecord).save({
        id,
        instanceId: "default",
        kind,
        name,
        data,
        version: 1,
        createdAt: now,
        updatedAt: now,
      })
    await saveResource(selectedGroupId, "group", "Groupe sélectionné", {})
    await saveResource(otherGroupId, "group", "Autre groupe", {})
    await saveResource(selectedRoomId, "room", "Salle sélectionnée", {
      number: "A-01",
      groupIds: [selectedGroupId],
    })
    await saveResource(otherRoomId, "room", "Autre salle", {
      number: "B-01",
      groupIds: [otherGroupId],
    })
    await saveResource(
      "a780ccfa-3159-4a52-b870-6cb4cd7d5c41",
      "screen",
      "Écran autre",
      { status: "pending", roomId: otherRoomId },
    )
    await saveResource(selectedPlaylistId, "playlist", "Playlist affectée", {
      items: [
        {
          id: "64e7f220-a5fa-4b42-ac9e-63ac6c334942",
          assetId: "e73bf217-7015-447d-a687-e49be0329662",
          durationSeconds: 25,
          order: 0,
        },
      ],
    })
    await saveResource(otherPlaylistId, "playlist", "Playlist non affectée", {
      items: [],
    })
    await saveResource(
      instanceResourceId("default", "content.replacement"),
      "setting",
      "Contenu diffusé",
      {
        message: "Accueil temporaire",
        sourceType: "playlist",
        sourceId: otherPlaylistId,
        publishedAt: now.toISOString(),
      },
    )
    await saveResource(
      instanceResourceId("default", "instance.broadcast"),
      "setting",
      "Réglages de diffusion",
      {
        defaultItemDurationSeconds: 45,
        heartbeatIntervalSeconds: 90,
        transitionEffect: "slide",
        transitionDurationMs: 1200,
      },
    )
    await saveResource(
      "ef8e1ef3-8fba-4c90-8c40-68dc70e8365d",
      "meeting",
      "Réunion groupe sélectionné",
      {
        title: "Réunion groupe sélectionné",
        roomId: selectedRoomId,
        startsAt: new Date(now.getTime() + 60_000).toISOString(),
        endsAt: new Date(now.getTime() + 3_600_000).toISOString(),
        timeZone: "Europe/Paris",
        status: "scheduled",
      },
    )
    await saveResource(
      "db76512e-6060-43bf-8ccf-2490b46174d9",
      "meeting",
      "Réunion masquée groupe sélectionné",
      {
        title: "Réunion masquée groupe sélectionné",
        roomId: selectedRoomId,
        startsAt: new Date(now.getTime() + 60_000).toISOString(),
        endsAt: new Date(now.getTime() + 3_600_000).toISOString(),
        timeZone: "Europe/Paris",
        status: "scheduled",
        displayOnScreens: false,
      },
    )
    await saveResource(
      "3a11cace-89db-4ad6-8d43-ff16bd7a33d9",
      "meeting",
      "Réunion autre groupe",
      {
        title: "Réunion autre groupe",
        roomId: otherRoomId,
        startsAt: new Date(now.getTime() + 60_000).toISOString(),
        endsAt: new Date(now.getTime() + 3_600_000).toISOString(),
        timeZone: "Europe/Paris",
        status: "scheduled",
      },
    )

    const { publicKey, privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    })
    const layout = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        name: "Layout de test",
        data: {
          format: "landscape",
          resolution: { width: 1920, height: 1080 },
          widgets: [
            {
              id: "85858a67-6409-4203-b1c9-08c008918cbd",
              type: "calendar",
              name: "Calendrier filtré",
              x: 0,
              y: 0,
              width: 50,
              height: 50,
              config: { groupIds: [selectedGroupId] },
            },
            {
              id: "de7d18fd-3801-466a-97a1-9e20729dcf77",
              type: "media",
              name: "Playlist de test",
              x: 51,
              y: 0,
              width: 49,
              height: 50,
              config: { playlistId: selectedPlaylistId },
            },
          ],
          state: "active",
        },
      },
    })
    expect(layout.statusCode).toBe(201)
    const layoutId = layout.json().record.id as string
    const draftData = {
      ...layout.json().record.data,
      state: "draft",
      widgets: layout
        .json()
        .record.data.widgets.map((widget: Record<string, unknown>) => ({
          ...widget,
          name: `Brouillon ${widget.name}`,
        })),
    }
    const updateLayoutDraft = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        id: layoutId,
        name: "Layout brouillon",
        data: draftData,
      },
    })
    expect(updateLayoutDraft.statusCode).toBe(200)
    expect(updateLayoutDraft.json().record.publishedData).toEqual(
      updateLayoutDraft.json().record.data,
    )
    const storagePolicy = await app.inject({
      method: "PUT",
      url: "/api/storage/policy",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        maxUploadBytes: 1_048_576,
        quotaBytes: 1_048_576,
        retentionDays: 14,
      },
    })
    expect(storagePolicy.statusCode).toBe(200)
    const deviceId = "test-device-identity-0001"
    const nativeOrigin = "capacitor://localhost"
    const initialized = await app.inject({
      method: "POST",
      url: "/api/player/pair/init",
      headers: { origin: nativeOrigin },
      payload: {
        deviceId,
        deviceName: "Player de test",
        platform: "test",
        publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
      },
    })
    expect(initialized.statusCode).toBe(201)
    const ticket = initialized.json() as {
      ticketId: string
      pin: string
      nonce: string
    }
    const invalidNonceStatus = await app.inject({
      method: "GET",
      url: `/api/player/pair/status?ticketId=${ticket.ticketId}&nonce=invalid-pairing-nonce`,
      headers: { origin: nativeOrigin },
    })
    expect(invalidNonceStatus.statusCode).toBe(404)

    const unauthenticatedApproval = await app.inject({
      method: "POST",
      url: "/api/player/pair/approve",
      payload: { ticketId: ticket.ticketId, screenName: "Écran non autorisé" },
    })
    expect(unauthenticatedApproval.statusCode).toBe(401)

    const proof = sign(
      "sha256",
      Buffer.from(`${ticket.ticketId}.${ticket.nonce}.${deviceId}`),
      privateKey,
    ).toString("base64")
    const claimBeforeApproval = await app.inject({
      method: "POST",
      url: "/api/player/pair/claim",
      headers: { origin: nativeOrigin },
      payload: {
        ticketId: ticket.ticketId,
        pin: ticket.pin,
        nonce: ticket.nonce,
        deviceId,
        proof,
      },
    })
    expect(claimBeforeApproval.statusCode).toBe(409)

    const approved = await app.inject({
      method: "POST",
      url: "/api/player/pair/approve",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        ticketId: ticket.ticketId,
        screenName: "Écran de test",
        layoutId,
      },
    })
    expect(approved.statusCode).toBe(200)
    expect(approved.json().screen.data.layoutId).toBe(layoutId)
    const pairedScreenId = approved.json().screen.id as string
    const displaySettings = await app.inject({
      method: "PUT",
      url: `/api/screens/${pairedScreenId}`,
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        name: "Écran de test",
        roomId: selectedRoomId,
        displaySettings: { lowVision: true, theme: "light", logoBanner: true },
      },
    })
    expect(displaySettings.statusCode).toBe(200)
    const announcementStart = new Date(Date.now() - 60_000).toISOString()
    const announcementEnd = new Date(Date.now() + 60 * 60_000).toISOString()
    const playerAnnouncement = {
      title: "Entrée secondaire",
      message: "Utiliser l’entrée est.",
      priority: "urgent",
      startsAt: announcementStart,
      endsAt: announcementEnd,
      screenIds: [],
      groupIds: [selectedGroupId],
      enabled: true,
    }
    const announcement = await app.inject({
      method: "POST",
      url: "/api/announcements",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        name: playerAnnouncement.title,
        data: playerAnnouncement,
      },
    })
    expect(announcement.statusCode).toBe(201)
    const announcementId = announcement.json().record.id as string
    expect(announcement.json().record.publishedData).toEqual(
      announcement.json().record.data,
    )

    const tamperedProof = Buffer.from(proof, "base64")
    tamperedProof[0] ^= 1
    const invalidProofClaim = await app.inject({
      method: "POST",
      url: "/api/player/pair/claim",
      headers: { origin: nativeOrigin },
      payload: {
        ticketId: ticket.ticketId,
        pin: ticket.pin,
        nonce: ticket.nonce,
        deviceId,
        proof: tamperedProof.toString("base64"),
      },
    })
    expect(invalidProofClaim.statusCode).toBe(401)
    expect(invalidProofClaim.json().error.code).toBe("PAIR_PROOF_INVALID")

    const wrongDeviceClaim = await app.inject({
      method: "POST",
      url: "/api/player/pair/claim",
      headers: { origin: nativeOrigin },
      payload: {
        ticketId: ticket.ticketId,
        pin: ticket.pin,
        nonce: ticket.nonce,
        deviceId: "different-device-identity",
        proof,
      },
    })
    expect(wrongDeviceClaim.statusCode).toBe(404)

    const failedClaims = await app.db.getRepository(Audit).findBy({
      action: "claim",
      resource: "pairing",
      outcome: "failure",
    })
    expect(failedClaims.map(({ details }) => details.code)).toEqual(
      expect.arrayContaining([
        "PAIR_NOT_APPROVED",
        "PAIR_PROOF_INVALID",
        "PAIR_NOT_FOUND",
      ]),
    )
    expect(
      JSON.stringify(failedClaims.map(({ details }) => details)),
    ).not.toContain(ticket.pin)
    expect(
      JSON.stringify(failedClaims.map(({ details }) => details)),
    ).not.toContain(ticket.nonce)
    expect(
      JSON.stringify(failedClaims.map(({ details }) => details)),
    ).not.toContain(proof)

    const claimed = await app.inject({
      method: "POST",
      url: "/api/player/pair/claim",
      headers: { origin: nativeOrigin },
      payload: {
        ticketId: ticket.ticketId,
        pin: ticket.pin,
        nonce: ticket.nonce,
        deviceId,
        proof,
      },
    })
    expect(claimed.statusCode).toBe(201)
    let deviceToken = claimed.json().deviceToken as string
    expect(deviceToken).toBeTruthy()
    expect(deviceToken).not.toBe(cookie)
    expect(deviceToken).not.toBe(csrfToken)
    const claimedScreen = await app.db
      .getRepository(ResourceRecord)
      .findOneByOrFail({
        id: claimed.json().screenId as string,
        kind: "screen",
        instanceId: "default",
      })
    expect(claimedScreen.data.status).toBe("offline")

    const reconnectInit = await app.inject({
      method: "POST",
      url: "/api/player/pair/init",
      headers: { origin: nativeOrigin },
      payload: {
        deviceId,
        deviceName: "Player de test",
        platform: "test",
        publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
        instanceId: "default",
      },
    })
    expect(reconnectInit.statusCode).toBe(201)
    const reconnectTicket = reconnectInit.json() as {
      ticketId: string
      pin: string
      nonce: string
      screenId: string
      reconnect: boolean
    }
    expect(reconnectTicket.reconnect).toBe(true)
    expect(reconnectTicket.screenId).toBe(pairedScreenId)

    const reconnectLookup = await app.inject({
      method: "POST",
      url: "/api/player/pair/lookup",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: { pin: reconnectTicket.pin },
    })
    expect(reconnectLookup.statusCode).toBe(200)
    expect(reconnectLookup.json().ticket).toMatchObject({
      screenId: pairedScreenId,
      reconnect: true,
    })

    const reconnectApproved = await app.inject({
      method: "POST",
      url: "/api/player/pair/approve",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        ticketId: reconnectTicket.ticketId,
        screenName: "Ne pas remplacer le nom",
      },
    })
    expect(reconnectApproved.statusCode).toBe(200)
    expect(reconnectApproved.json().reconnected).toBe(true)
    expect(reconnectApproved.json().screen).toMatchObject({
      id: pairedScreenId,
      name: "Écran de test",
      data: { roomId: selectedRoomId, layoutId },
    })

    const reconnectProof = sign(
      "sha256",
      Buffer.from(
        `${reconnectTicket.ticketId}.${reconnectTicket.nonce}.${deviceId}`,
      ),
      privateKey,
    ).toString("base64")
    const reconnectClaim = await app.inject({
      method: "POST",
      url: "/api/player/pair/claim",
      headers: { origin: nativeOrigin },
      payload: {
        ticketId: reconnectTicket.ticketId,
        pin: reconnectTicket.pin,
        nonce: reconnectTicket.nonce,
        deviceId,
        proof: reconnectProof,
      },
    })
    expect(reconnectClaim.statusCode).toBe(201)
    expect(reconnectClaim.json().screenId).toBe(pairedScreenId)
    expect(reconnectClaim.json().deviceToken).not.toBe(deviceToken)

    const previousToken = await app.inject({
      method: "GET",
      url: "/api/player/authorize",
      headers: { authorization: `Device ${deviceToken}` },
    })
    expect(previousToken.statusCode).toBe(401)
    const replacementToken = await app.inject({
      method: "GET",
      url: "/api/player/authorize",
      headers: {
        authorization: `Device ${reconnectClaim.json().deviceToken}`,
      },
    })
    expect(replacementToken.statusCode).toBe(200)
    deviceToken = reconnectClaim.json().deviceToken as string

    const logoAssetId = randomUUID()
    await app.db.getRepository(Asset).save({
      id: logoAssetId,
      instanceId: "default",
      originalName: "logo.png",
      storedName: `${logoAssetId}.png`,
      mime: "image/png",
      size: 128,
      sha256: "logo-sha256",
      status: "ready",
      metadata: {},
      createdAt: now,
      updatedAt: now,
    })
    const logoBannerSetting = {
      instanceName: "Digital Kiosk",
      locale: "fr",
      timeZone: "Europe/Paris",
      logoBanner: {
        enabled: true,
        caption: "**Informations importantes**",
        logos: [{ assetId: logoAssetId, position: 0 }],
      },
    }
    const invalidLogoBanner = await app.inject({
      method: "PUT",
      url: "/api/system/kv/instance.general",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        ...logoBannerSetting,
        logoBanner: {
          enabled: true,
          logos: [{ assetId: randomUUID(), position: 0 }],
        },
      },
    })
    expect(invalidLogoBanner.statusCode).toBe(400)
    const invalidLogoBannerCaption = await app.inject({
      method: "PUT",
      url: "/api/system/kv/instance.general",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        ...logoBannerSetting,
        logoBanner: {
          ...logoBannerSetting.logoBanner,
          caption: "x".repeat(2001),
        },
      },
    })
    expect(invalidLogoBannerCaption.statusCode).toBe(400)
    const configuredLogoBanner = await app.inject({
      method: "PUT",
      url: "/api/system/kv/instance.general",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: logoBannerSetting,
    })
    expect(configuredLogoBanner.statusCode).toBe(200)
    const updateGeneralFields = await app.inject({
      method: "PUT",
      url: "/api/system/kv/instance.general",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        instanceName: "Digital Kiosk",
        locale: "fr",
        timeZone: "Europe/Paris",
      },
    })
    expect(updateGeneralFields.statusCode).toBe(200)
    expect(updateGeneralFields.json().value.logoBanner).toEqual(
      logoBannerSetting.logoBanner,
    )
    const logoBytes = Buffer.from("configured screen logo")
    await mkdir(app.config.importsDir, { recursive: true })
    await writeFile(
      join(app.config.importsDir, `${logoAssetId}.png`),
      logoBytes,
    )
    const logoBlob = await app.inject({
      method: "GET",
      url: `/api/assets/${logoAssetId}/blob`,
      headers: { authorization: `Device ${deviceToken}` },
    })
    expect(logoBlob.statusCode).toBe(200)
    expect(logoBlob.headers["content-type"]).toBe("image/png")
    expect(logoBlob.rawPayload).toEqual(logoBytes)

    const unselectedLogoId = randomUUID()
    await app.db.getRepository(Asset).save({
      id: unselectedLogoId,
      instanceId: "default",
      originalName: "unselected.png",
      storedName: `${unselectedLogoId}.png`,
      mime: "image/png",
      size: 128,
      sha256: "unselected-logo-sha256",
      status: "ready",
      metadata: {},
      createdAt: now,
      updatedAt: now,
    })
    const unselectedLogoBlob = await app.inject({
      method: "GET",
      url: `/api/assets/${unselectedLogoId}/blob`,
      headers: { authorization: `Device ${deviceToken}` },
    })
    expect(unselectedLogoBlob.statusCode).toBe(403)

    const authorized = await app.inject({
      method: "GET",
      url: "/api/player/authorize",
      headers: { authorization: `Device ${deviceToken}` },
    })
    expect(authorized.statusCode).toBe(200)
    expect(authorized.json()).toMatchObject({ authorized: true, deviceId })

    const bootstrap = await app.inject({
      method: "GET",
      url: "/api/player/bootstrap",
      headers: {
        authorization: `Device ${deviceToken}`,
        "x-dk-player-version": "2.0.0",
        "x-dk-player-protocol": "1",
      },
    })
    expect(bootstrap.statusCode).toBe(200)
    expect(bootstrap.json().layout.id).toBe(layoutId)
    expect(bootstrap.json().screen.data.displaySettings).toEqual({
      lowVision: true,
      theme: "light",
      logoBanner: true,
    })
    expect(bootstrap.json().layout.name).toBe("Layout brouillon")
    expect(bootstrap.json().layout.data.widgets[0].name).toBe(
      "Brouillon Calendrier filtré",
    )
    const layoutRevision = bootstrap.json().layoutRevision as string
    expect(layoutRevision).toContain(layoutId)
    expect(bootstrap.json().offlineRetentionDays).toBe(14)
    expect(bootstrap.json().contentReplacement).toMatchObject({
      message: "Accueil temporaire",
      sourceType: "playlist",
      sourceId: otherPlaylistId,
    })
    expect(bootstrap.json().announcements).toEqual([
      expect.objectContaining({
        id: announcementId,
        title: "Entrée secondaire",
        message: "Utiliser l’entrée est.",
        priority: "urgent",
      }),
    ])
    expect(bootstrap.json().broadcast).toEqual({
      defaultItemDurationSeconds: 45,
      heartbeatIntervalSeconds: 90,
      transitionEffect: "slide",
      transitionDurationMs: 1200,
    })
    const playerCommandTypes = [
      "reload",
      "restart",
      "clear-cache",
      "refresh-layout",
      "set-language",
    ] as const
    const queuedCommands = await Promise.all(
      playerCommandTypes.map((command) =>
        app.inject({
          method: "POST",
          url: `/api/screens/${pairedScreenId}/command`,
          headers: { cookie, "x-csrf-token": csrfToken },
          payload: {
            command,
            payload:
              command === "set-language" ? { locale: "en-US" } : {},
            idempotencyKey: `player-command-test-${command}-0001`,
          },
        }),
      ),
    )
    expect(queuedCommands.map((response) => response.statusCode)).toEqual([
      202, 202, 202, 202, 202,
    ])
    const heartbeat = await app.inject({
      method: "POST",
      url: "/api/player/heartbeat",
      headers: { authorization: `Device ${deviceToken}` },
      payload: {
        deviceId,
        status: "online",
        playerVersion: "2.0.0",
        metrics: {},
        currentLayoutId: layoutId,
        currentLayoutRevision: layoutRevision,
      },
    })
    expect(heartbeat.statusCode).toBe(200)
    const deliveredCommands = heartbeat.json().commands as Array<{
      id: string
      type: string
      payload?: Record<string, unknown>
    }>
    expect(deliveredCommands.map(({ type }) => type).sort()).toEqual(
      [...playerCommandTypes].sort(),
    )
    expect(
      deliveredCommands.find(({ type }) => type === "set-language"),
    ).toMatchObject({ payload: { locale: "en-US" } })
    for (const command of deliveredCommands) {
      const acknowledged = await app.inject({
        method: "POST",
        url: "/api/player/command-ack",
        headers: { authorization: `Device ${deviceToken}` },
        payload: { commandId: command.id, success: true },
      })
      expect(acknowledged.statusCode).toBe(200)
    }
    const commandStates = await app.db.getRepository(Command).findBy({
      screenId: pairedScreenId,
    })
    expect(commandStates).toHaveLength(playerCommandTypes.length)
    expect(commandStates.every(({ state }) => state === "acknowledged")).toBe(
      true,
    )
    const onlineScreen = await app.db
      .getRepository(ResourceRecord)
      .findOneByOrFail({
        id: claimed.json().screenId as string,
        kind: "screen",
        instanceId: "default",
      })
    expect(onlineScreen.data.status).toBe("online")
    expect(heartbeat.json().contentReplacement).toMatchObject({
      message: "Accueil temporaire",
      sourceType: "playlist",
      sourceId: otherPlaylistId,
    })
    expect(heartbeat.json().broadcast).toEqual(bootstrap.json().broadcast)
    expect(heartbeat.json().announcements).toEqual(
      bootstrap.json().announcements,
    )
    expect(heartbeat.json().logoBanner).toEqual({
      enabled: true,
      caption: "**Informations importantes**",
      logos: [{ assetId: logoAssetId, position: 0 }],
    })
    expect(heartbeat.json().displaySettings).toEqual({
      lowVision: true,
      theme: "light",
      logoBanner: true,
    })
    expect(heartbeat.json().layoutRevision).toBe(layoutRevision)
    const storedLayout = await app.db
      .getRepository(ResourceRecord)
      .findOneByOrFail({
        id: layoutId,
        kind: "layout",
        instanceId: "default",
      })
    storedLayout.version += 1
    storedLayout.updatedAt = new Date(Date.now() + 1)
    await app.db.getRepository(ResourceRecord).save(storedLayout)
    const changedLayoutHeartbeat = await app.inject({
      method: "POST",
      url: "/api/player/heartbeat",
      headers: { authorization: `Device ${deviceToken}` },
      payload: {
        deviceId,
        status: "online",
        playerVersion: "2.0.0",
        metrics: {},
        currentLayoutId: layoutId,
        currentLayoutRevision: layoutRevision,
      },
    })
    expect(changedLayoutHeartbeat.statusCode).toBe(200)
    expect(changedLayoutHeartbeat.json().layoutRevision).not.toBe(
      layoutRevision,
    )
    expect(bootstrap.json().contract).toMatchObject({
      protocolVersion: 1,
      minimumPlayerVersion: "2.0.0",
      supportedLayoutSchemaVersions: [1],
    })
    const storedPolicy = await app.db
      .getRepository(ResourceRecord)
      .findOneBy({ id: "storage.policy", kind: "setting" })
    if (!storedPolicy)
      throw new Error("La politique de stockage devrait exister.")
    storedPolicy.data.retentionDays = 91
    await app.db.getRepository(ResourceRecord).save(storedPolicy)
    const invalidRetentionBootstrap = await app.inject({
      method: "GET",
      url: "/api/player/bootstrap",
      headers: {
        authorization: `Device ${deviceToken}`,
        "x-dk-player-version": "2.0.0",
        "x-dk-player-protocol": "1",
      },
    })
    expect(invalidRetentionBootstrap.statusCode).toBe(200)
    expect(invalidRetentionBootstrap.json()).not.toHaveProperty(
      "offlineRetentionDays",
    )
    const outdatedPlayer = await app.inject({
      method: "GET",
      url: "/api/player/bootstrap",
      headers: {
        authorization: `Device ${deviceToken}`,
        "x-dk-player-version": "1.3.0",
        "x-dk-player-protocol": "1",
      },
    })
    expect(outdatedPlayer.statusCode).toBe(426)
    expect(outdatedPlayer.json().error.code).toBe("PLAYER_UPDATE_REQUIRED")
    const unsupportedProtocol = await app.inject({
      method: "GET",
      url: "/api/player/bootstrap",
      headers: {
        authorization: `Device ${deviceToken}`,
        "x-dk-player-version": "2.0.0",
        "x-dk-player-protocol": "2",
      },
    })
    expect(unsupportedProtocol.statusCode).toBe(426)

    const diagnostics = await app.inject({
      method: "POST",
      url: "/api/player/diagnostics",
      headers: { authorization: `Device ${deviceToken}` },
      payload: {
        entries: [
          {
            source: "weather",
            code: "WEATHER_REQUEST_FAILED",
            severity: "warn",
          },
          {
            source: "cache",
            code: "SNAPSHOT_CACHE_FAILED",
            severity: "warn",
          },
        ],
      },
    })
    expect(diagnostics.statusCode).toBe(202)
    expect(diagnostics.json()).toEqual({ accepted: 2 })
    const playerLog = await app.inject({
      method: "POST",
      url: "/api/logs",
      headers: { authorization: `Device ${deviceToken}` },
      payload: {
        level: "error",
        source: "player.startup",
        message: "Synchronisation impossible",
        context: {
          client: "player",
          clientTimestamp: "2026-11-24T10:00:00.000Z",
          accessToken: "never-store-this",
        },
      },
    })
    expect(playerLog.statusCode).toBe(201)
    expect(playerLog.json().record).toMatchObject({
      source: `player:${bootstrap.json().screen.id}:player.startup`,
      message: "Synchronisation impossible",
      context: {
        screenId: bootstrap.json().screen.id,
        client: "player",
        clientTimestamp: "2026-11-24T10:00:00.000Z",
        accessToken: "[REDACTED]",
      },
    })
    const playerLogPage = await app.inject({
      method: "GET",
      url: `/api/logs?source=${encodeURIComponent(`player:${bootstrap.json().screen.id}:player.startup`)}`,
      headers: { cookie },
    })
    expect(playerLogPage.statusCode).toBe(200)
    expect(
      playerLogPage
        .json()
        .records.some(
          (record: { id: string }) => record.id === playerLog.json().record.id,
        ),
    ).toBe(true)
    const persistedDiagnostics = await app.db.getRepository(LogEntry).find({
      where: { source: `player:${bootstrap.json().screen.id}:weather` },
    })
    expect(persistedDiagnostics).toHaveLength(1)
    expect(persistedDiagnostics[0].message).toBe(
      "Player diagnostic WEATHER_REQUEST_FAILED",
    )
    expect(persistedDiagnostics[0].context).toEqual({
      screenId: bootstrap.json().screen.id,
      code: "WEATHER_REQUEST_FAILED",
    })
    for (let batch = 0; batch < 6; batch += 1) {
      const retainedDiagnostics = await app.inject({
        method: "POST",
        url: "/api/player/diagnostics",
        headers: { authorization: `Device ${deviceToken}` },
        payload: {
          entries: Array.from({ length: 20 }, () => ({
            source: "media",
            code: "MEDIA_LOAD_FAILED",
            severity: "error",
          })),
        },
      })
      expect(retainedDiagnostics.statusCode).toBe(202)
    }
    const mediaDiagnostics = await app.db
      .getRepository(LogEntry)
      .findBy({ source: `player:${bootstrap.json().screen.id}:media` })
    expect(mediaDiagnostics).toHaveLength(100)
    const invalidDiagnostics = await app.inject({
      method: "POST",
      url: "/api/player/diagnostics",
      headers: { authorization: `Device ${deviceToken}` },
      payload: {
        entries: [
          {
            source: "weather",
            code: "https://example.com/token?secret=not-logged",
            severity: "error",
          },
        ],
      },
    })
    expect(invalidDiagnostics.statusCode).toBe(400)

    const context = await app.inject({
      method: "GET",
      url: "/api/player/context",
      headers: { authorization: `Device ${deviceToken}` },
    })
    expect(context.statusCode).toBe(200)
    expect(context.json().logoBanner).toEqual({
      enabled: true,
      caption: "**Informations importantes**",
      logos: [{ assetId: logoAssetId, position: 0 }],
    })
    expect(context.json().rooms.map((room: { id: string }) => room.id)).toEqual(
      [selectedRoomId],
    )
    expect(
      context.json().meetings.map((meeting: { name: string }) => meeting.name),
    ).toEqual(["Réunion groupe sélectionné"])
    expect(
      context.json().groups.map((group: { id: string }) => group.id),
    ).toEqual([selectedGroupId])
    expect(
      context.json().playlists.map((playlist: { id: string }) => playlist.id),
    ).toEqual(expect.arrayContaining([selectedPlaylistId, otherPlaylistId]))
    expect(context.json().playlists[0].data.items).toHaveLength(1)
    const clearReplacement = await app.inject({
      method: "POST",
      url: "/api/content/replacement/unpublish",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {},
    })
    expect(clearReplacement.statusCode).toBe(200)
    const resumedBootstrap = await app.inject({
      method: "GET",
      url: "/api/player/bootstrap",
      headers: {
        authorization: `Device ${deviceToken}`,
        "x-dk-player-version": "2.0.0",
        "x-dk-player-protocol": "1",
      },
    })
    expect(resumedBootstrap.json().contentReplacement).toBeNull()
    expect(resumedBootstrap.json().layout.id).toBe(layoutId)
    const calendarRevision = context.json().calendarRevision as string
    expect(calendarRevision).toMatch(/^[\da-f]{64}$/)
    const stableCalendarHeartbeat = await app.inject({
      method: "POST",
      url: "/api/player/heartbeat",
      headers: { authorization: `Device ${deviceToken}` },
      payload: {
        deviceId,
        status: "online",
        playerVersion: "2.0.0",
        metrics: {},
        currentCalendarRevision: calendarRevision,
      },
    })
    expect(stableCalendarHeartbeat.statusCode).toBe(200)
    expect(stableCalendarHeartbeat.json().calendarRevision).toBe(
      calendarRevision,
    )
    const addedMeetingId = "1bcb6989-f8e6-40a8-846b-17a639d7b91b"
    await saveResource(addedMeetingId, "meeting", "Réunion ajoutée", {
      title: "Réunion ajoutée",
      roomId: otherRoomId,
      startsAt: new Date(now.getTime() + 120_000).toISOString(),
      endsAt: new Date(now.getTime() + 180_000).toISOString(),
      timeZone: "Europe/Paris",
      status: "scheduled",
    })
    const changedCalendarHeartbeat = await app.inject({
      method: "POST",
      url: "/api/player/heartbeat",
      headers: { authorization: `Device ${deviceToken}` },
      payload: {
        deviceId,
        status: "online",
        playerVersion: "2.0.0",
        metrics: {},
        currentCalendarRevision: calendarRevision,
      },
    })
    expect(changedCalendarHeartbeat.statusCode).toBe(200)
    expect(changedCalendarHeartbeat.json().calendarRevision).not.toBe(
      calendarRevision,
    )
    const playerRecurringMeetingId = "b04d9f9e-72ca-4b2d-8a3c-286850f2d86c"
    const playerOccurrenceStart = new Date(now.getTime() + 10 * 60_000)
    await saveResource(
      playerRecurringMeetingId,
      "meeting",
      "Occurrence annulée sur Player",
      {
        title: "Occurrence annulée sur Player",
        roomId: selectedRoomId,
        startsAt: playerOccurrenceStart.toISOString(),
        endsAt: new Date(
          playerOccurrenceStart.getTime() + 30 * 60_000,
        ).toISOString(),
        timeZone: "Europe/Paris",
        status: "scheduled",
        recurrence: { frequency: "weekly", interval: 1, count: 1 },
        occurrenceOverrides: [
          {
            occurrenceStartsAt: playerOccurrenceStart.toISOString(),
            status: "cancelled",
          },
        ],
      },
    )
    const recurringPlayerContext = await app.inject({
      method: "GET",
      url: "/api/player/context",
      headers: { authorization: `Device ${deviceToken}` },
    })
    expect(
      recurringPlayerContext
        .json()
        .meetings.find(
          (meeting: { id: string }) => meeting.id === playerRecurringMeetingId,
        ),
    ).toMatchObject({
      occurrenceId: `${playerRecurringMeetingId}@${playerOccurrenceStart.toISOString()}`,
      data: { status: "cancelled" },
    })
    await app.db.getRepository(ResourceRecord).delete({
      id: playerRecurringMeetingId,
      kind: "meeting",
      instanceId: "default",
    })
    await app.db.getRepository(ResourceRecord).delete({
      id: addedMeetingId,
      kind: "meeting",
      instanceId: "default",
    })

    const screenId = bootstrap.json().screen.id as string
    const hideCalendarDraft = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        id: layoutId,
        name: "Layout avec calendrier masqué",
        data: {
          ...draftData,
          widgets: draftData.widgets.map((widget: Record<string, unknown>) =>
            widget.type === "calendar" ? { ...widget, hidden: true } : widget,
          ),
        },
      },
    })
    expect(hideCalendarDraft.statusCode).toBe(200)
    const publishHiddenCalendar = await app.inject({
      method: "POST",
      url: `/api/layouts/${layoutId}/publish`,
      headers: { cookie, "x-csrf-token": csrfToken },
    })
    expect(publishHiddenCalendar.statusCode).toBe(200)
    const hiddenCalendarContext = await app.inject({
      method: "GET",
      url: "/api/player/context",
      headers: { authorization: `Device ${deviceToken}` },
    })
    expect(hiddenCalendarContext.statusCode).toBe(200)
    expect(hiddenCalendarContext.json().rooms).toHaveLength(2)
    expect(hiddenCalendarContext.json().meetings).toHaveLength(2)

    const clearedAssignment = await app.inject({
      method: "PUT",
      url: `/api/screens/${screenId}`,
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        name: "Écran de test",
        roomId: null,
        layoutId: null,
      },
    })
    expect(clearedAssignment.statusCode).toBe(200)
    expect(clearedAssignment.json().record.data).toMatchObject({
      roomId: null,
      layoutId: null,
      status: "online",
      platform: "test",
      deviceName: "Player de test",
    })
    const restoredAssignment = await app.inject({
      method: "PUT",
      url: `/api/screens/${screenId}`,
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        name: "Écran de test",
        roomId: selectedRoomId,
        layoutId,
      },
    })
    expect(restoredAssignment.statusCode).toBe(200)
    const filteredScreens = await app.inject({
      method: "GET",
      url: `/api/screens?status=online&roomId=${selectedRoomId}&limit=1&offset=0`,
      headers: { cookie },
    })
    expect(filteredScreens.statusCode).toBe(200)
    expect(filteredScreens.json().meta.total).toBe(1)
    expect(filteredScreens.json().records[0].id).toBe(screenId)

    const legacyLayout = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: {
        id: layoutId,
        name: "Layout sans filtres",
        data: {
          format: "landscape",
          resolution: { width: 1920, height: 1080 },
          widgets: [
            {
              id: "85858a67-6409-4203-b1c9-08c008918cbd",
              type: "calendar",
              name: "Calendrier historique",
              x: 0,
              y: 0,
              width: 50,
              height: 50,
              config: {},
            },
          ],
          state: "active",
        },
      },
    })
    expect(legacyLayout.statusCode).toBe(200)
    const publishLegacyLayout = await app.inject({
      method: "POST",
      url: `/api/layouts/${layoutId}/publish`,
      headers: { cookie, "x-csrf-token": csrfToken },
    })
    expect(publishLegacyLayout.statusCode).toBe(200)
    const legacyBootstrap = await app.inject({
      method: "GET",
      url: "/api/player/bootstrap",
      headers: { authorization: `Device ${deviceToken}` },
    })
    expect(legacyBootstrap.statusCode).toBe(200)
    expect(legacyBootstrap.json().contract).toMatchObject({
      minimumPlayerVersion: "2.0.0",
      supportedLayoutSchemaVersions: [1],
    })
    const unfilteredContext = await app.inject({
      method: "GET",
      url: "/api/player/context",
      headers: { authorization: `Device ${deviceToken}` },
    })
    expect(unfilteredContext.statusCode).toBe(200)
    expect(unfilteredContext.json().rooms).toHaveLength(2)
    expect(unfilteredContext.json().meetings).toHaveLength(2)

    const unauthorizedBootstrap = await app.inject({
      method: "GET",
      url: "/api/player/bootstrap",
    })
    expect(unauthorizedBootstrap.statusCode).toBe(401)

    const replay = await app.inject({
      method: "POST",
      url: "/api/player/pair/claim",
      payload: {
        ticketId: ticket.ticketId,
        pin: ticket.pin,
        nonce: ticket.nonce,
        deviceId,
        proof,
      },
    })
    expect(replay.statusCode).toBe(409)

    const renewalChallengeResponse = await app.inject({
      method: "POST",
      url: "/api/player/renew-challenge",
      headers: { authorization: `Device ${deviceToken}` },
      payload: {},
    })
    expect(renewalChallengeResponse.statusCode).toBe(201)
    const renewalChallenge = renewalChallengeResponse.json() as {
      challengeId: string
      nonce: string
      deviceId: string
      screenId: string
    }
    expect(renewalChallenge).toMatchObject({
      deviceId,
      screenId,
    })
    expect(renewalChallengeResponse.body).not.toContain(deviceToken)
    const renewalProof = sign(
      "sha256",
      Buffer.from(
        `${renewalChallenge.challengeId}.${renewalChallenge.nonce}.${deviceId}.${screenId}`,
      ),
      privateKey,
    ).toString("base64")
    const invalidRenewalProof = Buffer.from(renewalProof, "base64")
    invalidRenewalProof[0] ^= 1
    const rejectedRenewal = await app.inject({
      method: "POST",
      url: "/api/player/rotate-token",
      headers: { authorization: `Device ${deviceToken}` },
      payload: {
        challengeId: renewalChallenge.challengeId,
        nonce: renewalChallenge.nonce,
        proof: invalidRenewalProof.toString("base64"),
      },
    })
    expect(rejectedRenewal.statusCode).toBe(401)
    expect(rejectedRenewal.json().error.code).toBe("RENEWAL_PROOF_INVALID")
    const renewed = await app.inject({
      method: "POST",
      url: "/api/player/rotate-token",
      headers: { authorization: `Device ${deviceToken}` },
      payload: {
        challengeId: renewalChallenge.challengeId,
        nonce: renewalChallenge.nonce,
        proof: renewalProof,
      },
    })
    expect(renewed.statusCode).toBe(201)
    expect(renewed.json()).toMatchObject({
      screenId,
      previousTokenRevoked: true,
    })
    const renewedToken = renewed.json().deviceToken as string
    expect(renewedToken).toBeTruthy()
    expect(renewedToken).not.toBe(deviceToken)
    const oldTokenAuthorization = await app.inject({
      method: "GET",
      url: "/api/player/authorize",
      headers: { authorization: `Device ${deviceToken}` },
    })
    expect(oldTokenAuthorization.statusCode).toBe(401)
    const renewedAuthorization = await app.inject({
      method: "GET",
      url: "/api/player/authorize",
      headers: { authorization: `Device ${renewedToken}` },
    })
    expect(renewedAuthorization.statusCode).toBe(200)
    const replayedRenewal = await app.inject({
      method: "POST",
      url: "/api/player/rotate-token",
      headers: { authorization: `Device ${renewedToken}` },
      payload: {
        challengeId: renewalChallenge.challengeId,
        nonce: renewalChallenge.nonce,
        proof: renewalProof,
      },
    })
    expect(replayedRenewal.statusCode).toBe(409)
    const revoked = await app.inject({
      method: "POST",
      url: "/api/player/pair/revoke",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: { ticketId: ticket.ticketId },
    })
    expect(revoked.statusCode).toBe(200)
    const revokedTokenAuthorization = await app.inject({
      method: "GET",
      url: "/api/player/authorize",
      headers: { authorization: `Device ${renewedToken}` },
    })
    expect(revokedTokenAuthorization.statusCode).toBe(401)
  })

  it("keeps explicitly rejected Player pairing tickets terminal", async () => {
    const credentials = {
      username: "pairing-rejection-admin",
      displayName: "Administrateur pairing",
      password: "A-secure-test-password-2026",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const cookie = cookieFrom(login)
    const csrfToken = login.json().csrfToken as string
    const initialized = await app.inject({
      method: "POST",
      url: "/api/player/pair/init",
      payload: {
        deviceId: randomUUID(),
        deviceName: "Player à refuser",
        platform: "macOS",
        publicKey:
          "-----BEGIN PUBLIC KEY----- test public key -----END PUBLIC KEY-----",
      },
    })
    expect(initialized.statusCode).toBe(201)
    const ticket = initialized.json() as {
      ticketId: string
      nonce: string
    }
    const statusUrl = `/api/player/pair/status?ticketId=${ticket.ticketId}&nonce=${ticket.nonce}`
    const pending = await app.inject({ method: "GET", url: statusUrl })
    expect(pending.json().ticket.state).toBe("pending")

    const rejected = await app.inject({
      method: "POST",
      url: "/api/player/pair/reject",
      headers: { cookie, "x-csrf-token": csrfToken },
      payload: { ticketId: ticket.ticketId },
    })
    expect(rejected.statusCode).toBe(200)
    expect(rejected.json().ticket.state).toBe("rejected")

    const storedTicket = await app.db
      .getRepository(PairingTicket)
      .findOneByOrFail({ id: ticket.ticketId })
    storedTicket.expiresAt = new Date(Date.now() - 1)
    await app.db.getRepository(PairingTicket).save(storedTicket)
    const stillRejected = await app.inject({ method: "GET", url: statusUrl })
    expect(stillRejected.json().ticket.state).toBe("rejected")

    const pendingRequests = await app.inject({
      method: "GET",
      url: "/api/player/pair/requests",
      headers: { cookie },
    })
    expect(pendingRequests.json().records).toEqual([])
  })

  it("audits malformed Player pairing claims without retaining credentials", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/player/pair/claim",
      payload: { pin: "sensitive-pin", nonce: "sensitive-nonce" },
    })
    expect(response.statusCode).toBe(400)

    const failures = await app.db.getRepository(Audit).findBy({
      action: "claim",
      resource: "pairing",
      outcome: "failure",
    })
    expect(failures).toHaveLength(1)
    expect(failures[0]?.details).toEqual({ code: "VALIDATION_ERROR" })
    expect(JSON.stringify(failures[0]?.details)).not.toContain("sensitive-pin")
    expect(JSON.stringify(failures[0]?.details)).not.toContain(
      "sensitive-nonce",
    )
  })

  it("revokes a Player ticket after five invalid claims and audits each failure", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    })
    const deviceId = "test-device-failed-attempts-001"
    const initialized = await app.inject({
      method: "POST",
      url: "/api/player/pair/init",
      payload: {
        deviceId,
        deviceName: "Player tentatives invalides",
        platform: "test",
        publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
      },
    })
    const ticket = initialized.json() as {
      ticketId: string
      pin: string
      nonce: string
    }
    const proof = sign(
      "sha256",
      Buffer.from(`${ticket.ticketId}.${ticket.nonce}.${deviceId}`),
      privateKey,
    ).toString("base64")
    const incorrectPin = `${
      ticket.pin[0] === "0" ? "1" : "0"
    }${ticket.pin.slice(1)}`

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await app.inject({
        method: "POST",
        url: "/api/player/pair/claim",
        payload: {
          ticketId: ticket.ticketId,
          pin: incorrectPin,
          nonce: ticket.nonce,
          deviceId,
          proof,
        },
      })
      expect(response.statusCode).toBe(attempt === 5 ? 429 : 401)
    }

    const status = await app.inject({
      method: "GET",
      url: `/api/player/pair/status?ticketId=${ticket.ticketId}&nonce=${ticket.nonce}`,
    })
    expect(status.json().ticket.state).toBe("revoked")
    const storedTicket = await app.db
      .getRepository(PairingTicket)
      .findOneByOrFail({ id: ticket.ticketId })
    expect(storedTicket.attemptCount).toBe(5)

    const failures = await app.db.getRepository(Audit).findBy({
      action: "claim",
      resource: "pairing",
      outcome: "failure",
    })
    expect(failures).toHaveLength(5)
    expect(failures.map(({ details }) => details.code)).toEqual([
      "PAIR_PROOF_INVALID",
      "PAIR_PROOF_INVALID",
      "PAIR_PROOF_INVALID",
      "PAIR_PROOF_INVALID",
      "PAIR_LOCKED",
    ])
    const auditDetails = JSON.stringify(failures.map(({ details }) => details))
    expect(auditDetails).not.toContain(ticket.pin)
    expect(auditDetails).not.toContain(ticket.nonce)
    expect(auditDetails).not.toContain(proof)
  })

  it("returns a client rate-limit error instead of an internal error", async () => {
    const statusCodes: number[] = []
    const errorCodes: string[] = []
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await app.inject({
        method: "POST",
        url: "/api/player/pair/claim",
        payload: {},
      })
      statusCodes.push(response.statusCode)
      errorCodes.push(response.json().error.code)
    }
    expect(statusCodes.at(-1)).toBe(429)
    expect(errorCodes.at(-1)).toBe("RATE_LIMITED")
  })

  it("authenticates private HTTP mobile pairing and API calls with Ed25519 proofs", async () => {
    const username = "signed-mobile-admin"
    const password = "SignedMobilePass2026!"
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: { username, password, displayName: "Admin mobile signé" },
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username, password },
    })
    const publicKey = generateKeyPairSync("ed25519")
    const publicKeyBytes = publicKey.publicKey
      .export({ format: "der", type: "spki" })
      .subarray(-32)
    const publicKeyBase64 = publicKeyBytes.toString("base64url")
    const deviceId = "signed-mobile-device-0001"
    const initUrl = "/api/mobile/connect/init"
    const initBody = Buffer.from(
      JSON.stringify({
        deviceId,
        deviceName: "Companion signé",
        platform: "test",
        publicKey: publicKeyBase64,
      }),
    )
    const initialized = await app.inject({
      method: "POST",
      url: initUrl,
      headers: {
        "content-type": "application/json",
        ...mobileSignatureHeaders(
          publicKey.privateKey,
          `init:${deviceId}`,
          "POST",
          initUrl,
          initBody,
        ),
      },
      payload: initBody,
    })
    expect(initialized.statusCode).toBe(201)
    expect(initialized.json().pollToken).toBeUndefined()
    const requestId = initialized.json().requestId as string
    const adminCookie = cookieFrom(login)
    const approved = await app.inject({
      method: "POST",
      url: "/mobile/connect/authorize",
      headers: {
        cookie: adminCookie,
        host: "127.0.0.1:8461",
        origin: "http://127.0.0.1:8461",
      },
      payload: { requestId, approved: true },
    })
    expect(approved.statusCode).toBe(200)

    const statusUrl = `/api/mobile/connect/status?requestId=${requestId}`
    const status = await app.inject({
      method: "GET",
      url: statusUrl,
      headers: mobileSignatureHeaders(
        publicKey.privateKey,
        requestId,
        "GET",
        statusUrl,
        Buffer.alloc(0),
      ),
    })
    expect(status.statusCode, status.body).toBe(200)
    expect(status.json().exchangeToken).toBeUndefined()

    const exchangeUrl = "/api/mobile/connect/exchange"
    const exchangeBody = Buffer.from(JSON.stringify({ requestId }))
    const exchange = await app.inject({
      method: "POST",
      url: exchangeUrl,
      headers: {
        "content-type": "application/json",
        ...mobileSignatureHeaders(
          publicKey.privateKey,
          requestId,
          "POST",
          exchangeUrl,
          exchangeBody,
        ),
      },
      payload: exchangeBody,
    })
    expect(exchange.statusCode).toBe(201)
    expect(exchange.json().accessToken).toBeUndefined()
    let credentialId = exchange.json().credentialId as string

    const screensUrl = "/api/screens"
    const loadScreens = () =>
      app.inject({
        method: "GET",
        url: screensUrl,
        headers: mobileSignatureHeaders(
          publicKey.privateKey,
          credentialId,
          "GET",
          screensUrl,
          Buffer.alloc(0),
        ),
      })
    expect((await loadScreens()).statusCode).toBe(200)

    const remoteStatusUrl = "/api/mobile/connect/remote/status"
    const remoteStatus = await app.inject({
      method: "GET",
      url: remoteStatusUrl,
      headers: mobileSignatureHeaders(
        publicKey.privateKey,
        credentialId,
        "GET",
        remoteStatusUrl,
        Buffer.alloc(0),
      ),
    })
    expect(remoteStatus.statusCode).toBe(200)
    expect(remoteStatus.json()).toMatchObject({
      transport: "private-overlay",
      browserAccess: false,
      signatureRequired: true,
      cookieSessions: false,
      allowedAddressRanges: ["100.64.0.0/10"],
    })

    const rotateUrl = "/api/mobile/connect/rotate"
    const rotate = await app.inject({
      method: "POST",
      url: rotateUrl,
      headers: mobileSignatureHeaders(
        publicKey.privateKey,
        credentialId,
        "POST",
        rotateUrl,
        Buffer.alloc(0),
      ),
    })
    expect(rotate.statusCode).toBe(200)
    expect(rotate.json().accessToken).toBeUndefined()
    credentialId = rotate.json().credentialId as string
    expect((await loadScreens()).statusCode).toBe(200)

    const revokeUrl = "/api/mobile/connect/revoke"
    const revoke = await app.inject({
      method: "POST",
      url: revokeUrl,
      headers: mobileSignatureHeaders(
        publicKey.privateKey,
        credentialId,
        "POST",
        revokeUrl,
        Buffer.alloc(0),
      ),
    })
    expect(revoke.statusCode).toBe(200)
    expect((await loadScreens()).statusCode).toBe(401)
  })

  it("supports signed mobile pairing, blocks browser sessions and revokes credentials", async () => {
    const username = "mobile-approval-admin"
    const password = "MobileApprovalPass2026!"
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: { username, password, displayName: "Admin mobile" },
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username, password },
    })
    const adminCookie = cookieFrom(login)
    const adminCsrfToken = login.json().csrfToken as string
    const signingKey = generateKeyPairSync("ed25519")
    const publicKey = signingKey.publicKey
      .export({ format: "der", type: "spki" })
      .subarray(-32)
      .toString("base64url")
    const initUrl = "/api/mobile/connect/init"
    const initBody = Buffer.from(JSON.stringify({
      deviceId: "flutter-manager-test-device-001",
      deviceName: "Companion de test",
      platform: "test",
      publicKey,
      clientVersion: "2.0.0",
      osVersion: "Android 15",
      requestIp: "192.0.2.1",
    }))
    const init = await app.inject({
      method: "POST",
      url: initUrl,
      headers: {
        "content-type": "application/json",
        ...mobileSignatureHeaders(
          signingKey.privateKey,
          "init:flutter-manager-test-device-001",
          "POST",
          initUrl,
          initBody,
        ),
      },
      payload: initBody,
    })
    expect(init.statusCode).toBe(201)
    const { requestId } = init.json() as { requestId: string }
    const approvalLink = await app.inject({
      method: "GET",
      url: `/mobile/connect/approve?requestId=${requestId}`,
    })
    expect(approvalLink.statusCode).toBe(302)
    expect(approvalLink.headers.location).toBe(
      `/mobile/connect/enroll?requestId=${requestId}`,
    )
    expect(approvalLink.body).not.toContain(requestId)

    const unauthenticatedRequests = await app.inject({
      method: "GET",
      url: "/api/mobile/connect/requests",
    })
    expect(unauthenticatedRequests.statusCode).toBe(401)

    const connectionRequests = await app.inject({
      method: "GET",
      url: "/api/mobile/connect/requests",
      headers: { cookie: adminCookie },
    })
    expect(connectionRequests.statusCode).toBe(200)
    expect(connectionRequests.json().records[0]).toMatchObject({
      name: "Companion de test",
      platform: "test",
      clientVersion: "2.0.0",
      osVersion: "Android 15",
      requestIp: expect.any(String),
    })
    expect(connectionRequests.json().records[0].requestIp).not.toBe("192.0.2.1")
    expect(connectionRequests.json().records[0].scopes).toEqual(
      expect.arrayContaining([
        "layouts:write",
        "playlists:write",
        "assets:write",
        "rooms:write",
        "meetings:write",
      ]),
    )
    expect(connectionRequests.json().records[0].scopes).not.toContain("*")

    const crossOriginDecision = await app.inject({
      method: "POST",
      url: "/mobile/connect/authorize",
      headers: {
        cookie: adminCookie,
        host: "127.0.0.1:8461",
        origin: "https://attacker.example",
      },
      payload: { requestId, approved: true },
    })
    expect(crossOriginDecision.statusCode).toBe(403)

    const decision = await app.inject({
      method: "POST",
      url: "/mobile/connect/authorize",
      headers: {
        cookie: adminCookie,
        host: "127.0.0.1:8461",
        origin: "http://127.0.0.1:8461",
      },
      payload: { requestId, approved: true },
    })
    expect(decision.statusCode).toBe(200)
    expect(decision.json().state).toBe("approved")

    const statusUrl = `/api/mobile/connect/status?requestId=${requestId}`
    const status = await app.inject({
      method: "GET",
      url: statusUrl,
      headers: mobileSignatureHeaders(
        signingKey.privateKey,
        requestId,
        "GET",
        statusUrl,
        Buffer.alloc(0),
      ),
    })
    expect(status.statusCode).toBe(200)
    expect(status.json().state).toBe("approved")

    const exchangeUrl = "/api/mobile/connect/exchange"
    const exchangeBody = Buffer.from(JSON.stringify({ requestId }))
    const exchange = await app.inject({
      method: "POST",
      url: exchangeUrl,
      headers: {
        "content-type": "application/json",
        ...mobileSignatureHeaders(
          signingKey.privateKey,
          requestId,
          "POST",
          exchangeUrl,
          exchangeBody,
        ),
      },
      payload: exchangeBody,
    })
    expect(exchange.statusCode).toBe(201)
    expect(exchange.json()).toMatchObject({
      accountName: username,
      instanceId: expect.any(String),
      instanceName: expect.any(String),
    })
    const originalInstanceId = exchange.json().instanceId as string
    let credentialId = exchange.json().credentialId as string
    expect(exchange.json().scopes).toEqual(
      connectionRequests.json().records[0].scopes,
    )
    expect(exchange.json().scopes).not.toContain("security:write")

    const initialSessions = await app.inject({
      method: "GET",
      url: "/api/mobile/connect/sessions",
      headers: { cookie: adminCookie },
    })
    expect(initialSessions.statusCode).toBe(200)
    expect(initialSessions.json().records).toHaveLength(1)
    expect(initialSessions.json().records[0]).toMatchObject({
      name: "Companion de test",
      platform: "test",
      deviceId: "flutter-manager-test-device-001",
    })
    const originalCredentialId = initialSessions.json().records[0].id as string
    const originalCredential = await app.db
      .getRepository(ApiCredential)
      .findOneByOrFail({ id: originalCredentialId })
    expect(originalCredential.expiresAt!.getTime()).toBeGreaterThan(
      Date.now() + 23 * 60 * 60 * 1000,
    )

    const mobileSignedHeaders = (
      method: string,
      url: string,
      payload?: unknown,
    ) => {
      const body =
        payload === undefined
          ? Buffer.alloc(0)
          : Buffer.from(JSON.stringify(payload))
      return {
        ...(payload === undefined ? {} : { "content-type": "application/json" }),
        ...mobileSignatureHeaders(
          signingKey.privateKey,
          credentialId,
          method,
          url,
          body,
        ),
      }
    }
    const createSecondInstance = await app.inject({
      method: "POST",
      url: "/api/auth/instances",
      headers: {
        cookie: adminCookie,
        "x-csrf-token": adminCsrfToken,
      },
      payload: { name: "Instance Companion secondaire" },
    })
    expect(createSecondInstance.statusCode).toBe(201)
    const secondInstanceId = createSecondInstance.json().instance.id as string
    const limitedMembership = await app.db
      .getRepository(InstanceMembership)
      .findOneByOrFail({ instanceId: secondInstanceId, username })
    limitedMembership.role = "viewer"
    limitedMembership.permissions = []
    limitedMembership.groupIds = []
    await app.db.getRepository(InstanceMembership).save(limitedMembership)

    const mobileInstances = await app.inject({
      method: "GET",
      url: "/api/mobile/connect/instances",
      headers: mobileSignedHeaders("GET", "/api/mobile/connect/instances"),
    })
    expect(mobileInstances.statusCode).toBe(200)
    expect(
      mobileInstances.json().records.map((item: { id: string }) => item.id),
    ).toContain(secondInstanceId)
    expect(
      mobileInstances
        .json()
        .records.find((item: { active: boolean }) => item.active),
    ).toBeTruthy()

    const unauthorizedSwitch = await app.inject({
      method: "POST",
      url: "/api/mobile/connect/instances/00000000-0000-4000-8000-000000000000/activate",
      headers: mobileSignedHeaders(
        "POST",
        "/api/mobile/connect/instances/00000000-0000-4000-8000-000000000000/activate",
      ),
    })
    expect(unauthorizedSwitch.statusCode).toBe(403)

    const mobileSwitch = await app.inject({
      method: "POST",
      url: `/api/mobile/connect/instances/${secondInstanceId}/activate`,
      headers: mobileSignedHeaders(
        "POST",
        `/api/mobile/connect/instances/${secondInstanceId}/activate`,
      ),
    })
    expect(mobileSwitch.statusCode).toBe(200)
    expect(mobileSwitch.json()).toMatchObject({
      activeInstanceId: secondInstanceId,
      instanceId: secondInstanceId,
      instanceName: "Instance Companion secondaire",
    })
    const switchedCredential = await app.db
      .getRepository(ApiCredential)
      .findOneByOrFail({ id: originalCredentialId })
    expect(switchedCredential.instanceId).toBe(secondInstanceId)
    expect(switchedCredential.scopes).toEqual(exchange.json().scopes)
    const switchedRooms = await app.inject({
      method: "GET",
      url: "/api/rooms",
      headers: mobileSignedHeaders("GET", "/api/rooms"),
    })
    expect(switchedRooms.statusCode).toBe(200)
    const lowPermissionWrite = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: mobileSignedHeaders(
        "POST",
        "/api/rooms",
        { name: "Salle refusée au profil viewer", number: "M-02" },
      ),
      payload: { name: "Salle refusée au profil viewer", number: "M-02" },
    })
    expect(lowPermissionWrite.statusCode).toBe(403)
    const switchBack = await app.inject({
      method: "POST",
      url: `/api/mobile/connect/instances/${originalInstanceId}/activate`,
      headers: mobileSignedHeaders(
        "POST",
        `/api/mobile/connect/instances/${originalInstanceId}/activate`,
      ),
    })
    expect(switchBack.statusCode).toBe(200)
    const restoredPermissionWrite = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: mobileSignedHeaders(
        "POST",
        "/api/rooms",
        { name: "Salle restaurée au profil admin", number: "M-03" },
      ),
      payload: { name: "Salle restaurée au profil admin", number: "M-03" },
    })
    expect(restoredPermissionWrite.statusCode).toBe(201)

    const mobileRooms = await app.inject({
      method: "GET",
      url: "/api/rooms",
      headers: mobileSignedHeaders("GET", "/api/rooms"),
    })
    expect(mobileRooms.statusCode).toBe(200)
    const mobileRoomCreated = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers: mobileSignedHeaders(
        "POST",
        "/api/rooms",
        { name: "Salle mobile", number: "M-01" },
      ),
      payload: { name: "Salle mobile", number: "M-01" },
    })
    expect(mobileRoomCreated.statusCode).toBe(201)
    const deniedApiKeys = await app.inject({
      method: "GET",
      url: "/api/auth/api-keys",
      headers: mobileSignedHeaders("GET", "/api/auth/api-keys"),
    })
    expect(deniedApiKeys.statusCode).toBe(403)

    const mobileSession = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: mobileSignedHeaders("GET", "/api/auth/session"),
    })
    expect(mobileSession.statusCode).toBe(200)
    expect(mobileSession.json().user.role).toBe("mobile-manager")
    expect(mobileSession.json().user.permissions).toContain("screens:write")

    const rsaPair = generateKeyPairSync("rsa", { modulusLength: 2048 })
    const rsaPublicKey = rsaPair.publicKey
    const otherPendingTickets = Array.from({ length: 100 }, (_, index) => {
      const now = new Date()
      return {
        id: randomUUID(),
        instanceId: null,
        deviceId: `other-player-${index}`,
        deviceName: `Other player ${index}`,
        platform: "test",
        publicKey: rsaPublicKey.export({ type: "spki", format: "pem" }).toString(),
        pinHash: hashOpaque(
          `other-pin-${index}`,
          "test-token-pepper-with-at-least-32-characters",
        ),
        nonceHash: hashOpaque(
          `other-nonce-${index}`,
          "test-token-pepper-with-at-least-32-characters",
        ),
        state: "pending",
        attemptCount: 0,
        deviceFingerprint: null,
        approvedBy: null,
        screenId: null,
        expiresAt: new Date(now.getTime() + 5 * 60_000),
        createdAt: new Date(now.getTime() - 60_000),
        updatedAt: now,
      }
    })
    await app.db.getRepository(PairingTicket).save(otherPendingTickets)
    const playerInit = await app.inject({
      method: "POST",
      url: "/api/player/pair/init",
      payload: {
        deviceId: "flutter-manager-player-lookup-01",
        deviceName: "Player accueil",
        platform: "test",
        publicKey: rsaPublicKey.export({ type: "spki", format: "pem" }).toString(),
      },
    })
    const playerTicket = playerInit.json() as {
      ticketId: string
      pin: string
    }
    expect(playerInit.statusCode).toBe(201)
    const lookup = await app.inject({
      method: "POST",
      url: "/api/player/pair/lookup",
      headers: mobileSignedHeaders(
        "POST",
        "/api/player/pair/lookup",
        { pin: playerTicket.pin },
      ),
      payload: { pin: playerTicket.pin },
    })
    expect(lookup.statusCode).toBe(200)
    expect(lookup.json().ticket.id).toBe(playerTicket.ticketId)
    const wrongPin = `${
      playerTicket.pin[0] === "0" ? "1" : "0"
    }${playerTicket.pin.slice(1)}`
    const missingPair = await app.inject({
      method: "POST",
      url: "/api/player/pair/lookup",
      headers: mobileSignedHeaders(
        "POST",
        "/api/player/pair/lookup",
        { pin: wrongPin },
      ),
      payload: { pin: wrongPin },
    })
    expect(missingPair.statusCode).toBe(404)
    expect(missingPair.json().error.message).toBe(
      "PIN invalide ou expiré, ou demande de pairing déjà traitée.",
    )

    const oldCredentialId = credentialId
    const rotation = await app.inject({
      method: "POST",
      url: "/api/mobile/connect/rotate",
      headers: mobileSignedHeaders(
        "POST",
        "/api/mobile/connect/rotate",
      ),
    })
    expect(rotation.statusCode).toBe(200)
    credentialId = rotation.json().credentialId as string
    expect(credentialId).not.toBe(oldCredentialId)
    expect(await app.db.getRepository(ApiCredential).findOneBy({
        id: originalCredentialId,
      })).toBeNull()
    const staleMobileAccess = await app.inject({
      method: "GET",
      url: "/api/rooms",
      headers: mobileSignatureHeaders(
        signingKey.privateKey,
        oldCredentialId,
        "GET",
        "/api/rooms",
        Buffer.alloc(0),
      ),
    })
    expect(staleMobileAccess.statusCode).toBe(401)
    const rotatedSessions = await app.inject({
      method: "GET",
      url: "/api/mobile/connect/sessions",
      headers: { cookie: adminCookie },
    })
    expect(rotatedSessions.statusCode).toBe(200)
    expect(rotatedSessions.json().records).toHaveLength(1)
    const rotatedCredentialId = rotatedSessions.json().records[0].id as string
    expect(rotatedCredentialId).not.toBe(originalCredentialId)

    const webSession = await app.inject({
      method: "GET",
      url: "/api/mobile/connect/web-session",
      headers: mobileSignedHeaders(
        "GET",
        "/api/mobile/connect/web-session",
      ),
    })
    expect(webSession.statusCode).toBe(410)
    expect(webSession.json().error.code).toBe("MOBILE_WEB_SESSION_DISABLED")

    const revoked = await app.inject({
      method: "DELETE",
      url: `/api/mobile/connect/sessions/${rotatedCredentialId}`,
      headers: {
        cookie: adminCookie,
        "x-csrf-token": adminCsrfToken,
      },
    })
    expect(revoked.statusCode).toBe(200)
    const noMobileSessions = await app.inject({
      method: "GET",
      url: "/api/mobile/connect/sessions",
      headers: { cookie: adminCookie },
    })
    expect(noMobileSessions.json().records).toEqual([])
    const expiredCredentialId = "f589c5e6-00ad-4ca3-b58c-cc52dbdb3f95"
    const expiredAt = new Date(Date.now() - 60_000)
    await app.db.getRepository(ApiCredential).save({
      id: expiredCredentialId,
      instanceId: "default",
      ownerType: "mobile-manager",
      ownerId: "expired-mobile-device",
      tokenHash: sha256("expired-mobile-session-token"),
      scopes: ["screens:read"],
      expiresAt: expiredAt,
      revokedAt: null,
      createdAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000),
      lastUsedAt: null,
    })
    const expiredConnection = await app.db.getRepository(ResourceRecord).save({
      id: "d93f2d77-9f60-48c6-b012-282c38b49925",
      instanceId: "default",
      kind: "mobile-connect",
      name: "Appareil expiré",
      data: {
        state: "consumed",
        deviceId: "expired-mobile-device",
        deviceName: "Appareil expiré",
        platform: "test",
        approvedBy: username,
        credentialId: expiredCredentialId,
      },
      version: 1,
      createdAt: expiredAt,
      updatedAt: expiredAt,
    })
    const expiredSessionHash = sha256("expired-mobile-web-session")
    await app.db.getRepository(Session).save({
      idHash: expiredSessionHash,
      username: `mobile-manager:${expiredCredentialId}`,
      csrfHash: sha256("expired-mobile-web-csrf"),
      expiresAt: new Date(Date.now() + 60_000),
      lastSeenAt: new Date(),
      createdAt: new Date(),
    })
    const foreignCredentialId = "48f50a51-99e3-48d7-9da4-b87f59c94457"
    await app.db.getRepository(ApiCredential).save({
      id: foreignCredentialId,
      instanceId: "default",
      ownerType: "mobile-manager",
      ownerId: "another-user-device",
      tokenHash: sha256("another-users-mobile-token"),
      scopes: ["screens:read"],
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      revokedAt: null,
      createdAt: new Date(),
      lastUsedAt: null,
    })
    await app.db.getRepository(ResourceRecord).save({
      id: "af161bd2-bac7-46a7-9140-5e5af3d67a78",
      instanceId: "default",
      kind: "mobile-connect",
      name: "Appareil d’un autre utilisateur",
      data: {
        state: "consumed",
        deviceId: "another-user-device",
        deviceName: "Appareil d’un autre utilisateur",
        platform: "test",
        approvedBy: "another-user",
        credentialId: foreignCredentialId,
      },
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    const cleanedSessions = await app.inject({
      method: "GET",
      url: "/api/mobile/connect/sessions",
      headers: { cookie: adminCookie },
    })
    expect(cleanedSessions.statusCode).toBe(200)
    expect(cleanedSessions.json().records).toEqual([])
    expect(await app.db.getRepository(ApiCredential).findOneBy({
        id: foreignCredentialId,
      })).not.toBeNull()
    expect(await app.db.getRepository(ApiCredential).findOneBy({
        id: expiredCredentialId,
      })).toBeNull()
    expect(await app.db.getRepository(ResourceRecord).findOneBy({
        id: expiredConnection.id,
      })).toBeNull()
    expect(await app.db.getRepository(Session).findOneBy({
        idHash: expiredSessionHash,
      })).toBeNull()
    const staleWebViewSession = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie: cookieFrom(webSession) },
    })
    expect(staleWebViewSession.statusCode).toBe(401)
  })

  it("saves announcements as live scheduled content and validates screen and group targets", async () => {
    const credentials = {
      username: "announcement-admin",
      displayName: "Administrateur annonces",
      password: "A-secure-test-password-2026",
      instanceName: "Kiosk annonces",
    }
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: credentials,
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: credentials.username,
        password: credentials.password,
      },
    })
    const headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
    const screen = await app.inject({
      method: "POST",
      url: "/api/screens",
      headers,
      payload: { name: "Écran annonces" },
    })
    expect(screen.statusCode).toBe(201)
    const screenId = screen.json().record.id as string
    const group = await app.inject({
      method: "POST",
      url: "/api/auth/groups",
      headers,
      payload: {
        name: "Groupe annonces",
        data: { description: "", permissions: [] },
      },
    })
    expect(group.statusCode).toBe(201)
    const groupId = group.json().record.id as string
    const data = {
      title: "Accueil fermé",
      message: "Utiliser l’entrée secondaire.",
      priority: "high",
      startsAt: "2026-10-17T09:00:00-04:00",
      endsAt: "2026-10-17T12:00:00-04:00",
      screenIds: [screenId],
      groupIds: [],
      enabled: true,
    }
    const created = await app.inject({
      method: "POST",
      url: "/api/announcements",
      headers,
      payload: { name: data.title, data },
    })
    expect(created.statusCode).toBe(201)
    const announcementId = created.json().record.id as string
    expect(created.json().record.data).toMatchObject(data)
    expect(created.json().record.publishedData).toMatchObject(data)

    const invalidTarget = await app.inject({
      method: "POST",
      url: "/api/announcements",
      headers,
      payload: {
        name: data.title,
        data: {
          ...data,
          screenIds: ["00000000-0000-4000-8000-000000000001"],
        },
      },
    })
    expect(invalidTarget.statusCode).toBe(400)
    expect(invalidTarget.json().error.code).toBe("ANNOUNCEMENT_SCREEN_INVALID")

    const groupOnly = await app.inject({
      method: "POST",
      url: "/api/announcements",
      headers,
      payload: {
        name: "Annonce groupe",
        data: {
          ...data,
          title: "Annonce groupe",
          screenIds: [],
          groupIds: [groupId],
        },
      },
    })
    expect(groupOnly.statusCode).toBe(201)
    expect(groupOnly.json().record.data).toMatchObject({
      screenIds: [],
      groupIds: [groupId],
    })

    const invalidGroup = await app.inject({
      method: "POST",
      url: "/api/announcements",
      headers,
      payload: {
        name: data.title,
        data: {
          ...data,
          screenIds: [],
          groupIds: ["00000000-0000-4000-8000-000000000001"],
        },
      },
    })
    expect(invalidGroup.statusCode).toBe(400)
    expect(invalidGroup.json().error.code).toBe("ANNOUNCEMENT_GROUP_INVALID")

    const missingTarget = await app.inject({
      method: "POST",
      url: "/api/announcements",
      headers,
      payload: {
        name: data.title,
        data: { ...data, screenIds: [] },
      },
    })
    expect(missingTarget.statusCode).toBe(400)

    const invalidWindow = await app.inject({
      method: "POST",
      url: "/api/announcements",
      headers,
      payload: {
        name: data.title,
        data: {
          ...data,
          startsAt: "2026-10-17T12:00:00Z",
          endsAt: "2026-10-17T12:00:00Z",
        },
      },
    })
    expect(invalidWindow.statusCode).toBe(400)

    const published = await app.inject({
      method: "POST",
      url: `/api/announcements/${announcementId}/publish`,
      headers,
    })
    expect(published.statusCode).toBe(200)
    expect(published.json().record.version).toBe(2)
    expect(published.json().record.publishedData).toMatchObject(data)

    const updated = await app.inject({
      method: "POST",
      url: `/api/announcements/${announcementId}`,
      headers,
      payload: {
        name: "Accueil réouvert",
        version: 2,
        data: { ...data, title: "Accueil réouvert" },
      },
    })
    expect(updated.statusCode).toBe(200)
    expect(updated.json().record.version).toBe(3)
    expect(updated.json().record.data.title).toBe("Accueil réouvert")
    expect(updated.json().record.publishedData.title).toBe("Accueil réouvert")

    const disabled = await app.inject({
      method: "POST",
      url: `/api/announcements/${announcementId}/unpublish`,
      headers,
    })
    expect(disabled.statusCode).toBe(200)
    expect(disabled.json().record.data.enabled).toBe(false)
    expect(disabled.json().record.publishedData).toBeNull()

    const savedWhileDisabled = await app.inject({
      method: "POST",
      url: `/api/announcements/${announcementId}`,
      headers,
      payload: {
        name: "Accueil réouvert",
        version: disabled.json().record.version,
        data: disabled.json().record.data,
      },
    })
    expect(savedWhileDisabled.statusCode).toBe(200)
    expect(savedWhileDisabled.json().record.data.enabled).toBe(false)
    expect(savedWhileDisabled.json().record.publishedData).toBeNull()

    const reenabled = await app.inject({
      method: "POST",
      url: `/api/announcements/${announcementId}/publish`,
      headers,
    })
    expect(reenabled.statusCode).toBe(200)
    expect(reenabled.json().record.data.enabled).toBe(true)
    expect(reenabled.json().record.publishedData).toMatchObject({
      ...data,
      title: "Accueil réouvert",
    })

    const removed = await app.inject({
      method: "DELETE",
      url: `/api/announcements/${announcementId}`,
      headers,
    })
    expect(removed.statusCode).toBe(200)
    expect(removed.json().removed).toBe(true)

    const news = await app.inject({
      method: "POST",
      url: "/api/news",
      headers,
      payload: {
        name: "Actualité du lieu",
        data: {
          title: "Actualité du lieu",
          message: "Une information à diffuser.",
          durationSeconds: 20,
        },
      },
    })
    expect(news.statusCode).toBe(201)
    const newsId = news.json().record.id as string
    expect(news.json().record.data.durationSeconds).toBe(20)

    const invalidNews = await app.inject({
      method: "POST",
      url: "/api/news",
      headers,
      payload: {
        name: "Durée invalide",
        data: {
          title: "Durée invalide",
          message: "Cette durée est trop courte.",
          durationSeconds: 2,
        },
      },
    })
    expect(invalidNews.statusCode).toBe(400)

    const newsList = await app.inject({
      method: "GET",
      url: "/api/news",
      headers,
    })
    expect(newsList.json().records).toMatchObject([
      { id: newsId, data: { durationSeconds: 20 } },
    ])

    const removedNews = await app.inject({
      method: "DELETE",
      url: `/api/news/${newsId}`,
      headers,
    })
    expect(removedNews.statusCode).toBe(200)
    expect(removedNews.json().removed).toBe(true)
  })
})
