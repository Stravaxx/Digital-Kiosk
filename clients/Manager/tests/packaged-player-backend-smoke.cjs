const assert = require("node:assert/strict")
const { spawn } = require("node:child_process")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { setTimeout: delay } = require("node:timers/promises")
const { test } = require("node:test")

function resolvePackagedPlayer(appPath) {
  assert.ok(
    appPath,
    "Set DK_ELECTRON_PACKAGED_PLAYER_APP to a packaged Electron Player.",
  )
  const resolvedPath = path.resolve(appPath)
  if (process.platform === "darwin" && resolvedPath.endsWith(".app")) {
    const contentsPath = path.join(resolvedPath, "Contents")
    return {
      executable: path.join(contentsPath, "MacOS", "DK Player"),
      resources: path.join(contentsPath, "Resources"),
    }
  }

  const appDirectory = fs.statSync(resolvedPath).isDirectory()
    ? resolvedPath
    : path.dirname(resolvedPath)
  const executableName = process.platform === "win32" ? "DK Player.exe" : "dk-player"
  const executable = path.join(appDirectory, executableName)
  return {
    executable: fs.existsSync(executable) ? executable : resolvedPath,
    resources: path.join(appDirectory, "resources"),
  }
}

test(
  "packaged Electron Player starts its local backend",
  { timeout: 20_000 },
  async () => {
    const packaged = resolvePackagedPlayer(
      process.env.DK_ELECTRON_PACKAGED_PLAYER_APP,
    )
    const backendPath = path.join(
      packaged.resources,
      "app.asar.unpacked",
      "clients",
      "player",
      "server",
      "player-backend.mjs",
    )
    const bonjourPackagePath = path.join(
      packaged.resources,
      "app.asar.unpacked",
      "node_modules",
      "bonjour-service",
      "package.json",
    )
    assert.ok(fs.existsSync(packaged.executable), `Player executable missing: ${packaged.executable}`)
    assert.ok(fs.existsSync(backendPath), `Unpacked Player backend missing: ${backendPath}`)
    assert.ok(
      fs.existsSync(bonjourPackagePath),
      `Unpacked bonjour-service dependency missing: ${bonjourPackagePath}`,
    )

    const dataDirectory = fs.mkdtempSync(
      path.join(os.tmpdir(), "digital-kiosk-player-backend-smoke-"),
    )
    let child
    let stdout = ""
    let stderr = ""
    try {
      child = spawn(packaged.executable, [backendPath], {
        cwd: packaged.resources,
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: "1",
          PLAYER_BACKEND_HOST: "127.0.0.1",
          PLAYER_BACKEND_PORT: "0",
          PLAYER_DISPLAY_HOST: "127.0.0.1",
          PLAYER_DISPLAY_PORT: "0",
          PLAYER_BACKEND_ALLOWED_ORIGINS: "http://127.0.0.1:4173",
          PLAYER_DATA_DIR: dataDirectory,
          DIGITAL_KIOSK_SERVER_URL: "",
        },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      })

      const backendReady = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(
            new Error(
              `Timed out waiting for packaged Player backend startup. stdout: ${stdout}\nstderr: ${stderr}`,
            ),
          )
        }, 15_000)
        const settle = (callback, value) => {
          clearTimeout(timer)
          callback(value)
        }

        child.stdout.on("data", (chunk) => {
          stdout += chunk.toString()
          if (/^PLAYER_BACKEND_READY:\d+$/m.test(stdout)) {
            settle(resolve)
          }
        })
        child.stderr.on("data", (chunk) => {
          stderr += chunk.toString()
        })
        child.once("error", (error) => settle(reject, error))
        child.once("close", (code) => {
          settle(
            reject,
            new Error(
              `Packaged Player backend exited before readiness (code ${code}). stderr: ${stderr}`,
            ),
          )
        })
      })

      await backendReady
      assert.match(stdout, /^PLAYER_DISPLAY_READY:\d+$/m)
    } finally {
      if (child && child.exitCode === null && !child.killed) {
        child.kill()
        await Promise.race([
          new Promise((resolve) => child.once("close", resolve)),
          delay(3000),
        ])
      }
      fs.rmSync(dataDirectory, { recursive: true, force: true })
    }
  },
)
