import { mkdtemp, rm } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { tmpdir } from "node:os"
import { performance } from "node:perf_hooks"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { FastifyInstance } from "fastify"
import { buildApp } from "../../server/app.js"
import { loadConfig } from "../../server/config.js"
import { ResourceRecord } from "../../server/db/entities.js"

function cookieFrom(response: { headers: Record<string, unknown> }) {
  const header = response.headers["set-cookie"]
  const value = Array.isArray(header) ? header[0] : String(header)
  return value.split(";")[0]
}

async function percentile95<T>(run: () => Promise<T>) {
  await run()
  await run()
  const samples: number[] = []
  for (let index = 0; index < 10; index += 1) {
    const start = performance.now()
    await run()
    samples.push(performance.now() - start)
  }
  samples.sort((left, right) => left - right)
  return samples[Math.ceil(samples.length * 0.95) - 1]
}

describe("calendar and list performance baseline", () => {
  let app: FastifyInstance
  let directory: string

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "digital-kiosk-performance-"))
    app = await buildApp({
      config: loadConfig({
        NODE_ENV: "test",
        PORT: "8462",
        HOST: "127.0.0.1",
        DB_DRIVER: "sqlite",
        DK_DATA_DIR: directory,
        SESSION_SECRET: "performance-test-session-secret-2026-0001",
        TOKEN_PEPPER: "performance-test-token-pepper-2026-0001",
        CSRF_SECRET: "performance-test-csrf-secret-2026-0001",
        DESKTOP_MONITOR_TOKEN:
          "performance-test-monitor-token-2026-0001",
        DB_SYNCHRONIZE: "true",
      }),
    })
    await app.ready()
  })

  afterEach(async () => {
    await app.close()
    await rm(directory, { recursive: true, force: true })
  })

  it("keeps paginated room and monthly event queries within target latency", async () => {
    const credentials = {
      username: "performance-admin",
      displayName: "Performance test",
      password: "A-secure-performance-test-password-2026",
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
    const roomIds = Array.from({ length: 100 }, () => randomUUID())
    const records = [
      ...roomIds.map((id, index) => ({
        id,
        instanceId: "default",
        kind: "room",
        name: `Performance room ${String(index).padStart(3, "0")}`,
        data: { number: `P-${index}` },
        version: 1,
        createdAt: now,
        updatedAt: now,
      })),
      ...Array.from({ length: 1_000 }, (_, index) => ({
        id: randomUUID(),
        instanceId: "default",
        kind: "meeting",
        name: `Performance meeting ${String(index).padStart(4, "0")}`,
        data: {
          roomId: roomIds[index % roomIds.length],
          startsAt: `2026-06-${String((index % 30) + 1).padStart(2, "0")}T09:00:00.000Z`,
          endsAt: `2026-06-${String((index % 30) + 1).padStart(2, "0")}T10:00:00.000Z`,
          timeZone: "UTC",
          status: "scheduled",
        },
        version: 1,
        createdAt: now,
        updatedAt: now,
      })),
    ]
    await app.db.getRepository(ResourceRecord).save(records)

    const roomsUrl = "/api/rooms?limit=50&offset=25"
    const roomsP95 = await percentile95(async () => {
      const response = await app.inject({
        method: "GET",
        url: roomsUrl,
        headers: { cookie },
      })
      expect(response.statusCode).toBe(200)
      expect(response.json().meta.total).toBe(100)
      expect(response.json().records).toHaveLength(50)
    })

    const calendarUrl =
      "/api/meetings?limit=200&offset=0" +
      "&from=2026-06-01T00%3A00%3A00.000Z" +
      "&to=2026-07-01T00%3A00%3A00.000Z"
    const calendarP95 = await percentile95(async () => {
      const response = await app.inject({
        method: "GET",
        url: calendarUrl,
        headers: { cookie },
      })
      expect(response.statusCode).toBe(200)
      expect(response.json().meta.total).toBe(1_000)
      expect(response.json().records).toHaveLength(200)
    })

    console.info(
      `[performance-baseline] dataset=100 rooms, 1,000 non-recurring June meetings; p95 rooms=${roomsP95.toFixed(1)}ms, calendar=${calendarP95.toFixed(1)}ms; target <750ms`,
    )
    expect(roomsP95).toBeLessThan(750)
    expect(calendarP95).toBeLessThan(750)
  })
})
