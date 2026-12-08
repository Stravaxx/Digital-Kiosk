#!/usr/bin/env node

const { createHash, sign } = require("node:crypto")
const { readFileSync, writeFileSync } = require("node:fs")
const { basename, resolve } = require("node:path")

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  if (value && typeof value === "object") {
    const entries = Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
    return `{${entries.join(",")}}`
  }
  return JSON.stringify(value)
}

function main(args) {
  const [version, platform, artifactPath, downloadUrl, notesPath, outputPath] = args
  const privateKey = process.env.UPDATE_SIGNING_PRIVATE_KEY
  if (!privateKey) {
    throw new Error("UPDATE_SIGNING_PRIVATE_KEY is required.")
  }
  if (
    !/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version || "") ||
    !["win32-x64", "linux-x64", "darwin-arm64", "darwin-x64"].includes(
      platform,
    )
  ) {
    throw new Error("Version or server platform is invalid.")
  }
  const artifact = resolve(artifactPath || "")
  const url = new URL(downloadUrl || "")
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    !url.pathname.endsWith(".tar.gz")
  ) {
    throw new Error("The package URL must be a public HTTPS .tar.gz URL.")
  }
  const releaseNotes = readFileSync(resolve(notesPath || ""), "utf8")
  const payload = {
    version,
    publishedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60_000).toISOString(),
    downloadUrl: url.href,
    sha256: createHash("sha256").update(readFileSync(artifact)).digest("hex"),
    releaseNotes,
    platform,
  }
  const signature = sign(
    null,
    Buffer.from(canonicalJson(payload)),
    privateKey,
  ).toString("base64")
  writeFileSync(
    resolve(outputPath || ""),
    `${JSON.stringify({ payload, signature }, null, 2)}\n`,
    { mode: 0o600 },
  )
  console.log(`Created ${basename(outputPath)} for ${platform} ${version}`)
}

if (require.main === module) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(`Cannot create server update manifest: ${error.message}`)
    process.exitCode = 1
  }
}

module.exports = { canonicalJson }
