import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { FastifyInstance } from "fastify"
import { buildApp } from "../../server/app.js"
import { loadConfig } from "../../server/config.js"
import { ResourceRecord } from "../../server/db/entities.js"

const { createTransportMock } = vi.hoisted(() => ({
  createTransportMock: vi.fn(),
}))
const originalSetInterval = globalThis.setInterval

vi.mock("nodemailer", () => ({
  default: { createTransport: createTransportMock },
}))

function cookieFrom(response: { headers: Record<string, unknown> }) {
  const header = response.headers["set-cookie"]
  const value = Array.isArray(header) ? header[0] : String(header)
  return value.split(";")[0]
}

describe("operations report delivery", () => {
  let app: FastifyInstance
  let directory: string
  let headers: Record<string, string>
  let schedulerCallbacks: Array<() => void>
  let transport: {
    verify: ReturnType<typeof vi.fn>
    sendMail: ReturnType<typeof vi.fn>
    close: ReturnType<typeof vi.fn>
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "digital-kiosk-reports-"))
    schedulerCallbacks = []
    vi.spyOn(globalThis, "setInterval").mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ): ReturnType<typeof setInterval> => {
      if (timeout === 60_000 && typeof handler === "function") {
        schedulerCallbacks.push(handler as () => void)
      }
      return originalSetInterval(handler, timeout, ...args)
    }) as typeof setInterval)
    transport = {
      verify: vi.fn().mockResolvedValue(undefined),
      sendMail: vi.fn().mockResolvedValue({ messageId: "test-message" }),
      close: vi.fn(),
    }
    createTransportMock.mockReset().mockReturnValue(transport)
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
        DB_SYNCHRONIZE: "true",
      }),
    })
    await app.ready()
    await app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      payload: {
        username: "reports-admin",
        displayName: "Administrateur rapports",
        password: "A-secure-test-password-2026",
      },
    })
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        username: "reports-admin",
        password: "A-secure-test-password-2026",
      },
    })
    headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
  })

  afterEach(async () => {
    await app.close()
    await rm(directory, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  async function configureSmtp() {
    const response = await app.inject({
      method: "PUT",
      url: "/api/ops/reports/smtp",
      headers,
      payload: {
        host: "smtp.example.test",
        port: 587,
        secure: false,
        from: "kiosk@example.test",
      },
    })
    expect(response.statusCode).toBe(200)
  }

  it("sends a test email with a configured SMTP transport", async () => {
    await configureSmtp()

    const response = await app.inject({
      method: "POST",
      url: "/api/ops/reports/smtp/test",
      headers,
      payload: { recipient: "ops@example.test" },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ sent: true })
    expect(transport.verify).toHaveBeenCalledOnce()
    expect(transport.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "ops@example.test",
        subject: "Test SMTP — Digital Kiosk",
      }),
    )
    expect(transport.close).toHaveBeenCalledOnce()
  })

  it("reports a failed SMTP test without leaking transport details", async () => {
    await configureSmtp()
    transport.verify.mockRejectedValue(new Error("private relay hostname"))

    const response = await app.inject({
      method: "POST",
      url: "/api/ops/reports/smtp/test",
      headers,
      payload: { recipient: "ops@example.test" },
    })

    expect(response.statusCode).toBe(502)
    expect(response.json().error.code).toBe("SMTP_TEST_FAILED")
    expect(JSON.stringify(response.json())).not.toContain(
      "private relay hostname",
    )
    expect(transport.sendMail).not.toHaveBeenCalled()
    expect(transport.close).toHaveBeenCalledOnce()
  })

  it("successfully retries a failed report within its retry window", async () => {
    await configureSmtp()
    const scheduledAt = new Date(Date.now() - 6 * 60_000).toISOString()
    await app.db.getRepository(ResourceRecord).save({
      id: "failed-report-retry",
      instanceId: "default",
      kind: "report-delivery",
      name: "Rapport automatisé",
      data: {
        status: "failed",
        recipients: ["ops@example.test"],
        format: "csv",
        scheduledAt,
        attempts: 1,
      },
      version: 1,
      createdAt: new Date(scheduledAt),
      updatedAt: new Date(scheduledAt),
    })

    const response = await app.inject({
      method: "POST",
      url: "/api/ops/reports/failed-report-retry/retry",
      headers,
      payload: {},
    })

    expect(response.statusCode).toBe(200)
    expect(response.json().record.data).toMatchObject({
      status: "sent",
      attempts: 2,
      recipients: ["ops@example.test"],
    })
    expect(response.json().record.data.sentAt).toEqual(expect.any(String))
    expect(transport.sendMail).toHaveBeenCalledOnce()
    expect(transport.close).toHaveBeenCalledOnce()
  })

  it("runs a due scheduled report when the scheduler fires", async () => {
    await configureSmtp()
    const subscription = await app.inject({
      method: "PUT",
      url: "/api/ops/reports/subscription",
      headers,
      payload: {
        enabled: true,
        frequency: "daily",
        dayOfWeek: 1,
        timeUtc: "08:00",
        recipients: ["ops@example.test"],
        format: "csv",
      },
    })
    expect(subscription.statusCode).toBe(200)
    const subscriptionRecord = await app.db
      .getRepository(ResourceRecord)
      .findOneByOrFail({ id: "ops.reports.subscription", kind: "setting" })
    subscriptionRecord.data = {
      ...subscriptionRecord.data,
      nextRunAt: new Date(Date.now() - 1_000).toISOString(),
    }
    await app.db.getRepository(ResourceRecord).save(subscriptionRecord)

    expect(schedulerCallbacks.length).toBeGreaterThan(0)
    schedulerCallbacks.forEach((callback) => callback())
    await vi.waitFor(async () => {
      const deliveries = await app.db
        .getRepository(ResourceRecord)
        .findBy({ kind: "report-delivery" })
      expect(deliveries).toHaveLength(1)
      expect(deliveries[0].data).toMatchObject({
        status: "sent",
        recipients: ["ops@example.test"],
        attempts: 1,
      })
    })
    expect(transport.sendMail).toHaveBeenCalledOnce()
    expect(transport.close).toHaveBeenCalledOnce()
    const updatedSubscription = await app.db
      .getRepository(ResourceRecord)
      .findOneByOrFail({ id: "ops.reports.subscription", kind: "setting" })
    expect(
      Date.parse(String(updatedSubscription.data.nextRunAt)),
    ).toBeGreaterThan(Date.now())
  })
})
