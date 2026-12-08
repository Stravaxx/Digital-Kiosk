#!/usr/bin/env node

const { randomBytes } = require("node:crypto")
const { spawn } = require("node:child_process")
const { accessSync, constants, readFileSync } = require("node:fs")
const { homedir } = require("node:os")
const path = require("node:path")
const { formatLogLine, parseLogLine } = require("../clients/Manager/logging.cjs")
const { renderDashboard } = require("./terminal-dashboard.cjs")

const root = path.resolve(__dirname, "..")
const serverLauncher = path.join(root, "scripts", "start-server.cjs")

function usage() {
  return [
    "Digital Kiosk CLI",
    "",
    "Usage:",
    "  digital-kiosk server start [--terminal] [--host <HOST>] [--port <PORT>] [--data-dir <PATH>] [--log-level <LEVEL>] [--no-color]",
    "  digital-kiosk player start [--url <URL>] [--debug]",
    "",
    "The server command runs without Electron. With --terminal, it displays",
    "live server health, logs, connected users and online screens.",
    "HOST, PORT and LOG_LEVEL may also be configured through the environment.",
    "",
    "The player command launches the DK Player Electron app. On a Linux text",
    "console, it starts the app in a minimal Xorg session using xinit; no desktop",
    "environment, Cage or separately installed Chromium is required.",
    "A connected display, an active local TTY session, xserver-xorg and xinit are required.",
    "PLAYER_URL and DK_PLAYER_EXECUTABLE may be set in the environment.",
  ].join("\n")
}

function parseOptions(args) {
  const options = { debug: false }
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index]
    if (value === "--debug" || value === "-d") {
      options.debug = true
    } else if (value === "--terminal") {
      options.terminal = true
    } else if (value === "--no-color") {
      options.color = false
    } else if (["--host", "--port", "--data-dir", "--log-level"].includes(value)) {
      const next = args[index + 1]
      if (!next || next.startsWith("--")) {
        throw new Error(`${value} requires a value.`)
      }
      if (value === "--port") {
        const port = Number(next)
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          throw new Error("--port must be an integer between 1 and 65535.")
        }
        options.port = port
      } else if (value === "--log-level") {
        if (!["fatal", "error", "warn", "info", "debug", "trace"].includes(next)) {
          throw new Error("--log-level must be fatal, error, warn, info, debug or trace.")
        }
        options.logLevel = next
      } else if (value === "--data-dir") {
        options.dataDir = path.resolve(next)
      } else {
        if (/\s/.test(next)) throw new Error("--host must not contain whitespace.")
        options.host = next
      }
      index += 1
    } else if (value === "--url") {
      const next = args[index + 1]
      if (!next || next.startsWith("--")) {
        throw new Error(`${value} requires a value.`)
      }
      options.url = next
      index += 1
    } else {
      throw new Error(`Unknown option: ${value}`)
    }
  }
  return options
}

function findExecutable(command, searchPath = process.env.PATH || "") {
  if (command.includes(path.sep)) {
    try {
      accessSync(command, constants.X_OK)
      return command
    } catch {
      return null
    }
  }
  for (const directory of searchPath.split(path.delimiter)) {
    const candidate = path.join(directory, command)
    try {
      accessSync(candidate, constants.X_OK)
      return candidate
    } catch {
      continue
    }
  }
  return null
}

