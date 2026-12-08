import { describe, expect, it, vi } from "vitest"
import {
  createExtensionConfiguration,
  ExtensionCatalogError,
  loadExtensionCatalogFromUrl,
  parseExtensionCatalog,
} from "../../packages/contracts/src/extensions.js"

const catalog = {
  schemaVersion: 1,
  extensions: [
    {
      schemaVersion: 1,
      id: "example.weather",
      name: "Weather integration",
      version: "1.2.0",
      description: "Provides weather data.",
      publisher: "Example",
      kind: "integration",
      configuration: [
        { key: "apiKey", label: "API key", type: "text" },
        { key: "enabled", label: "Enabled", type: "boolean", default: true },
        {
          key: "units",
          label: "Units",
          type: "select",
          options: ["metric", "imperial"],
          default: "metric",
        },
      ],
    },
  ],
}

describe("extension catalog contracts", () => {
  it("parses declarative catalog entries and supplies configuration defaults", () => {
    const parsed = parseExtensionCatalog(JSON.stringify(catalog))

    expect(parsed.extensions).toHaveLength(1)
    expect(createExtensionConfiguration(parsed.extensions[0])).toEqual({
      enabled: true,
      units: "metric",
    })
  })

  it("rejects executable or unknown manifest properties", () => {
    const executableCatalog = structuredClone(catalog) as {
      schemaVersion: number
      extensions: Array<Record<string, unknown>>
    }
    executableCatalog.extensions[0].entryPoint = "https://example.com/plugin.js"

    expect(() =>
      parseExtensionCatalog(JSON.stringify(executableCatalog)),
    ).toThrow(ExtensionCatalogError)
  })

  it("rejects duplicate extension identifiers and invalid setting defaults", () => {
    const duplicateCatalog = {
      schemaVersion: 1,
      extensions: [...catalog.extensions, catalog.extensions[0]],
    }
    const invalidDefaultCatalog = structuredClone(catalog)
    invalidDefaultCatalog.extensions[0].configuration[2].default = "unknown"

    expect(() =>
      parseExtensionCatalog(JSON.stringify(duplicateCatalog)),
    ).toThrow("Extension dupliquée")
    expect(() =>
      parseExtensionCatalog(JSON.stringify(invalidDefaultCatalog)),
    ).toThrow("valeur par défaut")
  })

  it("fetches JSON without cookies and refuses redirects", async () => {
    vi.stubGlobal("window", {})
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(catalog), {
        headers: { "content-type": "application/json" },
      }),
    )

    try {
      await expect(
        loadExtensionCatalogFromUrl(
          "https://catalog.example/extensions.json",
          fetchImpl,
        ),
      ).resolves.toMatchObject({ extensions: [{ id: "example.weather" }] })
      expect(fetchImpl).toHaveBeenCalledWith(
        new URL("https://catalog.example/extensions.json"),
        expect.objectContaining({
          credentials: "omit",
          redirect: "error",
          mode: "cors",
          referrerPolicy: "no-referrer",
          method: "GET",
        }),
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([
    "file:///tmp/extensions.json",
    "https://user:password@catalog.example/extensions.json",
    "http://localhost/extensions.json",
    "http://127.0.0.1/extensions.json",
    "http://10.0.0.2/extensions.json",
    "http://172.20.0.2/extensions.json",
    "http://192.168.1.2/extensions.json",
    "http://[::1]/extensions.json",
    "http://router.local/extensions.json",
  ])("rejects unsafe catalog source %s", async (source) => {
    await expect(loadExtensionCatalogFromUrl(source)).rejects.toMatchObject({
      code: "invalid_source",
    })
  })

  it("rejects oversized catalogs and non-success responses", async () => {
    vi.stubGlobal("window", {})
    const oversizedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response("", { headers: { "content-length": "1048577" } }),
      )
    const failedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 503 }))

    try {
      await expect(
        loadExtensionCatalogFromUrl(
          "https://catalog.example/extensions.json",
          oversizedFetch,
        ),
      ).rejects.toMatchObject({ code: "too_large" })
      await expect(
        loadExtensionCatalogFromUrl(
          "https://catalog.example/extensions.json",
          failedFetch,
        ),
      ).rejects.toMatchObject({ code: "fetch_failed" })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("does not fetch remote catalogs from a server runtime", async () => {
    const fetchImpl = vi.fn<typeof fetch>()

    await expect(
      loadExtensionCatalogFromUrl(
        "https://catalog.example/extensions.json",
        fetchImpl,
      ),
    ).rejects.toMatchObject({ code: "unsupported_runtime" })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
