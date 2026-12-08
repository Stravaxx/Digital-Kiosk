import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { FastifyInstance } from "fastify"
import { buildApp } from "../../server/app.js"
import { loadConfig } from "../../server/config.js"

function cookieFrom(response: { headers: Record<string, unknown> }) {
  const header = response.headers["set-cookie"]
  const value = Array.isArray(header) ? header[0] : String(header)
  return value.split(";")[0]
}

describe("room usage report API", () => {
  let app: FastifyInstance
  let directory: string

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "digital-kiosk-room-usage-"))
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

  it("reports all event states while excluding cancelled and no-show time from occupancy", async () => {
    const testDay = new Date().toISOString().slice(0, 10)
    const at = (time: string) => `${testDay}T${time}:00.000Z`
    const from = `${testDay}T00:00:00.000Z`
    const to = new Date(Date.parse(from) + 20 * 24 * 60 * 60 * 1000).toISOString()
    const credentials = {
      username: "usage-admin",
      displayName: "Usage administrator",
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
    const roomResponse = await app.inject({
      method: "POST",
      url: "/api/rooms",
      headers,
      payload: {
        name: "Atlas",
        number: "A-12",
        location: "Building A · floor 1",
      },
    })
    expect(roomResponse.statusCode).toBe(201)
    const roomId = roomResponse.json().record.id as string
    const createMeeting = async (
      title: string,
      startsAt: string,
      endsAt: string,
      extra: Record<string, unknown> = {},
    ) =>
      app.inject({
        method: "POST",
        url: "/api/meetings",
        headers,
        payload: {
          title,
          roomId,
          startsAt,
          endsAt,
          timeZone: "UTC",
          ...extra,
        },
      })

    await createMeeting(
      "Occupied meeting",
      at("09:00"),
      at("10:00"),
      { status: "completed" },
    )
    await createMeeting(
      "Cancelled meeting",
      at("10:00"),
      at("11:00"),
      { status: "cancelled" },
    )
    const completedMeeting = await createMeeting(
      "Organizer absent",
      at("11:00"),
      at("12:00"),
      { status: "completed" },
    )
    expect(completedMeeting.statusCode).toBe(201)
    const meetingId = completedMeeting.json().record.id as string
    const markedNoShow = await app.inject({
      method: "POST",
      url: "/api/meetings",
      headers,
      payload: {
        id: meetingId,
        expectedVersion: 1,
        title: "Organizer absent",
        roomId,
        startsAt: at("11:00"),
        endsAt: at("12:00"),
        timeZone: "UTC",
        status: "completed",
        organizerNoShow: true,
      },
    })
    expect(markedNoShow.statusCode).toBe(200)
    expect(markedNoShow.json().record.data.organizerNoShow).toBe(true)

    const recurring = await createMeeting(
      "Recurring no-show series",
      at("12:00"),
      at("13:00"),
      {
        status: "completed",
        recurrence: { frequency: "weekly", interval: 1, count: 2 },
        occurrenceOverrides: [
          {
            occurrenceStartsAt: at("12:00"),
            organizerNoShow: true,
          },
        ],
      },
    )
    expect(recurring.statusCode).toBe(201)

    const usageQuery = new URLSearchParams({
      roomId,
      from,
      to,
    })
    const report = await app.inject({
      method: "GET",
      url: `/api/metrics/rooms/usage?${usageQuery}`,
      headers: { cookie: headers.cookie },
    })
    expect(report.statusCode).toBe(200)
    const result = report.json()
    expect(result.summary).toEqual({
      roomCount: 1,
      eventCount: 5,
      occupancyEventCount: 2,
      durationMinutes: 120,
    })
    expect(result.records[0]).toMatchObject({
      roomId,
      roomName: "Atlas",
      roomNumber: "A-12",
      roomLocation: "Building A · floor 1",
      eventCount: 5,
      occupancyEventCount: 2,
      durationMinutes: 120,
    })
    expect(result.records[0].events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: "Cancelled meeting",
          status: "cancelled",
          organizerNoShow: false,
        }),
        expect.objectContaining({
          title: "Organizer absent",
          status: "completed",
          organizerNoShow: true,
        }),
        expect.objectContaining({
          title: "Recurring no-show series",
          organizerNoShow: true,
          isRecurringSeries: true,
        }),
      ]),
    )
    expect(
      result.records[0].events.filter(
        (event: { title: string }) =>
          event.title === "Recurring no-show series",
      ),
    ).toHaveLength(2)
  })
})
