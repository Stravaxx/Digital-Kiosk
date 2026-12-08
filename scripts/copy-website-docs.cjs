#!/usr/bin/env node

const fs = require("node:fs/promises")
const path = require("node:path")

const root = path.resolve(__dirname, "..")
const docsSource = path.join(root, "public", "docs")
const docsDestination = path.join(root, "website", "dist", "docs")
const brandingSource = path.join(root, "public", "branding", "kiosk-icon.svg")
const brandingDestination = path.join(root, "website", "dist", "branding", "kiosk-icon.svg")

async function main() {
  try {
    await fs.access(path.join(docsSource, "index.html"))
    await fs.access(brandingSource)
  } catch {
    throw new Error("Documentation output or the Digital Kiosk favicon is missing")
  }

  await fs.cp(docsSource, docsDestination, { recursive: true, force: true })
  await fs.mkdir(path.dirname(brandingDestination), { recursive: true })
  await fs.copyFile(brandingSource, brandingDestination)
  console.log("[OK] Documentation copied into website/dist/docs")
}

main().catch((error) => {
  console.error(`[ERROR] ${error.message}`)
  process.exitCode = 1
})
