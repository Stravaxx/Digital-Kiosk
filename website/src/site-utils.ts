export type Platform = "windows" | "macos" | "linux" | "android" | "ios"

export type ReleaseAsset = {
  name: string
  browser_download_url: string
  size?: number
}

export type ChangelogRelease = {
  version: string
  date: string | null
  label: string | null
  content: string
}

export type ChangelogLoadErrorKind = "network" | "http" | "parse"

export class ChangelogLoadError extends Error {
  constructor(
    readonly kind: ChangelogLoadErrorKind,
    readonly httpStatus?: number,
  ) {
    super(kind === "http" ? `Changelog request failed with HTTP ${httpStatus}` : `Changelog ${kind} error`)
    this.name = "ChangelogLoadError"
  }
}

const publishedChangelogUrl =
  "https://raw.githubusercontent.com/Stravaxx/Digital-Kiosk/main/CHANGELOG.md"

export function parseChangelog(markdown: string): ChangelogRelease[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n")
  const releases: ChangelogRelease[] = []
  let current: ChangelogRelease | null = null

  for (const line of lines) {
    const heading = line.match(/^##\s+(v?\d+\.\d+\.\d+)(?:\s+-\s*(.*))?\s*$/)
    if (heading) {
      if (current) releases.push(current)
      const suffix = heading[2]?.trim() || null
      const date = suffix && /^\d{4}-\d{2}-\d{2}$/.test(suffix) ? suffix : null
      current = {
        version: heading[1],
        date,
        label: suffix && !date ? suffix : null,
        content: "",
      }
      continue
    }
    if (current) current.content += `${line}\n`
  }
  if (current) releases.push(current)
  return releases.map((release) => ({ ...release, content: release.content.trim() }))
}

export async function fetchPublishedChangelog(
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<ChangelogRelease[]> {
  let response: Response
  try {
    response = await fetcher(publishedChangelogUrl, {
      headers: { Accept: "text/plain" },
      signal,
    })
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error
    throw new ChangelogLoadError("network")
  }

  if (!response.ok) throw new ChangelogLoadError("http", response.status)

  let markdown: string
  try {
    markdown = await response.text()
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error
    throw new ChangelogLoadError("network")
  }

  const releases = parseChangelog(markdown)
  if (releases.length === 0) throw new ChangelogLoadError("parse")
  return releases
}

export function formatChangelogDate(
  isoDate: string,
  language: "fr" | "en",
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null
  const date = new Date(`${isoDate}T00:00:00Z`)
  if (!Number.isFinite(date.getTime())) return null
  return new Intl.DateTimeFormat(language === "fr" ? "fr-FR" : "en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date)
}

export function applyPublishedTagFallback(
  releases: ChangelogRelease[],
  tagName: string | null,
  publishedAt: string | null,
): ChangelogRelease[] {
  if (!tagName || !publishedAt) return releases
  const publishedDate = publishedAt.match(/^(\d{4}-\d{2}-\d{2})/)?.[1]
  if (!publishedDate) return releases
  const normalizedTag = tagName.startsWith("v") ? tagName : `v${tagName}`
  return releases.map((release) =>
    release.date === null && release.version === normalizedTag
      ? { ...release, date: publishedDate }
      : release,
  )
}

const platformExtensions: Record<Platform, string[]> = {
  windows: [".exe", ".msi"],
  macos: [".dmg", ".pkg", ".zip"],
  linux: [".appimage", ".deb", ".rpm", ".tar.gz"],
  android: [".apk", ".aab"],
  ios: [".ipa"],
}

export function detectPlatform(userAgent: string): Platform {
  const agent = userAgent.toLowerCase()
  if (/iphone|ipad|ipod/.test(agent)) return "ios"
  if (/android/.test(agent)) return "android"
  if (/windows/.test(agent)) return "windows"
  if (/macintosh|mac os x/.test(agent)) return "macos"
  return "linux"
}

export function isValidReleaseAsset(value: unknown): value is ReleaseAsset {
  if (!value || typeof value !== "object") return false
  const asset = value as Partial<ReleaseAsset>
  if (typeof asset.name !== "string" || typeof asset.browser_download_url !== "string") {
    return false
  }
  try {
    const url = new URL(asset.browser_download_url)
    return url.protocol === "https:" &&
      url.hostname === "github.com" &&
      url.pathname.startsWith("/Stravaxx/Digital-Kiosk/releases/download/")
  } catch {
    return false
  }
}

export function assetsForPlatform(
  assets: ReleaseAsset[],
  platform: Platform,
): ReleaseAsset[] {
  const extensions = platformExtensions[platform]
  return assets.filter((asset) => {
    const name = asset.name.toLowerCase()
    return extensions.some((extension) => name.endsWith(extension))
  })
}

export function describeArtifact(name: string): string {
  const value = name.toLowerCase()
  const player = /player/.test(value)
  const admin = /admin|desktop|manager/.test(value)
  const kind = /portable/.test(value)
    ? "portable"
    : /setup|installer|install/.test(value)
      ? "installer"
      : /companion|manager/.test(value)
        ? "companion"
        : "download"
  const product = player ? "Player" : admin ? "Desktop" : "Digital Kiosk"
  return `${product} · ${kind}`
}
