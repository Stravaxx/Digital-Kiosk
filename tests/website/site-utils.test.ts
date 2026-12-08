import { describe, expect, it } from "vitest"
import { createRequire } from "node:module"
import { readFileSync } from "node:fs"
import {
  assetsForPlatform,
  describeArtifact,
  applyPublishedTagFallback,
  detectPlatform,
  fetchPublishedChangelog,
  formatChangelogDate,
  isValidReleaseAsset,
  parseChangelog,
  type ReleaseAsset,
} from "../../website/src/site-utils"

const publicAssets: ReleaseAsset[] = [
  {
    name: "Digital-Kiosk-Desktop-Setup.exe",
    browser_download_url: "https://github.com/Stravaxx/Digital-Kiosk/releases/download/v1.2.0/Desktop-Setup.exe",
  },
  {
    name: "Digital-Kiosk-Desktop-Portable.exe",
    browser_download_url: "https://github.com/Stravaxx/Digital-Kiosk/releases/download/v1.2.0/Desktop-Portable.exe",
  },
  {
    name: "Digital-Kiosk-Player-Setup.exe",
    browser_download_url: "https://github.com/Stravaxx/Digital-Kiosk/releases/download/v1.2.0/Player-Setup.exe",
  },
  {
    name: "Digital-Kiosk-Player-Portable.exe",
    browser_download_url: "https://github.com/Stravaxx/Digital-Kiosk/releases/download/v1.2.0/Player-Portable.exe",
  },
]

const seo = createRequire(import.meta.url)("../../scripts/generate-website-seo.cjs") as {
  createSitemap: (origin: string, urls: string[]) => string
  createRobotsTxt: (origin: string) => string
  injectMetadata: (html: string, origin: string, pageUrl: string) => string
  normalizeOrigin: (value?: string) => string
  publicUrlForHtml: (relativePath: string) => string
}