function resolvePlayerLaunch(
  options,
  env = process.env,
  platform = process.platform,
  isInteractive = Boolean(process.stdin.isTTY && process.stdout.isTTY),
) {
  const configuredExecutable = options.executable || env.DK_PLAYER_EXECUTABLE
  const installedPlayer = configuredExecutable
    ? findExecutable(configuredExecutable, env.PATH || "")
    : findExecutable("dk-player", env.PATH || "")
  if (configuredExecutable && !installedPlayer) {
    throw new Error(
      `DK_PLAYER_EXECUTABLE is not executable: ${configuredExecutable}`,
    )
  }

  const devElectron = installedPlayer
    ? null
    : findExecutable(path.join(root, "node_modules", ".bin", "electron"))
  const playerExecutable = installedPlayer || devElectron
  if (!playerExecutable) {
    throw new Error(
      "DK Player Electron was not found. Install the DK Player Debian package or set DK_PLAYER_EXECUTABLE.",
    )
  }

  const playerArgs = installedPlayer
    ? []
    : [path.join(root, "clients", "Manager", "player-main.cjs")]
  if (platform !== "linux" || env.DISPLAY || env.WAYLAND_DISPLAY) {
    return { command: playerExecutable, args: playerArgs }
  }

  const xinit = findExecutable("xinit", env.PATH || "")
  if (!xinit) {
    throw new Error(
      "No graphical session is active and xinit was not found. Install xserver-xorg and xinit to launch the Player directly on a local display.",
    )
  }
  if (!isInteractive || env.SSH_TTY || env.SSH_CONNECTION) {
    throw new Error(
      "Starting the Player without a desktop requires a local TTY session. Run this command from the Debian console, not over SSH or a background service.",
    )
  }

  const ttyNumber =
    env.XDG_VTNR || env.TTY?.match(/^\/dev\/tty(\d+)$/)?.[1] || "1"
  return {
    command: xinit,
    args: [
      playerExecutable,
      ...playerArgs,
      "--",
      ":0",
      `vt${ttyNumber}`,
      "-keeptty",
      "-nolisten",
      "tcp",
    ],
  }
}

function normalizePlayerUrl(value) {
  let url
  try {
    url = new URL(
      /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `http://${value}`,
    )
  } catch {
    throw new Error("PLAYER_URL must be a valid HTTP(S) URL.")
  }
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname) {
    throw new Error("PLAYER_URL must use HTTP or HTTPS and include a host.")
  }
  if (!url.port) url.port = "4173"
  if (url.pathname === "/") url.pathname = "/player"
  return url.toString()
}

function monitorUrl(host, port) {
  const normalizedHost = host.toLowerCase().replace(/^\[|\]$/g, "")
  const monitorHost =
    normalizedHost === "::" || normalizedHost === "::1" ? "::1" : "127.0.0.1"
  return `http://${monitorHost.includes(":") ? `[${monitorHost}]` : monitorHost}:${port}/api/monitoring`
}

function appendLog(state, line, fallback, source, color = false) {
  const parsed = parseLogLine(line, fallback, source)
  const formatted = formatLogLine(parsed, color)
  state.logs.push({
    time: new Date().toLocaleTimeString("fr-FR", { hour12: false }),
    level: parsed.level || fallback,
    source: parsed.source || source,
    message: parsed.message || formatted,
  })
  if (state.logs.length > 200) state.logs.splice(0, state.logs.length - 200)
  return formatted
}

async function fetchMonitorData(baseUrl, token) {
  const headers = { authorization: `DesktopMonitor ${token}` }
  const paths = ["system-usage", "fleet", "connected-users"]
  const responses = await Promise.all(
    paths.map((entry) =>
      fetch(`${baseUrl}/${entry}`, {
        headers,
        signal: AbortSignal.timeout(2_000),
      }).then(async (response) => {
        if (!response.ok) throw new Error(`Monitoring endpoint returned ${response.status}`)
        return response.json()
      }),
    ),
  )
  return {
    systemUsage: responses[0],
    fleet: responses[1],
    users: responses[2].records || [],
  }
}

