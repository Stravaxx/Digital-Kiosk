import { mkdtemp, rm } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { FastifyInstance } from "fastify"
import { buildApp } from "../../server/app.js"
import { loadConfig } from "../../server/config.js"
import {
  DEFAULT_INSTANCE_ID,
  instanceResourceId,
} from "../../server/db/instances.js"
import { ResourceRecord } from "../../server/db/entities.js"
import {
  effectiveHeartbeatIntervalSeconds,
  effectiveScreenStatus,
} from "../../server/modules/player/presence.js"

function cookieFrom(response: { headers: Record<string, unknown> }) {
  const header = response.headers["set-cookie"]
  const value = Array.isArray(header) ? header[0] : String(header)
  return value.split(";")[0]
}

describe("screen presence", () => {
  let app: FastifyInstance
  let directory: string

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "digital-kiosk-presence-"))
    app = await buildApp({
      config: loadConfig({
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
      }),
    })
    await app.ready()
  })

  afterEach(async () => {
    await app.close()
    await rm(directory, { recursive: true, force: true })
  })

  it("uses the configured interval and handles fresh, stale, missing, and malformed signals", () => {
    const now = Date.parse("2026-11-25T10:00:00.000Z")
    const fresh = new Date(now - 179_000).toISOString()
    const stale = new Date(now - 181_000).toISOString()

    expect(effectiveHeartbeatIntervalSeconds({ heartbeatIntervalSeconds: 60 })).toBe(60)
    expect(effectiveHeartbeatIntervalSeconds({ heartbeatIntervalSeconds: 601 })).toBe(30)
    expect(effectiveHeartbeatIntervalSeconds(null)).toBe(30)
    expect(
      effectiveScreenStatus(
        {
          status: "online",
          lastHeartbeatAt: new Date(now - 300_000).toISOString(),
          heartbeatIntervalSeconds: 120,
        },
        30,
        now,
      ),
    ).toBe("online")
    expect(
      effectiveScreenStatus(
        { status: "online", lastHeartbeatAt: fresh },
        60,
        now,
      ),
    ).toBe("online")
    expect(
      effectiveScreenStatus(
        { status: "degraded", lastHeartbeatAt: fresh },
        60,
        now,
      ),
    ).toBe("degraded")
    expect(
      effectiveScreenStatus(
        { status: "online", lastHeartbeatAt: stale },
        60,
        now,
      ),
    ).toBe("offline")
    expect(effectiveScreenStatus({ status: "online" }, 60, now)).toBe("offline")
    expect(
      effectiveScreenStatus(
        { status: "online", lastHeartbeatAt: "not-a-timestamp" },
        60,
        now,
      ),
    ).toBe("offline")
    expect(
      effectiveScreenStatus(
        { status: "online", lastHeartbeatAt: "2026-02-31T10:00:00.000Z" },
        60,
        now,
      ),
    ).toBe("offline")
    expect(effectiveScreenStatus({ status: "pending" }, 60, now)).toBe("pending")
  })

  it("filters and summarizes screens using the same heartbeat freshness status", async () => {
    const credentials = {
      username: "presence-admin",
      displayName: "Presence administrator",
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
    const headers = { cookie: cookieFrom(login) }
    const now = Date.now()
    const timestamp = (ageSeconds: number) =>
      new Date(now - ageSeconds * 1000).toISOString()
    const records = app.db.getRepository(ResourceRecord)
    const createdAt = new Date(now)

    await records.save({
      id: instanceResourceId(DEFAULT_INSTANCE_ID, "instance.broadcast"),
      instanceId: DEFAULT_INSTANCE_ID,
      kind: "setting",
      name: "Player broadcast",
      data: { heartbeatIntervalSeconds: 60 },
      version: 1,
      createdAt,
      updatedAt: createdAt,
    })

    const screens = [
      { status: "online", lastHeartbeatAt: timestamp(60) },
      { status: "online", lastHeartbeatAt: timestamp(175) },
      { status: "online", lastHeartbeatAt: timestamp(181) },
      { status: "online" },
      { status: "online", lastHeartbeatAt: "not-a-timestamp" },
      { status: "degraded", lastHeartbeatAt: timestamp(10) },
      { status: "offline", lastHeartbeatAt: timestamp(5) },
      { status: "pending", lastHeartbeatAt: null },
      {
        status: "online",
        lastHeartbeatAt: timestamp(300),
        heartbeatIntervalSeconds: 120,
      },
    ]
    const ids = screens.map(() => randomUUID())
    await records.save(
      screens.map((data, index) => ({
        id: ids[index],
        instanceId: DEFAULT_INSTANCE_ID,
        kind: "screen",
        name: `Presence screen ${index + 1}`,
        data,
        version: 1,
        createdAt,
        updatedAt: createdAt,
      })),
    )

    const [online, offline] = await Promise.all([
      app.inject({
        method: "GET",
        url: "/api/screens?status=online",
        headers,
      }),
      app.inject({
        method: "GET",
        url: "/api/screens?status=offline",
        headers,
      }),
    ])
    expect(online.statusCode).toBe(200)
    expect(offline.statusCode).toBe(200)
    expect(online.json().meta.total).toBe(3)
    expect(offline.json().meta.total).toBe(4)
    expect(online.json().records.every(
      (record: { data: { status: string } }) => record.data.status === "online",
    )).toBe(true)
    expect(offline.json().records.every(
      (record: { data: { status: string } }) => record.data.status === "offline",
    )).toBe(true)

    const detail = await app.inject({
      method: "GET",
      url: `/api/screens/${ids[2]}`,
      headers,
    })
    expect(detail.statusCode).toBe(200)
    expect(detail.json().record.data.status).toBe("offline")

    const monitorHeaders = {
      authorization:
        "DesktopMonitor test-desktop-monitor-token-with-at-least-32-characters",
    }
    const [fleet, connected] = await Promise.all([
      app.inject({
        method: "GET",
        url: "/api/monitoring/fleet",
        headers: monitorHeaders,
      }),
      app.inject({
        method: "GET",
        url: "/api/monitoring/connected-clients",
        headers: monitorHeaders,
      }),
    ])
    expect(fleet.statusCode).toBe(200)
    expect(fleet.json()).toEqual({
      online: 3,
      degraded: 1,
      offline: 4,
      pending: 1,
      total: 9,
    })
    expect(connected.statusCode).toBe(200)
    expect(connected.json().records).toHaveLength(3)
    expect(connected.json().records.map(
      (record: { status: string }) => record.status,
    )).toEqual(["online", "online", "online"])
  })
})
