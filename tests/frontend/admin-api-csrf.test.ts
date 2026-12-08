import { afterEach, describe, expect, it, vi } from "vitest"
import type { AdminApi } from "../../src/api/adminApi"

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })

async function loadAdminApi() {
  vi.resetModules()
  vi.stubGlobal("window", {
    setTimeout,
    clearTimeout,
  })
  return (await import("../../src/api/adminApi")).httpAdminApi
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("Admin API CSRF recovery", () => {
  it("refreshes the CSRF token and retries one explicitly rejected mutation", async () => {
    const api = await loadAdminApi()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "stale-token" }))
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: "CSRF_INVALID", message: "Jeton CSRF invalide." } },
          403,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "fresh-token" }))
      .mockResolvedValueOnce(jsonResponse({ record: { id: "created" } }))
    vi.stubGlobal("fetch", fetchMock)

    await api.login({ username: "operator", password: "password" })
    const result = await api.create("meetings", { name: "Réunion" })

    expect(result).toEqual({ record: { id: "created" } })
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "/api/auth/login",
      "/api/meetings",
      "/api/auth/csrf",
      "/api/meetings",
    ])
    expect(new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get("X-CSRF-Token"))
      .toBe("stale-token")
    expect(new Headers(fetchMock.mock.calls[3]?.[1]?.headers).get("X-CSRF-Token"))
      .toBe("fresh-token")
  })

  it.each([
    ["unrelated 403", 403, "FORBIDDEN"],
    ["server error", 500, "SERVER_ERROR"],
  ])("does not refresh or retry an unrelated %s", async (_label, status, code) => {
    const api = await loadAdminApi()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "current-token" }))
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code, message: "Request rejected." } },
          Number(status),
        ),
      )
    vi.stubGlobal("fetch", fetchMock)

    await api.login({ username: "operator", password: "password" })
    await expect(api.create("meetings", { name: "Réunion" })).rejects.toMatchObject({
      status,
      code,
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "/api/auth/login",
      "/api/meetings",
    ])
  })

  it("does not retry the mutation more than once", async () => {
    const api = await loadAdminApi()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "stale-token" }))
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: "CSRF_INVALID", message: "Jeton CSRF invalide." } },
          403,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "fresh-token" }))
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: "CSRF_INVALID", message: "Jeton CSRF invalide." } },
          403,
        ),
      )
    vi.stubGlobal("fetch", fetchMock)

    await api.login({ username: "operator", password: "password" })
    await expect(api.create("meetings", { name: "Réunion" })).rejects.toMatchObject({
      status: 403,
      code: "CSRF_INVALID",
    })

    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "/api/auth/login",
      "/api/meetings",
      "/api/auth/csrf",
      "/api/meetings",
    ])
  })

  it("deletes an alert through its dedicated API route", async () => {
    const api = await loadAdminApi()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "current-token" }))
      .mockResolvedValueOnce(jsonResponse({ removed: true }))
    vi.stubGlobal("fetch", fetchMock)

    await api.login({ username: "operator", password: "password" })
    await api.remove("alerts", "alert/123")

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      "/api/alerts/alert%2F123",
    )
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe("DELETE")
  })

  it("updates a screen layout assignment with a PUT request", async () => {
    const api = await loadAdminApi()
    const payload = {
      name: "Hallway display",
      roomId: null,
      layoutId: "layout-123",
    }
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "screen-token" }))
      .mockResolvedValueOnce(jsonResponse({ record: { id: "screen-123" } }))
    vi.stubGlobal("fetch", fetchMock)

    await api.login({ username: "operator", password: "password" })
    await api.update("screens", "screen-123", payload)

    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      "/api/screens/screen-123",
    )
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe("PUT")
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual(
      payload,
    )
  })

  it("sends a screen command to the Player command route and accepts 202", async () => {
    const api = await loadAdminApi()
    const payload = {
      command: "refresh-layout",
      payload: {},
      idempotencyKey: "screen-command-test-0001",
    }
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "command-token" }))
      .mockResolvedValueOnce(
        jsonResponse({ command: { id: "command-1" }, replayed: false }, 202),
      )
    vi.stubGlobal("fetch", fetchMock)

    await api.login({ username: "operator", password: "password" })
    const result = await api.command("screens/screen-123", "command", payload)

    expect(result).toEqual({ command: { id: "command-1" }, replayed: false })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      "/api/screens/screen-123/command",
    )
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe("POST")
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual(
      payload,
    )
  })

  it("uploads a media file with CSRF credentials and reports byte progress", async () => {
    const api = await loadAdminApi()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "upload-token" }))
    vi.stubGlobal("fetch", fetchMock)
    let xhrInstance: MockXhr | undefined
    class MockXhr {
      headers: Record<string, string> = {}
      body?: FormData
      upload: { onprogress?: ((event: ProgressEvent) => void) | null } = {}
      onload?: (() => void) | null
      onerror?: (() => void) | null
      ontimeout?: (() => void) | null
      onabort?: (() => void) | null
      status = 200
      responseText = JSON.stringify({ records: [{ id: "asset-1" }] })
      withCredentials = false
      timeout = 0

      constructor() {
        xhrInstance = this
      }

      open(method: string, url: string) {
        expect(method).toBe("POST")
        expect(url).toBe("/api/assets")
      }

      setRequestHeader(name: string, value: string) {
        this.headers[name] = value
      }

      send(body: FormData) {
        this.body = body
        this.upload.onprogress?.({
          lengthComputable: true,
          loaded: 64,
          total: 128,
        } as ProgressEvent)
        this.onload?.()
      }
    }
    vi.stubGlobal("XMLHttpRequest", MockXhr)

    await api.login({ username: "operator", password: "password" })
    const file = new File(["sample media"], "poster.png", {
      type: "image/png",
    })
    const onProgress = vi.fn()
    const asset = await api.uploadAssetWithProgress(
      file,
      new AbortController().signal,
      onProgress,
    )
    expect(asset).toEqual({ id: "asset-1" })
    expect(onProgress).toHaveBeenCalledWith(64, 128)
    expect(xhrInstance?.headers["X-CSRF-Token"]).toBe("upload-token")
    expect(xhrInstance?.withCredentials).toBe(true)
    expect(xhrInstance?.body?.get("files")).toBe(file)
  })
})
