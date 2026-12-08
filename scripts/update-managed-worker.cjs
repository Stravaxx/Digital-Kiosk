#!/usr/bin/env node

const fs = require("node:fs")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const { setTimeout: delay } = require("node:timers/promises")
const Database = require("better-sqlite3")

function writeState(filePath, state) {
  const temporaryPath = `${filePath}.${process.pid}.tmp`
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 })
  fs.writeFileSync(temporaryPath, JSON.stringify(state, null, 2), {
    mode: 0o600,
  })
  fs.renameSync(temporaryPath, filePath)
}

function safeErrorMessage(error) {
  return String(error?.message || error || "Unknown update failure.")
    .replace(/\b(?:Bearer|Basic)\s+\S+/gi, "[REDACTED]")
    .replace(
      /((?:token|secret|password|authorization|api[_-]?key)\s*[:=]\s*)[^\s,;]+/gi,
      "$1[REDACTED]",
    )
    .replace(/https?:\/\/[^/\s:@]+:[^@\s/]+@/gi, "https://[REDACTED]@")
    .slice(0, 1500)
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    windowsHide: true,
    ...options,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(
      `${command} failed${result.status === null ? "" : ` with exit code ${result.status}`}: ${result.stderr || result.stdout || "no output"}`,
    )
  }
  return result.stdout
}

function validateArchive(archivePath) {
  const entries = run("tar", ["-tzf", archivePath])
    .split(/\r?\n/)
    .filter(Boolean)
  if (!entries.length) throw new Error("The update archive is empty.")
  for (const entry of entries) {
    const normalized = entry.replaceAll("\\", "/")
    if (
      normalized.startsWith("/") ||
      /^[A-Za-z]:/.test(normalized) ||
      normalized.split("/").some((part) => part === "..")
    ) {
      throw new Error(`Unsafe path in update archive: ${entry}`)
    }
  }
  const details = run("tar", ["-tvzf", archivePath])
  if (details.split(/\r?\n/).some((line) => /^[lh]/.test(line))) {
    throw new Error("Update archives must not contain symbolic or hard links.")
  }
  return entries
}

function validatePackage(stagePath) {
  for (const required of [
    "dist/index.html",
    "server-dist/server/index.js",
    "package.json",
    "package-lock.json",
    "scripts/start-server.cjs",
    "scripts/update-managed-worker.cjs",
  ]) {
    if (!fs.existsSync(path.join(stagePath, required))) {
      throw new Error(`Required update file is missing: ${required}`)
    }
  }
}

function installDependencies(stagePath) {
  const isWindows = process.platform === "win32"
  const environmentKeys = [
    "PATH",
    "HOME",
    "TMPDIR",
    "TEMP",
    "TMP",
    "SystemRoot",
    "WINDIR",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "PATHEXT",
    "ComSpec",
    "CI",
    "LANG",
    "LC_ALL",
  ]
  const env = Object.fromEntries(
    environmentKeys
      .filter((key) => process.env[key] !== undefined)
      .map((key) => [key, process.env[key]]),
  )
  if (isWindows) {
    const npmCli = path.join(
      path.dirname(process.execPath),
      "node_modules",
      "npm",
      "bin",
      "npm-cli.js",
    )
    if (!fs.existsSync(npmCli)) {
      throw new Error(
        "The Node.js npm CLI was not found next to this Node installation.",
      )
    }
    run(
      process.execPath,
      [npmCli, "ci", "--omit=dev"],
      { cwd: stagePath, stdio: "pipe", timeout: 10 * 60_000, env },
    )
    return
  }
  run("npm", ["ci", "--omit=dev"], {
    cwd: stagePath,
    stdio: "pipe",
    timeout: 10 * 60_000,
    env,
  })
}

async function waitForParentExit(parentPid) {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    try {
      process.kill(parentPid, 0)
    } catch {
      return
    }
    await delay(250)
  }
  throw new Error("Timed out waiting for the server process to stop.")
}

function movePath(source, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.renameSync(source, destination)
}

function removePath(target) {
  fs.rmSync(target, { recursive: true, force: true })
}