describe("website platform downloads", () => {
  it("loads and parses the published changelog from the main branch", async () => {
    let requestedUrl = ""
    const fetcher: typeof fetch = async (input) => {
      requestedUrl = String(input)
      return new Response("## v2.0.0 - 2026-04-27\nPublished release")
    }

    await expect(fetchPublishedChangelog(fetcher)).resolves.toEqual([
      { version: "v2.0.0", date: "2026-04-27", label: null, content: "Published release" },
    ])
    expect(requestedUrl).toBe(
      "https://raw.githubusercontent.com/Stravaxx/Digital-Kiosk/main/CHANGELOG.md",
    )
  })

  it("reports network, HTTP, and invalid changelog responses distinctly", async () => {
    const networkFailure: typeof fetch = async () => {
      throw new TypeError("fetch failed")
    }
    const httpFailure: typeof fetch = async () => new Response("", { status: 503 })
    const parseFailure: typeof fetch = async () => new Response("Not a changelog")

    await expect(fetchPublishedChangelog(networkFailure))
      .rejects.toMatchObject({ name: "ChangelogLoadError", kind: "network" })
    await expect(fetchPublishedChangelog(httpFailure))
      .rejects.toMatchObject({ name: "ChangelogLoadError", kind: "http", httpStatus: 503 })
    await expect(fetchPublishedChangelog(parseFailure))
      .rejects.toMatchObject({ name: "ChangelogLoadError", kind: "parse" })
  })

  it("keeps changelog dates readable and unwrapped on mobile", () => {
    const styles = readFileSync(
      new URL("../../website/src/style.css", import.meta.url),
      "utf8",
    )
    expect(styles).toMatch(
      /\.changelog-release-header time \{[^}]*font: 12px var\(--mono\); white-space: nowrap;/,
    )
    expect(styles).toContain(
      ".changelog-release-header { gap: 8px; padding: 11px 10px; }",
    )
  })

  it("separates dated and undated changelog release entries", () => {
    const releases = parseChangelog([
      "# Changelog",
      "## v2.0.0 -",
      "Unreleased body",
      "## v1.2.0 - 2026-04-27",
      "Dated body",
      "## v1.0.0 - Version initiale",
      "Initial body",
    ].join("\n"))

    expect(releases).toEqual([
      { version: "v2.0.0", date: null, label: null, content: "Unreleased body" },
      { version: "v1.2.0", date: "2026-04-27", label: null, content: "Dated body" },
      { version: "v1.0.0", date: null, label: "Version initiale", content: "Initial body" },
    ])
  })

  it("formats source ISO dates locally and only falls back for the exact published tag", () => {
    expect(formatChangelogDate("2026-04-27", "fr")).toBe("27 avril 2026")
    expect(formatChangelogDate("2026-04-27", "en")).toBe("April 27, 2026")

    const releases = parseChangelog([
      "## v2.0.0 -",
      "Unreleased",
      "## v1.9.0 -",
      "Another undated entry",
    ].join("\n"))
    const matched = applyPublishedTagFallback(
      releases,
      "v2.0.0",
      "2026-05-01T12:30:00Z",
    )
    expect(matched[0].date).toBe("2026-05-01")
    expect(matched[1].date).toBeNull()

    expect(applyPublishedTagFallback(releases, "v1.8.0", "2026-05-01T12:30:00Z")[1].date)
      .toBeNull()
  })

  it("detects desktop and mobile operating systems from user agents", () => {
    expect(detectPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("windows")
    expect(detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X)")).toBe("macos")
    expect(detectPlatform("Mozilla/5.0 (X11; Linux x86_64)")).toBe("linux")
    expect(detectPlatform("Mozilla/5.0 (Linux; Android 14)")).toBe("android")
    expect(detectPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe("ios")
  })

  it("shows only matching release assets and keeps unsupported platforms empty", () => {
    expect(assetsForPlatform(publicAssets, "windows")).toHaveLength(4)
    for (const platform of ["macos", "linux", "android", "ios"] as const) {
      expect(assetsForPlatform(publicAssets, platform)).toEqual([])
    }
    expect(assetsForPlatform([...publicAssets, {
      name: "Digital-Kiosk-Player.apk",
      browser_download_url: "https://github.com/Stravaxx/Digital-Kiosk/releases/download/v2/Digital-Kiosk-Player.apk",
    }], "android")).toHaveLength(1)
  })

  it("accepts only direct HTTPS assets from the repository release endpoint", () => {
    expect(isValidReleaseAsset(publicAssets[0])).toBe(true)
    expect(isValidReleaseAsset({
      name: "bad.exe",
      browser_download_url: "https://example.com/bad.exe",
    })).toBe(false)
    expect(isValidReleaseAsset({
      name: "bad.exe",
      browser_download_url: "https://github.com/attacker/repo/releases/download/v1/bad.exe",
    })).toBe(false)
  })

  it("distinguishes desktop and Player installers from portable builds", () => {
    expect(describeArtifact("Digital-Kiosk-Desktop-Setup.exe")).toBe("Desktop · installer")
    expect(describeArtifact("Digital-Kiosk-Player-Portable.exe")).toBe("Player · portable")
  })
})

describe("website SEO output", () => {
  it("normalizes the Pages origin and maps generated docs pages to public routes", () => {
    expect(seo.normalizeOrigin("https://example.org/")).toBe("https://example.org")
    expect(seo.publicUrlForHtml("index.html")).toBe("/")
    expect(seo.publicUrlForHtml("docs/en/guide/mobile-app.html")).toBe("/docs/en/guide/mobile-app.html")
    expect(seo.publicUrlForHtml("docs/api/index.html")).toBe("/docs/api/")
  })

  it("adds canonical and social metadata to generated documentation pages", () => {
    const source = '<html lang="en-US"><head><title>Mobile guide</title><meta name="description" content="Setup guide"></head></html>'
    const html = seo.injectMetadata(source, "https://example.org", "/docs/en/guide/mobile-app.html")

    expect(html).toContain('<link rel="canonical" href="https://example.org/docs/en/guide/mobile-app.html">')
    expect(html).toContain('<meta property="og:url" content="https://example.org/docs/en/guide/mobile-app.html">')
    expect(html).toContain('<meta property="og:locale" content="en_US">')
    expect(html).toContain('<meta name="twitter:image" content="https://example.org/dk-icon.svg">')
    expect(html).toContain('<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">')
    expect(html.match(/property="og:title"/g)).toHaveLength(1)
  })

  it("uses a route-specific fallback description for generated TypeDoc pages", () => {
    const html = seo.injectMetadata(
      "<html><head><title>createDataSource | server_db | Digital Kiosk</title></head></html>",
      "https://example.org",
      "/docs/api/functions/server_db.createDataSource.html",
    )
    expect(html).toContain('content="Generated API reference for createDataSource | server_db in Digital Kiosk."')
  })

  it("escapes and de-duplicates sitemap URLs", () => {
    const sitemap = seo.createSitemap("https://example.org", ["/", "/docs/api/", "/", "/docs/guide/a&b.html"])
    expect(sitemap.match(/<url>/g)).toHaveLength(3)
    expect(sitemap).toContain("https://example.org/docs/guide/a&amp;b.html")
  })

  it("keeps public pages indexable while excluding private application routes", () => {
    const robots = seo.createRobotsTxt("https://example.org")
    expect(robots).toContain("Disallow: /admin")
    expect(robots).toContain("Disallow: /login")
    expect(robots).toContain("Disallow: /api/")
    expect(robots).toContain("Allow: /")
    expect(robots).toContain("Sitemap: https://example.org/sitemap.xml")
  })
})
