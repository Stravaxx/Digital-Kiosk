const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { getOrCreateServerSecrets } = require("../server-secrets.cjs")

test("generates and reuses all persistent production secrets", (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dk-server-secrets-"))
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const secretsPath = path.join(directory, "server-secrets.json")

  const secrets = getOrCreateServerSecrets(secretsPath)
  assert.deepEqual(Object.keys(secrets).sort(), [
    "BOOTSTRAP_SECRET",
    "CSRF_SECRET",
    "SESSION_SECRET",
    "TOKEN_PEPPER",
  ])
  for (const value of Object.values(secrets)) {
    assert.equal(typeof value, "string")
    assert.ok(value.length >= 32)
  }
  assert.deepEqual(getOrCreateServerSecrets(secretsPath), secrets)
  if (process.platform !== "win32") {
    assert.equal(fs.statSync(secretsPath).mode & 0o777, 0o600)
  }
})

test("migrates an existing secret file without rotating existing credentials", (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dk-server-secrets-"))
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const secretsPath = path.join(directory, "server-secrets.json")
  const existing = {
    SESSION_SECRET: "existing-session-secret-0123456789-abcdefgh",
    TOKEN_PEPPER: "existing-token-pepper-0123456789-abcdefgh",
    CSRF_SECRET: "existing-csrf-secret-0123456789-abcdefgh",
  }
  fs.writeFileSync(secretsPath, JSON.stringify(existing), { mode: 0o600 })

  const migrated = getOrCreateServerSecrets(secretsPath)
  assert.equal(migrated.SESSION_SECRET, existing.SESSION_SECRET)
  assert.equal(migrated.TOKEN_PEPPER, existing.TOKEN_PEPPER)
  assert.equal(migrated.CSRF_SECRET, existing.CSRF_SECRET)
  assert.ok(migrated.BOOTSTRAP_SECRET.length >= 32)
  assert.deepEqual(JSON.parse(fs.readFileSync(secretsPath, "utf-8")), migrated)
})

test("rejects malformed or incomplete persistent secrets", (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dk-server-secrets-"))
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const secretsPath = path.join(directory, "server-secrets.json")
  fs.writeFileSync(secretsPath, "{invalid")
  assert.throws(() => getOrCreateServerSecrets(secretsPath), /invalide/)

  fs.writeFileSync(secretsPath, JSON.stringify({ SESSION_SECRET: "short" }))
  assert.throws(() => getOrCreateServerSecrets(secretsPath), /incomplet/)
})
