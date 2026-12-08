const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const Database = require("better-sqlite3")
const {
  validateArchive,
  validatePackage,
} = require("../../../scripts/update-managed-worker.cjs")

test("validates the release package files and archive paths", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dk-managed-update-"))
  const packageRoot = path.join(directory, "package")
  const archivePath = path.join(directory, "server.tar.gz")
  for (const relativePath of [
    "dist/index.html",
    "server-dist/server/index.js",
    "package.json",
    "package-lock.json",
    "scripts/start-server.cjs",
    "scripts/update-managed-worker.cjs",
  ]) {
    const filePath = path.join(packageRoot, relativePath)
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, "test")
  }
  try {
    validatePackage(packageRoot)
    const archived = spawnSync(
      "tar",
      [
        "-czf",
        archivePath,
        "-C",
        packageRoot,
        "dist",
        "server-dist",
        "package.json",
        "package-lock.json",
        "scripts/start-server.cjs",
        "scripts/update-managed-worker.cjs",
      ],
      { encoding: "utf8" },
    )
    assert.equal(archived.status, 0, archived.stderr)
    const entries = validateArchive(archivePath)
    assert.ok(entries.includes("dist/index.html"))
    assert.ok(entries.includes("scripts/update-managed-worker.cjs"))
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test("rejects an incomplete staged package", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dk-managed-update-"))
  try {
    assert.throws(() => validatePackage(directory), /Required update file is missing/)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test("installs a signed-package payload and restores the previous app files", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dk-managed-update-"))
  const packageRoot = path.join(directory, "package")
  const root = path.join(directory, "installation")
  const archivePath = path.join(directory, "server.tar.gz")
  const statePath = path.join(directory, "updates", "state.json")
  const databasePath = path.join(directory, "data", "digital-kiosk.sqlite")
  const importsPath = path.join(directory, "data", "imports")
  fs.mkdirSync(path.dirname(databasePath), { recursive: true })
  fs.mkdirSync(importsPath, { recursive: true })
  const database = new Database(databasePath)
  database.exec("CREATE TABLE backup_probe (value TEXT)")
  database.prepare("INSERT INTO backup_probe VALUES (?)").run("preserved")
  database.close()
  fs.writeFileSync(path.join(importsPath, "user-content.bin"), "preserved")
  const workerPath = path.resolve(
    __dirname,
    "../../../scripts/update-managed-worker.cjs",
  )
  const packageLock = {
    name: "managed-update-fixture",
    version: "1.0.0",
    lockfileVersion: 3,
    requires: true,
    packages: {
      "": { name: "managed-update-fixture", version: "1.0.0" },
    },
  }
  const writeFixture = (target, content) => {
    const filePath = path.join(target, "dist/index.html")
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, content)
  }
  for (const target of [packageRoot, root]) {
    fs.mkdirSync(target, { recursive: true })
    writeFixture(target, target === root ? "old-version" : "new-version")
  }
  for (const target of [packageRoot, root]) {
    for (const relativePath of [
      "server-dist/server/index.js",
      "scripts/start-server.cjs",
      "scripts/update-managed-worker.cjs",
    ]) {
      const filePath = path.join(target, relativePath)
      fs.mkdirSync(path.dirname(filePath), { recursive: true })
      fs.writeFileSync(filePath, target === root ? "old-version" : "new-version")
    }
    fs.writeFileSync(
      path.join(target, "package.json"),
      JSON.stringify({ name: "managed-update-fixture", version: "1.0.0" }),
    )
    fs.writeFileSync(
      path.join(target, "package-lock.json"),
      JSON.stringify(packageLock),
    )
  }
  try {
    const archived = spawnSync(
      "tar",
      [
        "-czf",
        archivePath,
        "-C",
        packageRoot,
        "dist",
        "server-dist",
        "package.json",
        "package-lock.json",
        "scripts/start-server.cjs",
        "scripts/update-managed-worker.cjs",
      ],
      { encoding: "utf8" },
    )
    assert.equal(archived.status, 0, archived.stderr)
    const install = spawnSync(
      process.execPath,
      [
        workerPath,
        "install",
        root,
        archivePath,
        "2.0.1",
        statePath,
        String(Number.MAX_SAFE_INTEGER),
        databasePath,
        importsPath,
      ],
      { encoding: "utf8", timeout: 120_000 },
    )
    assert.equal(install.status, 75, install.stderr)
    assert.equal(
      fs.readFileSync(path.join(root, "dist/index.html"), "utf8"),
      "new-version",
    )
    const installedState = JSON.parse(fs.readFileSync(statePath, "utf8"))
    assert.equal(installedState.state, "installed")
    assert.equal(installedState.rollbackAvailable, true)
    assert.ok(installedState.backupPath)
    const backupDatabasePath = path.join(
      installedState.userDataBackupPath,
      "digital-kiosk.sqlite",
    )
    const backupDatabase = new Database(backupDatabasePath, { readonly: true })
    assert.equal(
      backupDatabase.prepare("SELECT value FROM backup_probe").pluck().get(),
      "preserved",
    )
    backupDatabase.close()
    assert.equal(
      fs.readFileSync(
        path.join(installedState.userDataBackupPath, "imports", "user-content.bin"),
        "utf8",
      ),
      "preserved",
    )

    const rollback = spawnSync(
      process.execPath,
      [
        workerPath,
        "rollback",
        root,
        statePath,
        String(Number.MAX_SAFE_INTEGER),
      ],
      { encoding: "utf8", timeout: 30_000 },
    )
    assert.equal(rollback.status, 75, rollback.stderr)
    assert.equal(
      fs.readFileSync(path.join(root, "dist/index.html"), "utf8"),
      "old-version",
    )
    const rolledBackState = JSON.parse(fs.readFileSync(statePath, "utf8"))
    assert.equal(rolledBackState.state, "rolled-back")
    assert.equal(rolledBackState.rollbackAvailable, false)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