function copyUserDirectory(source, destination) {
  if (!fs.existsSync(source)) return
  const sourceStat = fs.lstatSync(source)
  if (!sourceStat.isDirectory() || sourceStat.isSymbolicLink()) {
    throw new Error("The user files directory must be a real directory.")
  }
  fs.mkdirSync(destination, { recursive: true, mode: 0o700 })
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const sourcePath = path.join(source, entry.name)
    const destinationPath = path.join(destination, entry.name)
    const details = fs.lstatSync(sourcePath)
    if (details.isSymbolicLink()) {
      throw new Error(`Symbolic links are not allowed in user data: ${entry.name}`)
    }
    if (details.isDirectory()) {
      copyUserDirectory(sourcePath, destinationPath)
    } else if (details.isFile()) {
      fs.copyFileSync(sourcePath, destinationPath, fs.constants.COPYFILE_EXCL)
      fs.chmodSync(destinationPath, 0o600)
    } else {
      throw new Error(`Unsupported file type in user data: ${entry.name}`)
    }
  }
}

async function backupUserData(databasePath, importsPath, backupPath) {
  if (!databasePath || !importsPath) {
    throw new Error("SQLite and imported-file backup paths are required.")
  }
  const userDataPath = path.join(backupPath, "user-data")
  fs.mkdirSync(userDataPath, { recursive: true, mode: 0o700 })
  const databaseBackupPath = path.join(userDataPath, "digital-kiosk.sqlite")
  const database = new Database(databasePath, {
    readonly: true,
    fileMustExist: true,
  })
  try {
    await database.backup(databaseBackupPath)
  } finally {
    database.close()
  }
  const snapshot = new Database(databaseBackupPath, {
    readonly: true,
    fileMustExist: true,
  })
  try {
    if (snapshot.pragma("integrity_check", { simple: true }) !== "ok") {
      throw new Error("The SQLite backup failed its integrity check.")
    }
  } finally {
    snapshot.close()
  }
  copyUserDirectory(importsPath, path.join(userDataPath, "imports"))
  return userDataPath
}

function applicationPaths() {
  return [
    "dist",
    "server-dist",
    "node_modules",
    "package.json",
    "package-lock.json",
    "scripts/start-server.cjs",
    "scripts/update-managed-worker.cjs",
  ]
}

function rollback(root, backupPath, relativePaths = applicationPaths()) {
  for (const relativePath of relativePaths) {
    const saved = path.join(backupPath, relativePath)
    const target = path.join(root, relativePath)
    removePath(target)
    if (fs.existsSync(saved)) movePath(saved, target)
  }
}

async function install({
  root,
  archivePath,
  version,
  statePath,
  parentPid,
  databasePath,
  importsPath,
}) {
  const backupPath = path.join(
    path.dirname(statePath),
    `backup-${version.replace(/[^0-9A-Za-z.-]/g, "_")}-${Date.now()}`,
  )
  const stagePath = path.join(
    path.dirname(statePath),
    `stage-${version.replace(/[^0-9A-Za-z.-]/g, "_")}-${Date.now()}`,
  )
  let movedPaths = []
  try {
    writeState(statePath, {
      state: "installing",
      version,
      startedAt: new Date().toISOString(),
      progress: 5,
    })
    await waitForParentExit(parentPid)
    const userDataBackupPath = await backupUserData(
      databasePath,
      importsPath,
      backupPath,
    )
    const entries = validateArchive(archivePath)
    const allowed = [
      "dist/",
      "server-dist/",
      "scripts/",
      "package.json",
      "package-lock.json",
      "scripts/start-server.cjs",
      "scripts/update-managed-worker.cjs",
    ]
    for (const entry of entries) {
      if (
        !allowed.some(
          (prefix) =>
            entry === prefix ||
            (prefix.endsWith("/") && entry.startsWith(prefix)),
        )
      ) {
        throw new Error(`Unexpected file in update archive: ${entry}`)
      }
    }
    fs.mkdirSync(stagePath, { recursive: true, mode: 0o700 })
    run("tar", ["-xzf", archivePath, "-C", stagePath, "--no-same-owner", "--no-same-permissions"])
    validatePackage(stagePath)
    writeState(statePath, {
      state: "installing",
      version,
      startedAt: new Date().toISOString(),
      progress: 35,
    })
    installDependencies(stagePath)
    fs.mkdirSync(path.join(stagePath, "node_modules"), {
      recursive: true,
      mode: 0o700,
    })
    validatePackage(stagePath)
    writeState(statePath, {
      state: "installing",
      version,
      startedAt: new Date().toISOString(),
      progress: 70,
    })
    fs.mkdirSync(backupPath, { recursive: true, mode: 0o700 })
    for (const relativePath of applicationPaths()) {
      const target = path.join(root, relativePath)
      const staged = path.join(stagePath, relativePath)
      const saved = path.join(backupPath, relativePath)
      if (!fs.existsSync(staged)) throw new Error(`Staged file is missing: ${relativePath}`)
      if (fs.existsSync(target)) movePath(target, saved)
      movedPaths.push(relativePath)
      movePath(staged, target)
    }
    writeState(statePath, {
      state: "installed",
      version,
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      progress: 100,
      backupPath,
      userDataBackupPath,
      rollbackAvailable: true,
      message: "Code files were replaced. A verified SQLite backup and a copy of imported files are available in the update backup; database migrations are not automatically rolled back.",
    })
    removePath(stagePath)
    removePath(archivePath)
    process.exitCode = 75
  } catch (error) {
    try {
      if (movedPaths.length) rollback(root, backupPath, movedPaths)
    } catch (rollbackError) {
      console.error("Update rollback after installation failure failed:", rollbackError)
    }
    writeState(statePath, {
      state: "failed",
      version,
      completedAt: new Date().toISOString(),
      progress: 0,
      rollbackAvailable: false,
      error: safeErrorMessage(error),
    })
    console.error("Managed server update failed:", error)
    process.exitCode = 1
  } finally {
    removePath(stagePath)
  }
}

