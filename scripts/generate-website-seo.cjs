#!/usr/bin/env node

const fs = require("node:fs/promises")
const path = require("node:path")

const defaultOrigin = "https://digital-kiosk.datacores.org"

function normalizeOrigin(value = defaultOrigin) {
  const parsed = new URL(value)
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.origin !== value.replace(/\/+$/, "")) {
    throw new Error("DK_SITE_ORIGIN must be an absolute HTTP(S) origin without a path")
  }
  return parsed.origin
}

function publicUrlForHtml(relativePath) {
  const segments = relativePath.split(path.sep).map(encodeURIComponent)
  const last = segments.at(-1)
  if (last === "index.html") {
    segments.pop()
    return segments.length ? `/${segments.join("/")}/` : "/"
  }
  return `/${segments.join("/")}`
}

function escapeXml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
}

function createSitemap(origin, urls) {
  const entries = [...new Set(urls)].sort().map((url) =>
    `  <url><loc>${escapeXml(`${origin}${url}`)}</loc></url>`,
  )
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join("\n")}\n</urlset>\n`
}

function createRobotsTxt(origin) {
  return [
    "User-agent: *",
    "Disallow: /admin",
    "Disallow: /login",
    "Disallow: /dashboard",
    "Disallow: /api/",
    "Disallow: /auth/",
    "Disallow: /private/",
    "Allow: /",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
  ].join("\n")
}

function escapeAttribute(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
}

function metaContent(html, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const match = html.match(new RegExp(`<meta\\s+name=["']${escaped}["']\\s+content=["']([^"']*)["']`, "i"))
  return match?.[1] ?? ""
}

function pageTitle(html) {
  return html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.trim() || "Digital Kiosk"
}

function replaceMeta(html, attribute, key, tag) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const pattern = new RegExp(`<meta\\s+${attribute}=["']${escapedKey}["']\\s+content=["'][^"']*["']\\s*\\/?>`, "i")
  if (pattern.test(html)) return html.replace(pattern, tag)
  return html.replace(/<\/head>/i, `  ${tag}\n</head>`)
}

function addOrReplaceLink(html, rel, href) {
  const pattern = new RegExp(`<link\\s+rel=["']${rel}["'][^>]*>`, "i")
  const tag = `<link rel="${rel}" href="${escapeAttribute(href)}">`
  if (pattern.test(html)) return html.replace(pattern, tag)
  return html.replace(/<\/head>/i, `  ${tag}\n</head>`)
}

function addOrReplaceMeta(html, key, value, property = false) {
  const attribute = property ? "property" : "name"
  const tag = `<meta ${property ? "property" : "name"}="${key}" content="${escapeAttribute(value)}">`
  return replaceMeta(html, attribute, key, tag)
}

function injectMetadata(html, origin, pageUrl) {
  const title = pageTitle(html)
  const description = metaContent(html, "description") ||
    (pageUrl.startsWith("/docs/api/")
      ? `Generated API reference for ${title.replace(/\s*\|\s*Digital Kiosk.*$/, "")} in Digital Kiosk.`
      : `Digital Kiosk documentation: ${title}.`)
  const canonical = `${origin}${pageUrl}`
  const language = html.match(/<html\b[^>]*\blang=["']([^"']+)["']/i)?.[1]
  const locale = language?.replace("-", "_")
  let output = html
  output = addOrReplaceMeta(output, "robots", "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1")
  output = addOrReplaceMeta(output, "og:type", "website", true)
  output = addOrReplaceMeta(output, "og:site_name", "Digital Kiosk", true)
  if (locale) output = addOrReplaceMeta(output, "og:locale", locale, true)
  output = addOrReplaceMeta(output, "og:title", title, true)
  output = addOrReplaceMeta(output, "og:description", description, true)
  output = addOrReplaceMeta(output, "og:url", canonical, true)
  output = addOrReplaceMeta(output, "og:image", `${origin}/dk-icon.svg`, true)
  output = addOrReplaceMeta(output, "og:image:alt", "Digital Kiosk logo", true)
  output = addOrReplaceMeta(output, "twitter:card", "summary")
  output = addOrReplaceMeta(output, "twitter:title", title)
  output = addOrReplaceMeta(output, "twitter:description", description)
  output = addOrReplaceMeta(output, "twitter:image", `${origin}/dk-icon.svg`)
  output = addOrReplaceLink(output, "canonical", canonical)
  return output
}

async function listHtmlFiles(directory, baseDirectory = directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true })
  const files = await Promise.all(entries.map(async (entry) => {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) return listHtmlFiles(absolute, baseDirectory)
    if (!entry.isFile() || !entry.name.endsWith(".html") || entry.name === "404.html") return []
    return [path.relative(baseDirectory, absolute)]
  }))
  return files.flat()
}

async function generateSeo(distDirectory, origin = normalizeOrigin(process.env.DK_SITE_ORIGIN)) {
  const htmlFiles = await listHtmlFiles(distDirectory)
  if (!htmlFiles.includes("index.html")) throw new Error("Website output is missing index.html")
  const urls = htmlFiles.map(publicUrlForHtml)
  for (const relativePath of htmlFiles) {
    const filename = path.join(distDirectory, relativePath)
    const html = await fs.readFile(filename, "utf8")
    await fs.writeFile(filename, injectMetadata(html, origin, publicUrlForHtml(relativePath)))
  }
  await fs.writeFile(
    path.join(distDirectory, "robots.txt"),
    createRobotsTxt(origin),
  )
  await fs.writeFile(path.join(distDirectory, "sitemap.xml"), createSitemap(origin, urls))
  console.log(`[OK] SEO metadata, robots.txt and sitemap.xml generated for ${urls.length} HTML pages (${origin})`)
}

if (require.main === module) {
  const distDirectory = path.resolve(__dirname, "..", "website", "dist")
  generateSeo(distDirectory).catch((error) => {
    console.error(`[ERROR] ${error.message}`)
    process.exitCode = 1
  })
}

module.exports = {
  createSitemap,
  createRobotsTxt,
  injectMetadata,
  normalizeOrigin,
  publicUrlForHtml,
}