async function waitForManagedUpdateCompletion(statePath) {
  const deadline = Date.now() + 12 * 60_000
  while (Date.now() < deadline) {
    try {
      const state = JSON.parse(readFileSync(statePath, "utf8"))
      if (["installed", "rolled-back", "failed"].includes(state.state)) {
        return state
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error("Timed out waiting for the managed update worker.")
}

function runServer(options) {
  const terminal = options.terminal === true
  if (terminal && (!process.stdin.isTTY || !process.stdout.isTTY)) {
    throw new Error("--terminal requires an interactive terminal. Run without --terminal for log output.")
  }
  const port = options.port || Number(process.env.PORT || 4173)
  const host = options.host || process.env.HOST || "0.0.0.0"
  const monitoringBaseUrl = terminal ? monitorUrl(host, port) : null
  const monitorToken = terminal ? randomBytes(32).toString("hex") : undefined
  const colorizeLogs =
    !terminal &&
    options.color !== false &&
    process.stdout.isTTY &&
    process.env.NO_COLOR === undefined
  const dataDir = options.dataDir
    ? path.resolve(options.dataDir)
    : process.env.DK_DATA_DIR
      ? path.resolve(process.env.DK_DATA_DIR)
      : process.env.NODE_ENV === "production"
        ? process.platform === "win32"
          ? path.join(
              process.env.APPDATA || path.join(homedir(), "AppData", "Roaming"),
              "DK",
              "data",
            )
          : process.platform === "darwin"
            ? path.join(homedir(), "Library", "Application Support", "DK", "data")
            : path.join(
                process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share"),
                "DK",
                "data",
              )
        : path.join(root, "data")
  const updateStatePath = path.join(dataDir, "updates", "state.json")
  const updateWorkerPath = path.join(root, "scripts", "update-managed-worker.cjs")
  const state = {
    host,
    port,
    pid: null,
    online: false,
    fleet: undefined,
    users: [],
    systemUsage: undefined,
    monitoringError: null,
    logs: [],
  }
  const serverEnv = {
    ...process.env,
    HOST: host,
    PORT: String(port),
    LOG_LEVEL: options.logLevel || (options.debug ? "debug" : process.env.LOG_LEVEL || "info"),
    DK_DATA_DIR: dataDir,
    DK_UPDATE_INSTALL_ENABLED: "true",
    ...(monitorToken ? { DESKTOP_MONITOR_TOKEN: monitorToken } : {}),
  }
  let server
  let redraw = () => {}
  let pollTimer
  let renderTimer
  let monitorInFlight = false
  let stopped = false
  let updateRestartPending = false
  const cleanupTerminal = () => {
    if (!terminal) return
    if (pollTimer) clearInterval(pollTimer)
    if (renderTimer) clearInterval(renderTimer)
    process.stdin.off("data", onInput)
    if (process.stdin.isTTY) process.stdin.setRawMode(false)
    process.stdin.pause()
    process.stdout.write("\u001b[?25h\u001b[?1049l")
  }
  const stop = (signal = "SIGTERM") => {
    if (stopped) return
    stopped = true
    cleanupTerminal()
    if (
      server &&
      server.exitCode === null &&
      server.signalCode === null
    ) {
      server.kill(signal)
    }
  }
  const onInput = (chunk) => {
    const key = chunk.toString()
    if (key === "q" || key === "\u0003") stop("SIGINT")
    else if (key === "c") {
      state.logs = []
      redraw()
    }
  }

  if (terminal) {
    process.stdin.setRawMode(true)
    process.stdin.resume()
    process.stdin.on("data", onInput)
    process.stdout.write("\u001b[?1049h")
    redraw = () =>
      process.stdout.write(
        renderDashboard(state, {
          width: process.stdout.columns || 80,
          height: process.stdout.rows || 24,
          color: options.color !== false,
        }),
      )
    renderTimer = setInterval(redraw, 1000)
    const refreshMonitor = async () => {
      if (monitorInFlight || stopped) return
      monitorInFlight = true
      try {
        const data = await fetchMonitorData(monitoringBaseUrl, monitorToken)
        Object.assign(state, data, { online: true, monitoringError: null })
      } catch (error) {
        state.online = false
        state.monitoringError = error.message
      } finally {
        monitorInFlight = false
        redraw()
      }
    }
    pollTimer = setInterval(refreshMonitor, 3000)
    void refreshMonitor()
    redraw()
  }

  const logMessage = (level, source, message) => {
    const formatted = appendLog(
      state,
      JSON.stringify({ level, source, message }),
      level,
      source,
      colorizeLogs,
    )
    if (!terminal) process.stdout.write(`${formatted}\n`)
    else redraw()
  }
  const spawnServerProcess = () => {
    if (stopped) return
    server = spawn(process.execPath, [serverLauncher], {
      cwd: root,
      env: serverEnv,
      stdio: ["inherit", "pipe", "pipe"],
      windowsHide: true,
    })
    state.pid = server.pid || null
    for (const [stream, fallback, source] of [
      [server.stdout, "info", "server.stdout"],
      [server.stderr, "error", "server.stderr"],
    ]) {
      let pending = ""
      stream.setEncoding("utf8")
      stream.on("data", (chunk) => {
        pending += chunk
        const lines = pending.split(/\r?\n/)
        pending = lines.pop() || ""
        for (const line of lines.filter(Boolean)) {
          const formatted = appendLog(
            state,
            line,
            fallback,
            source,
            colorizeLogs,
          )
          if (!terminal) process.stdout.write(`${formatted}\n`)
          else redraw()
        }
      })
      stream.on("end", () => {
        if (!pending) return
        const formatted = appendLog(
          state,
          pending,
          fallback,
          source,
          colorizeLogs,
        )
        if (!terminal) process.stdout.write(`${formatted}\n`)
        else redraw()
      })
    }
    server.on("error", (error) => {
      logMessage("critical", "digital-kiosk.server", `Unable to start server: ${error.message}`)
      process.exitCode = 1
      stop("SIGTERM")
    })
    server.on("exit", (code, signal) => {
      if (stopped) return
      if (code === 75) {
        state.online = false
        logMessage("info", "digital-kiosk.update", "Opération terminée; vérification de l’état avant le redémarrage.")
        void waitForManagedUpdateCompletion(updateStatePath)
          .then((result) => {
            if (stopped) return
            if (result.state === "installed") {
              updateRestartPending = true
              logMessage("info", "digital-kiosk.update", "Mise à jour installée; redémarrage du serveur.")
            } else if (result.state === "rolled-back") {
              updateRestartPending = false
              logMessage("warning", "digital-kiosk.update", "Version précédente restaurée; redémarrage du serveur.")
            } else {
              updateRestartPending = false
              logMessage(
                "error",
                "digital-kiosk.update",
                `Installation annulée : ${result.error || "l’ancienne version sera relancée."}`,
              )
            }
            setTimeout(spawnServerProcess, 500)
          })
          .catch((error) => {
            logMessage("critical", "digital-kiosk.update", error.message)
            stopped = true
            cleanupTerminal()
            process.exitCode = 1
          })
        return
      }
      if (updateRestartPending) {
        logMessage(
          "error",
          "digital-kiosk.update",
          "Le serveur mis à jour ne démarre pas; restauration de la version précédente.",
        )
        const restore = spawn(
          process.execPath,
          [
            updateWorkerPath,
            "rollback",
            root,
            updateStatePath,
            String(server.pid || ""),
          ],
          { cwd: root, stdio: "ignore", windowsHide: true },
        )
        restore.once("error", (error) => {
          logMessage("critical", "digital-kiosk.update", `Échec du retour arrière: ${error.message}`)
          stopped = true
          cleanupTerminal()
          process.exitCode = 1
        })
        restore.once("exit", (restoreCode) => {
          if (restoreCode === 75) {
            updateRestartPending = false
            logMessage("warning", "digital-kiosk.update", "Version précédente restaurée.")
            setTimeout(spawnServerProcess, 500)
          } else {
            logMessage("critical", "digital-kiosk.update", "Le retour arrière automatique a échoué.")
            stopped = true
            cleanupTerminal()
            process.exitCode = 1
          }
        })
        return
      }
      stopped = true
      cleanupTerminal()
      process.off("SIGINT", forwardSignal)
      process.off("SIGTERM", forwardSignal)
      process.exitCode = Number.isInteger(code)
        ? code
        : ["SIGINT", "SIGTERM"].includes(signal)
          ? 0
          : signal
            ? 1
            : 0
    })
    if (updateRestartPending) {
      const startedServer = server
      const healthUrl = monitorUrl(host, port).replace(
        "/api/monitoring",
        "/api/health",
      )
      void (async () => {
        const deadline = Date.now() + 30_000
        while (
            Date.now() < deadline &&
            updateRestartPending &&
            !stopped &&
            server === startedServer
        ) {
            try {
              const response = await fetch(healthUrl, {
                signal: AbortSignal.timeout(1_500),
                cache: "no-store",
              })
              if (response.ok) {
                updateRestartPending = false
                logMessage("info", "digital-kiosk.update", "Le serveur mis à jour est prêt.")
                return
              }
            } catch {
              // The service can be temporarily unavailable while migrations and startup complete.
            }
            await new Promise((resolve) => setTimeout(resolve, 1_000))
        }
        if (
            updateRestartPending &&
            !stopped &&
            server === startedServer &&
            startedServer.exitCode === null &&
            startedServer.signalCode === null
        ) {
            logMessage(
              "error",
              "digital-kiosk.update",
              "Le contrôle de santé après mise à jour a expiré; tentative de retour arrière.",
            )
            startedServer.kill("SIGTERM")
        }
      })()
    }
  }

  const forwardSignal = (signal) => stop(signal)
  process.on("SIGINT", forwardSignal)
  process.on("SIGTERM", forwardSignal)
  spawnServerProcess()
}

function runPlayer(options) {
  const playerUrl = options.url || process.env.PLAYER_URL
  const env = {
    ...process.env,
    DIGITAL_KIOSK_PLAYER_KIOSK: "1",
    ...(playerUrl
      ? {
          DIGITAL_KIOSK_PLAYER_API_URL_OVERRIDE: normalizePlayerUrl(playerUrl),
        }
      : {}),
    ...(options.debug ? { ELECTRON_ENABLE_LOGGING: "1" } : {}),
  }
  const launch = resolvePlayerLaunch(options, env)
  const player = spawn(launch.command, launch.args, {
    env,
    stdio: ["inherit", "pipe", "pipe"],
    windowsHide: true,
  })

  for (const [stream, fallback, source] of [
    [player.stdout, "info", "player.stdout"],
    [player.stderr, options.debug ? "debug" : "error", "player.stderr"],
  ]) {
    let pending = ""
    stream.setEncoding("utf8")
    stream.on("data", (chunk) => {
      pending += chunk
      const lines = pending.split(/\r?\n/)
      pending = lines.pop() || ""
      for (const line of lines.filter(Boolean)) {
        process.stdout.write(
          `${formatLogLine(parseLogLine(line, fallback, source), process.stdout.isTTY)}\n`,
        )
      }
    })
    stream.on("end", () => {
      if (pending) {
        process.stdout.write(
          `${formatLogLine(parseLogLine(pending, fallback, source), process.stdout.isTTY)}\n`,
        )
      }
    })
  }

  const forwardSignal = (signal) => {
    if (!player.killed) player.kill(signal)
  }
  process.on("SIGINT", forwardSignal)
  process.on("SIGTERM", forwardSignal)
  player.on("error", (error) => {
    process.stderr.write(
      `${formatLogLine({ level: "critical", source: "digital-kiosk.player", message: `Unable to start Player: ${error.message}` }, process.stderr.isTTY)}\n`,
    )
    process.exitCode = 1
  })
  player.on("exit", (code, signal) => {
    process.off("SIGINT", forwardSignal)
    process.off("SIGTERM", forwardSignal)
    process.exitCode = Number.isInteger(code)
      ? code
      : ["SIGINT", "SIGTERM"].includes(signal)
        ? 0
        : signal
          ? 1
          : 0
  })
}

async function main(args) {
  if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
    process.stdout.write(`${usage()}\n`)
    return
  }
  const [target, action, ...rest] = args
  const options = parseOptions(rest)
  if (action !== "start") throw new Error("Only the start action is supported.")
  if (target === "server") return runServer(options)
  if (target === "player") return runPlayer(options)
  throw new Error(`Unknown target: ${target}`)
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(
      `${formatLogLine({ level: "critical", source: "digital-kiosk.cli", message: error.message }, process.stderr.isTTY)}\n`,
    )
    process.stderr.write(`${usage()}\n`)
    process.exitCode = 1
  })
}

module.exports = {
  monitorUrl,
  normalizePlayerUrl,
  parseOptions,
  resolvePlayerLaunch,
  usage,
}
