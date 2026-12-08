const test = require("node:test")
const assert = require("node:assert/strict")
const { generateKeyPairSync, verify } = require("node:crypto")
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const { canonicalJson } = require("../../../scripts/create-server-update-manifest.cjs")

test("creates a signed platform-specific server update manifest", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "dk-update-manifest-"))
  const artifactPath = path.join(directory, "server.tar.gz")
  const notesPath = path.join(directory, "notes.md")
  const outputPath = path.join(directory, "manifest.json")
  const { privateKey, publicKey } = generateKeyPairSync("ed25519")
  writeFileSync(artifactPath, "fake release artifact")
  writeFileSync(notesPath, "Release notes")
  try {
    const result = spawnSync(
      process.execPath,
      [
        path.resolve(__dirname, "../../../scripts/create-server-update-manifest.cjs"),
        "2.0.1",
        "linux-x64",
        artifactPath,
        "https://github.com/Stravaxx/Digital-Kiosk/releases/download/v2.0.1/server.tar.gz",
        notesPath,
        outputPath,
      ],
      {
        cwd: path.resolve(__dirname, "../../.."),
        env: {
          ...process.env,
          UPDATE_SIGNING_PRIVATE_KEY: privateKey
            .export({ format: "pem", type: "pkcs8" })
            .toString(),
        },
        encoding: "utf8",
      },
    )
    assert.equal(result.status, 0, result.stderr)
    const manifest = JSON.parse(readFileSync(outputPath, "utf8"))
    assert.equal(manifest.payload.platform, "linux-x64")
    assert.equal(manifest.payload.releaseNotes, "Release notes")
    assert.equal(
      verify(
        null,
        Buffer.from(canonicalJson(manifest.payload)),
        publicKey,
        Buffer.from(manifest.signature, "base64"),
      ),
      true,
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
