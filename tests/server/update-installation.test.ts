import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { loadConfig } from "../../server/config.js"
import {
  currentUpdatePlatform,
  fetchUpdateResource,
  supportsManagedUpdate,
} from "../../server/modules/operations/update-installation.js"

const dataDirectories: string[] = []

function createConfig(
  updateInstallEnabled: "true" | "false" = "true",
  driver: "sqlite" | "postgres" = "sqlite",
) {
  const dataDir = mkdtempSync(join(tmpdir(), "dk-update-config-"))
  dataDirectories.push(dataDir)
  return loadConfig({
    NODE_ENV: "test",
    DK_DATA_DIR: dataDir,
    DB_DRIVER: driver,
    ...(driver === "postgres"
      ? { DATABASE_URL: "postgres://user:password@127.0.0.1/digital_kiosk" }
      : {}),
    DK_UPDATE_INSTALL_ENABLED: updateInstallEnabled,
    UPDATE_MANIFEST_URL: "https://updates.example.test/manifest.json",
    UPDATE_PUBLIC_KEY: "test-public-key",
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  for (const directory of dataDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe("managed server update availability", () => {
  it("requires CLI enablement, a signed provider, and a matching archive", () => {
    const enabled = createConfig()
    expect(supportsManagedUpdate(enabled)).toBe(true)
    expect(
      supportsManagedUpdate(enabled, {
        version: "2.0.1",
        platform: currentUpdatePlatform(),
        downloadUrl: "https://updates.example.test/server.tar.gz",
        sha256: "a".repeat(64),
      }),
    ).toBe(true)
    expect(
      supportsManagedUpdate(enabled, {
        version: "2.0.1",
        platform: "unsupported-platform",
        downloadUrl: "https://updates.example.test/server.tar.gz",
        sha256: "a".repeat(64),
      }),
    ).toBe(false)
    expect(
      supportsManagedUpdate(enabled, {
        version: "2.0.1",
        platform: currentUpdatePlatform(),
        downloadUrl: "https://updates.example.test/server.zip",
        sha256: "a".repeat(64),
      }),
    ).toBe(false)
    expect(supportsManagedUpdate(createConfig("false"))).toBe(false)
    expect(supportsManagedUpdate(createConfig("true", "postgres"))).toBe(false)
  })
})

describe("signed update resource redirects", () => {
  it("allows GitHub release asset redirects but rejects unrelated hosts", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: {
            location: "https://release-assets.githubusercontent.com/package.tar.gz",
          },
        }),
      )
      .mockResolvedValueOnce(new Response("package", { status: 200 }))
    vi.stubGlobal("fetch", fetchStub)

    const response = await fetchUpdateResource(
      "https://github.com/Stravaxx/Digital-Kiosk/releases/latest",
      { method: "GET" },
    )
    expect(response.status).toBe(200)
    expect(fetchStub).toHaveBeenCalledTimes(2)

    const blockedFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://other.example.test/package.tar.gz" },
        }),
      )
    vi.stubGlobal("fetch", blockedFetch)
    await expect(
      fetchUpdateResource("https://updates.example.test/package.tar.gz", {
        method: "GET",
      }),
    ).rejects.toThrow(/untrusted URL/)
    expect(blockedFetch).toHaveBeenCalledTimes(1)
  })
})
