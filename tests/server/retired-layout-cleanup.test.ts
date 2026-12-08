import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { FastifyInstance } from "fastify"
import { buildApp } from "../../server/app.js"
import { loadConfig } from "../../server/config.js"
import {
  DEFAULT_INSTANCE_ID,
} from "../../server/db/instances.js"
import { Audit, ResourceRecord } from "../../server/db/entities.js"
import { createLockedPresetData } from "../../src/components/layoutCataloguePresets"

function cookieFrom(response: { headers: Record<string, unknown> }) {
  const header = response.headers["set-cookie"]
  const value = Array.isArray(header) ? header[0] : String(header)
  return value.split(";")[0]
}

describe("retired layout cleanup API", () => {
  let app: FastifyInstance
  let directory: string
  let headers: Record<string, string>

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "digital-kiosk-layout-cleanup-"))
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

    const credentials = {
      username: "layout-cleanup-admin",
      displayName: "Layout cleanup administrator",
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
    headers = {
      cookie: cookieFrom(login),
      "x-csrf-token": login.json().csrfToken as string,
    }
  })

  afterEach(async () => {
    await app.close()
    await rm(directory, { recursive: true, force: true })
  })

  it("previews cleanup without deleting, then atomically removes retired layouts and detaches screens", async () => {
    const layoutsRepository = app.db.getRepository(ResourceRecord)
    const createLayout = async (
      name: string,
      preset: "room-calendar" | "media-fullscreen" | "dynamic-events",
      compositionOverride?: string,
    ) => {
      const data = createLockedPresetData(
        preset,
        "landscape",
        {},
        () => randomUUID(),
      )
      if (compositionOverride) {
        data.widgets[0].config.layoutComposition = compositionOverride
      }
      const response = await app.inject({
        method: "POST",
        url: "/api/layouts",
        headers,
        payload: { name, data },
      })
      expect(response.statusCode).toBe(201)
      return response.json().record as {
        id: string
        version: number
      }
    }

    const retired = await createLayout(
      "Ancien layout signalétique",
      "room-calendar",
      "wayfinding",
    )
    const roomCalendar = await createLayout(
      "Calendrier des salles",
      "room-calendar",
    )
    const fullscreenMedia = await createLayout(
      "Média plein écran",
      "media-fullscreen",
    )
    const dynamicEvents = await createLayout(
      "Événements dynamiques",
      "dynamic-events",
    )
    const now = new Date()
    const assignedScreen = await layoutsRepository.save({
      id: randomUUID(),
      instanceId: DEFAULT_INSTANCE_ID,
      kind: "screen",
      name: "Hall principal",
      data: {
        layoutId: retired.id,
        currentLayoutId: retired.id,
        roomId: "room-1",
        displaySettings: { contrast: "high" },
      },
      version: 1,
      publishedData: null,
      publishedName: null,
      publishedVersion: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
    })

    const preview = await app.inject({
      method: "GET",
      url: "/api/layouts/cleanup/retired",
      headers,
    })
    expect(preview.statusCode).toBe(200)
    expect(preview.json()).toMatchObject({
      layoutCount: 1,
      screenCount: 1,
      layouts: [
        {
          id: retired.id,
          name: "Ancien layout signalétique",
          version: retired.version,
          screenNames: ["Hall principal"],
        },
      ],
      screens: [
        {
          id: assignedScreen.id,
          name: "Hall principal",
          version: assignedScreen.version,
        },
      ],
    })
    expect(
      await layoutsRepository.findOneBy({
        id: retired.id,
        kind: "layout",
        instanceId: DEFAULT_INSTANCE_ID,
      }),
    ).not.toBeNull()

    const cleaned = await app.inject({
      method: "POST",
      url: "/api/layouts/cleanup/retired",
      headers,
      payload: {
        layouts: [{ id: retired.id, version: retired.version }],
        screens: [{ id: assignedScreen.id, version: assignedScreen.version }],
      },
    })
    expect(cleaned.statusCode).toBe(200)
    expect(cleaned.json()).toEqual({
      removedIds: [retired.id],
      removedCount: 1,
      unassignedScreenCount: 1,
    })
    expect(
      await layoutsRepository.findOneBy({
        id: retired.id,
        kind: "layout",
        instanceId: DEFAULT_INSTANCE_ID,
      }),
    ).toBeNull()
    for (const retained of [roomCalendar, fullscreenMedia, dynamicEvents]) {
      expect(
        await layoutsRepository.findOneBy({
          id: retained.id,
          kind: "layout",
          instanceId: DEFAULT_INSTANCE_ID,
        }),
      ).not.toBeNull()
    }
    const refreshedScreen = await layoutsRepository.findOneByOrFail({
      id: assignedScreen.id,
      kind: "screen",
      instanceId: DEFAULT_INSTANCE_ID,
    })
    expect(refreshedScreen.data).toMatchObject({
      layoutId: null,
      currentLayoutId: null,
      roomId: "room-1",
      displaySettings: { contrast: "high" },
    })
    expect(
      await app.db.getRepository(Audit).findOneBy({
        resource: "layout",
        resourceId: retired.id,
        action: "delete",
      }),
    ).toMatchObject({
      outcome: "success",
      details: {
        reason: "retired-layout-cleanup",
        screenCount: 1,
      },
    })
  })

  it("rejects a stale cleanup summary without changing layouts or assignments", async () => {
    const data = createLockedPresetData(
      "room-calendar",
      "landscape",
      {},
      () => randomUUID(),
    )
    data.widgets[0].config.layoutComposition = "news"
    const created = await app.inject({
      method: "POST",
      url: "/api/layouts",
      headers,
      payload: { name: "Ancien layout actualités", data },
    })
    const layoutId = created.json().record.id as string
    const summary = await app.inject({
      method: "GET",
      url: "/api/layouts/cleanup/retired",
      headers,
    })
    const version = summary.json().layouts[0].version as number
    await app.db.getRepository(ResourceRecord).update(
      { id: layoutId, kind: "layout", instanceId: DEFAULT_INSTANCE_ID },
      { version: version + 1 },
    )

    const response = await app.inject({
      method: "POST",
      url: "/api/layouts/cleanup/retired",
      headers,
      payload: { layouts: [{ id: layoutId, version }], screens: [] },
    })

    expect(response.statusCode).toBe(409)
    expect(response.json().error.code).toBe("RETIRED_LAYOUTS_CHANGED")
    expect(
      await app.db.getRepository(ResourceRecord).findOneBy({
        id: layoutId,
        kind: "layout",
        instanceId: DEFAULT_INSTANCE_ID,
      }),
    ).not.toBeNull()
  })
})
