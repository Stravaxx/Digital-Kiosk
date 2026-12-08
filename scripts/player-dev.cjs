#!/usr/bin/env node
const { spawn } = require("node:child_process")
const { createInterface } = require("node:readline")
const path = require("node:path")
const { getPlayerDevAllowedOrigins } = require("./player-dev-origins.cjs")

const repositoryRoot = path.resolve(__dirname, "..")
const appRoot = path.resolve(repositoryRoot, process.argv[2] || "")
const mode = process.argv[3] === "preview" ? "preview" : "dev"
const forwardedArgs = process.argv.slice(4)
const backendPort = Number(process.env.PLAYER_BACKEND_PORT || 4175)
const portArgument = forwardedArgs.find((argument) =>
  argument.startsWith("--port="),
)
const portIndex = forwardedArgs.indexOf("--port")
const webPort =
  process.env.PORT ||
  portArgument?.slice("--port=".length) ||
  (portIndex >= 0 ? forwardedArgs[portIndex + 1] : "") ||
  "8443"
const allowedOriginsValue = getPlayerDevAllowedOrigins({
  webPort,
  backendPort,
})
const backendScript = path.join(appRoot, "server", "player-backend.mjs")
const viteCli = path.join(appRoot, "node_modules", "vite", "bin", "vite.js")

if (!Number.isInteger(backendPort) || backendPort < 1 || backendPort > 65535) {
  console.error("PLAYER_BACKEND_PORT doit être un port entre 1 et 65535.")
  process.exit(1)
}

const backend = spawn(process.execPath, [backendScript], {
  cwd: appRoot,
  env: {
    ...process.env,
    DIGITAL_KIOSK_SERVER_URL:
      process.env.DIGITAL_KIOSK_SERVER_URL || "http://127.0.0.1:4173",
    PLAYER_BACKEND_HOST: "127.0.0.1",
    PLAYER_BACKEND_PORT: String(backendPort),
    PLAYER_BACKEND_ALLOWED_ORIGINS: allowedOriginsValue,
    PLAYER_PLATFORM: "web",
    PLAYER_DISCOVER_ALL_SERVERS:
      process.env.PLAYER_DISCOVER_ALL_SERVERS || "true",
  },
  stdio: ["ignore", "pipe", "pipe"],
})

let vite
let shuttingDown = false
let exitCode = 0

function stop(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  exitCode = code
  if (vite && vite.exitCode === null) vite.kill("SIGTERM")
  if (backend.exitCode === null) backend.kill("SIGTERM")
}

process.once("SIGINT", () => stop(130))
process.once("SIGTERM", () => stop(143))

backend.stdout.pipe(process.stdout)
backend.stderr.pipe(process.stderr)
backend.once("error", (error) => {
  console.error("Impossible de démarrer le Backend Lecteur:", error.message)
  stop(1)
})
backend.once("close", (code) => {
  if (!shuttingDown) {
    console.error(`Le Backend Lecteur s’est arrêté (${code ?? "signal"}).`)
    stop(code || 1)
  }
})

async function waitForBackend() {
  return new Promise((resolve, reject) => {
    const output = createInterface({ input: backend.stdout })
    const timeout = setTimeout(() => {
      output.close()
      reject(new Error("Délai dépassé au démarrage du Backend Lecteur."))
    }, 10000)

    output.on("line", (line) => {
      const match = line.match(/^PLAYER_BACKEND_READY:(\d+)$/)
      if (!match) return
      clearTimeout(timeout)
      output.close()
      resolve(Number(match[1]))
    })
    backend.once("close", (code) => {
      clearTimeout(timeout)
      output.close()
      reject(new Error(`Le Backend Lecteur a échoué au démarrage (${code}).`))
    })
  })
}

async function run() {
  try {
    const readyPort = await waitForBackend()
    if (shuttingDown) return

    vite = spawn(
      process.execPath,
      [viteCli, ...(mode === "preview" ? ["preview"] : []), ...forwardedArgs],
      {
        cwd: appRoot,
        env: {
          ...process.env,
          PLAYER_BACKEND_PORT: String(readyPort),
          PLAYER_BACKEND_ALLOWED_ORIGINS: allowedOriginsValue,
        },
        stdio: "inherit",
      },
    )
    vite.once("error", (error) => {
      console.error("Impossible de démarrer le Player:", error.message)
      stop(1)
    })
    vite.once("close", (code) => {
      if (!shuttingDown) stop(code ?? 1)
    })
  } catch (error) {
    console.error(error.message)
    stop(1)
  }
}

process.on("beforeExit", () => {
  process.exitCode = exitCode
})

void run()