async function restore({ root, statePath, parentPid }) {
  const state = JSON.parse(fs.readFileSync(statePath, "utf8"))
  if (
    !["installed", "rolling-back"].includes(state.state) ||
    !state.rollbackAvailable ||
    !state.backupPath
  ) {
    throw new Error("No application backup is available for rollback.")
  }
  await waitForParentExit(parentPid)
  const currentPath = `${state.backupPath}.current`
  fs.mkdirSync(currentPath, { recursive: true, mode: 0o700 })
  try {
    for (const relativePath of applicationPaths()) {
      const target = path.join(root, relativePath)
      if (fs.existsSync(target)) movePath(target, path.join(currentPath, relativePath))
    }
    rollback(root, state.backupPath)
    writeState(statePath, {
      ...state,
      state: "rolled-back",
      rollbackAvailable: false,
      completedAt: new Date().toISOString(),
      progress: 100,
      message: "Application files were restored. The saved SQLite database and imported files remain available in the update backup; database migrations are not automatically rolled back.",
    })
    removePath(currentPath)
    process.exitCode = 75
  } catch (error) {
    for (const relativePath of applicationPaths()) {
      const savedCurrentPath = path.join(currentPath, relativePath)
      const target = path.join(root, relativePath)
      if (fs.existsSync(savedCurrentPath)) {
        removePath(target)
        movePath(savedCurrentPath, target)
      }
    }
    writeState(statePath, {
      ...state,
      state: "installed",
      rollbackAvailable: true,
      progress: 0,
      error: safeErrorMessage(error),
    })
    throw error
  }
}

async function main(args) {
  const [action, root] = args
  const archivePath = action === "install" ? args[2] : undefined
  const version = action === "install" ? args[3] : undefined
  const statePath = action === "install" ? args[4] : args[2]
  const parentPidText = action === "install" ? args[5] : args[3]
  const databasePath = action === "install" ? args[6] : undefined
  const importsPath = action === "install" ? args[7] : undefined
  if (!root || !statePath || !parentPidText) {
    throw new Error("Update worker arguments are incomplete.")
  }
  const parentPid = Number(parentPidText)
  if (!Number.isInteger(parentPid) || parentPid <= 0) {
    throw new Error("Update worker parent process id is invalid.")
  }
  if (action === "install" && archivePath && version) {
    await install({
      root,
      archivePath,
      version,
      statePath,
      parentPid,
      databasePath,
      importsPath,
    })
    return
  }
  if (action === "rollback") {
    await restore({ root, statePath, parentPid })
    return
  }
  throw new Error("Unknown update worker action.")
}

if (require.main === module) {
  void main(process.argv.slice(2)).catch((error) => {
    console.error("Managed server update worker failed:", error)
    process.exitCode = 1
  })
}

module.exports = {
  applicationPaths,
  backupUserData,
  copyUserDirectory,
  validateArchive,
  validatePackage,
}
