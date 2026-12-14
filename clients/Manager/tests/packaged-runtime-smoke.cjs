const assert = require("node:assert/strict")
const { spawn, spawnSync } = require("node:child_process")
const fs = require("node:fs")
const http = require("node:http")
const os = require("node:os")
const path = require("node:path")
const { setTimeout: delay } = require("node:timers/promises")
const { test } = require("node:test")
const { getPrivateIpv4Origins } = require("../server-network.cjs")

const packagedAppPath = process.env.DK_ELECTRON_PACKAGED_APP

function resolveExecutable(appPath) {
  assert.ok(appPath, "Set DK_ELECTRON_PACKAGED_APP to a packaged Electron app.")
  const resolvedPath = path.resolve(appPath)
  const candidates =
    process.platform === "darwin" && resolvedPath.endsWith(".app")
      ? [path.join(resolvedPath, "Contents", "MacOS", "DK Server")]
      : process.platform === "win32" && fs.statSync(resolvedPath).isDirectory()
        ? [path.join(resolvedPath, "DK Server.exe")]
        : [resolvedPath]
  const executable = candidates.find((candidate) => fs.existsSync(candidate))
  assert.ok(executable, `No packaged Electron executable found at ${resolvedPath}.`)
  return executable
}

function resolveServerBundle(appPath, executable) {
  const resolvedPath = path.resolve(appPath)
  if (process.platform === "darwin" && resolvedPath.endsWith(".app")) {
    return path.join(resolvedPath, "Contents", "Resources", "app-bundle")
  }
  if (process.platform === "win32" && fs.statSync(resolvedPath).isDirectory()) {
    return path.join(resolvedPath, "resources", "app-bundle")
  }
  return path.join(path.dirname(executable), "resources", "app-bundle")
}

function assertPackagedServerDependencies(bundlePath) {
  const manifestPath = path.join(bundlePath, "package.json")
  assert.ok(
    fs.existsSync(manifestPath),
    `Packaged server manifest not found at ${manifestPath}.`,
  )
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
  const dependencies = Object.keys(manifest.dependencies || {}).sort()
  assert.deepEqual(
    dependencies,
    [
      "@fastify/cookie",
      "@fastify/helmet",
      "@fastify/multipart",
      "@fastify/rate-limit",
      "@fastify/static",
      "@fastify/websocket",
      "argon2",
      "better-sqlite3",
      "bonjour-service",
      "fastify",
      "file-type",
      "markdown-it",
      "mysql2",
      "nodemailer",
      "openid-client",
      "pdfkit",
      "pg",
      "sanitize-html",
      "typeorm",
      "zod",
    ].sort(),
    "Packaged server must contain only runtime server dependencies.",
  )
  const missingDependencies = Object.keys(manifest.dependencies || {}).filter(
    (dependency) =>
      !fs.existsSync(
        path.join(bundlePath, "node_modules", dependency, "package.json"),
      ),
  )
  assert.deepEqual(
    missingDependencies,
    [],
    `Packaged server is missing production dependencies: ${missingDependencies.join(", ")}`,
  )

  const zodImport = spawnSync(
    process.execPath,
    ["--input-type=module", "--eval", "await import('zod')"],
    {
      cwd: bundlePath,
      encoding: "utf8",
      env: { ...process.env, NODE_PATH: "" },
    },
  )
  assert.equal(
    zodImport.status,
    0,
    `Packaged server cannot resolve Zod from its own bundle: ${zodImport.stderr || zodImport.error?.message || "unknown error"}`,
  )
}

async function getFreePorts(count) {
  const servers = Array.from({ length: count }, () => http.createServer())
  await Promise.all(
    servers.map(
      (server) =>
        new Promise((resolve, reject) => {
          server.once("error", reject)
          server.listen(0, "127.0.0.1", resolve)
        }),
    ),
  )
  const ports = servers.map((server) => {
    const address = server.address()
    assert.ok(address && typeof address === "object")
    return address.port
  })
  await Promise.all(
    servers.map(
      (server) =>
        new Promise((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        ),
    ),
  )
  return ports
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: "no-store" })
  return { status: response.status, body: await response.json() }
}

async function isReady(url, options = {}) {
  try {
    const response = await fetch(url, { cache: "no-store", ...options })
    return response.ok
  } catch (error) {
    if (["ECONNREFUSED", "ECONNRESET"].includes(error.cause?.code)) {
      return false
    }
    throw error
  }
}

async function waitFor(check, message, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const result = await check()
    if (result) return result
    await delay(100)
  }
  throw new Error(`Timed out waiting for ${message}.`)
}

async function waitForTargets(debugPort) {
  try {
    const { body } = await fetchJson(`http://127.0.0.1:${debugPort}/json/list`)
    return body
  } catch (error) {
    if (error.cause?.code === "ECONNREFUSED") return []
    throw error
  }
}

function connectToTarget(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  const pending = new Map()
  const listeners = new Map()
  let nextId = 0

  const ready = new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true })
    socket.addEventListener(
      "error",
      () => reject(new Error(`Unable to connect to ${target.url} via CDP.`)),
      { once: true },
    )
  })

  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(String(data))
    if (message.id) {
      const request = pending.get(message.id)
      if (!request) return
      pending.delete(message.id)
      clearTimeout(request.timer)
      if (message.error) {
        request.reject(new Error(message.error.message))
      } else {
        request.resolve(message.result)
      }
      return
    }
    const handlers = listeners.get(message.method) || []
    for (const handler of handlers) handler(message.params)
  })
  socket.addEventListener("close", () => {
    for (const [id, request] of pending) {
      clearTimeout(request.timer)
      request.reject(new Error(`CDP connection closed while waiting for ${id}.`))
    }
    pending.clear()
  })

  async function send(method, params = {}) {
    await ready
    const id = ++nextId
    const response = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`Timed out waiting for CDP command ${method}.`))
      }, 15_000)
      pending.set(id, { resolve, reject, timer })
    })
    socket.send(JSON.stringify({ id, method, params }))
    return response
  }

  function on(method, handler) {
    const handlers = listeners.get(method) || []
    handlers.push(handler)
    listeners.set(method, handlers)
  }

  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ||
          result.exceptionDetails.text,
      )
    }
    return result.result?.value
  }

  return {
    close: () => socket.close(),
    evaluate,
    on,
    send,
  }
}

function waitForChildExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(true)
  }
  return new Promise((resolve) => {
    const finish = (exited) => {
      clearTimeout(timer)
      child.removeListener("exit", onExit)
      resolve(exited)
    }
    const onExit = () => finish(true)
    const timer = setTimeout(() => finish(false), timeoutMs)
    child.once("exit", onExit)
  })
}

async function clickButton(manager, label) {
  const labels = Array.isArray(label) ? label : [label]
  const labelsJson = JSON.stringify(labels)
  const labelDescription = labels.map((item) => `"${item}"`).join(" or ")
  await waitFor(
    () =>
      manager.evaluate(`(() => {
        const button = [...document.querySelectorAll("button")]
          .find((element) => ${labelsJson}.includes(element.innerText.trim()))
        return Boolean(button && !button.disabled)
      })()`),
    `the ${labelDescription} control to become enabled`,
  )
  const clicked = await manager.evaluate(`(() => {
    const button = [...document.querySelectorAll("button")]
      .find((element) => ${labelsJson}.includes(element.innerText.trim()))
    if (!button || button.disabled) return false
    button.click()
    return true
  })()`)
  assert.equal(clicked, true, `Expected the ${labelDescription} control to be enabled.`)
}

test("packaged Electron runtime controls, monitoring, logs, and Admin access", {
  timeout: 180_000,
}, async () => {
  const executable = resolveExecutable(packagedAppPath)
  const serverBundle = resolveServerBundle(packagedAppPath, executable)
  assertPackagedServerDependencies(serverBundle)
  const profileDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "digital-kiosk-electron-smoke-"),
  )
  const [apiPort, debugPort] = await getFreePorts(2)
  const adminUrl = `http://127.0.0.1:${apiPort}`
  const child = spawn(
    executable,
    [
      `--remote-debugging-port=${debugPort}`,
      "--lang=en-US",
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
    ],
    {
      env: {
        ...process.env,
        APPDATA: profileDir,
        DK_DATA_DIR: path.join(profileDir, "data"),
        HOME: profileDir,
        PORT: String(apiPort),
        PUBLIC_ORIGIN: adminUrl,
        XDG_CONFIG_HOME: profileDir,
        XDG_DATA_HOME: profileDir,
      },
      detached: process.platform !== "win32",
      stdio: "ignore",
    },
  )
  let childError
  child.once("error", (error) => {
    childError = error
  })
  let manager
  let admin
  let cleanupError
  let stage = "launch the packaged app"

  try {
    await waitFor(
      async () => {
        if (childError) throw childError
        if (child.exitCode !== null) {
          throw new Error(`Packaged Electron exited with code ${child.exitCode}.`)
        }
        const targets = await waitForTargets(debugPort)
        return targets?.find(
          (target) =>
            target.type === "page" &&
            target.url.startsWith("file:") &&
            target.webSocketDebuggerUrl,
        )
      },
      "the packaged app to expose its Manager window",
    ).then(async (target) => {
      manager = connectToTarget(target)
      await manager.send("Page.enable")
      await manager.send("Runtime.enable")
      manager.on("Page.javascriptDialogOpening", () => {
        void manager.send("Page.handleJavaScriptDialog", { accept: true })
      })
      await waitFor(
        () => manager.evaluate("Boolean(window.desktopApi)"),
        "the Manager preload API",
      )
    })

    stage = "wait for the packaged server to start"
    await waitFor(
      async () => {
        const state = await manager.evaluate(
          "window.desktopApi.getState().then((value) => value.status)",
        )
        return state === "running" ? state : null
      },
      "the packaged server to start",
    )
    await waitFor(async () => {
      return isReady(`${adminUrl}/api/readiness`)
    }, "the packaged server readiness endpoint")
    const lanOrigin = getPrivateIpv4Origins(apiPort, os.networkInterfaces())[0]
    assert.ok(lanOrigin, "The packaged runtime smoke host needs a private IPv4 interface.")
    await waitFor(
      () =>
        isReady(`${lanOrigin}/api/readiness`, {
          headers: { origin: lanOrigin },
        }),
      "the packaged server to accept LAN traffic and its private origin",
    )

    const monitoring = await manager.evaluate(
      "window.desktopApi.getMonitoring()",
    )
    stage = "verify monitoring and renderer isolation"
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(monitoring).map(([key, value]) => [key, value.status]),
      ),
      { fleet: 200, connectedClients: 200, systemUsage: 200 },
      "desktop device monitoring should work before any Admin login",
    )
    assert.equal(
      await manager.evaluate("window.desktopApi.getBootstrapSecret()"),
      null,
      "the Manager renderer must not receive the Admin bootstrap secret",
    )
    assert.equal(
      await manager.evaluate(
        "Object.keys(window.desktopApi).some((key) => /desktopMonitorToken|monitoringToken/i.test(key))",
      ),
      false,
      "the monitoring credential must not be exposed through the renderer API",
    )
    assert.equal(
      Object.keys(monitoring).some((key) => /token|secret|authorization/i.test(key)),
      false,
      "monitoring results must not contain credential fields",
    )

    const initialState = await manager.evaluate(
      "window.desktopApi.getState()",
    )
    stage = "stop the packaged server"
    await clickButton(manager, ["Arrêter", "Stop"])
    await waitFor(
      async () => {
        const state = await manager.evaluate(
          "window.desktopApi.getState().then((value) => value.status)",
        )
        return state === "stopped" ? state : null
      },
      "the packaged server to stop",
    )

    await clickButton(manager, ["Démarrer", "Start"])
    await waitFor(
      async () => {
        const state = await manager.evaluate("window.desktopApi.getState()")
        if (state.status !== "running" || !state.pid) return null
        return (await isReady(`${adminUrl}/api/readiness`)) ? state : null
      },
      "the packaged server to start again",
    )

    stage = "restart the packaged server"
    await clickButton(manager, ["Redémarrer", "Restart"])
    const restartedState = await waitFor(
      async () => {
        const state = await manager.evaluate("window.desktopApi.getState()")
        if (
          state.status !== "running" ||
          !state.pid ||
          state.pid === initialState.pid
        ) {
          return null
        }
        return (await isReady(`${adminUrl}/api/readiness`)) ? state : null
      },
      "the packaged server to restart with a new process",
    )
    assert.notEqual(restartedState.pid, initialState.pid)

    stage = "verify lifecycle logs"
    const logs = await manager.evaluate("window.desktopApi.getLogs()")
    assert.ok(Array.isArray(logs.lines))
    assert.ok(
      logs.lines.some((line) => line.message.includes("Démarrage du serveur.")),
      "server lifecycle logs should be available from the Manager",
    )
    assert.ok(
      logs.lines.some((line) => line.message.includes("Arrêt du serveur demandé.")),
      "the stop action should be recorded in the diagnostic logs",
    )

    stage = "open the unauthenticated Admin window"
    await clickButton(manager, "Administration")
    const adminTarget = await waitFor(async () => {
      const targets = await waitForTargets(debugPort)
      return targets.find(
        (target) =>
          target.type === "page" &&
          target.url.startsWith(adminUrl) &&
          target.webSocketDebuggerUrl,
      )
    }, "the unauthenticated Admin window")
    admin = connectToTarget(adminTarget)
    await admin.send("Runtime.enable")
    await waitFor(
      () =>
        admin.evaluate(
          "document.readyState === 'interactive' || document.readyState === 'complete'",
        ),
      "the Admin page to load",
    )
    await waitFor(
        () => admin.evaluate("Boolean(window.desktopApi)"),
        "the Admin preload API",
    )
    assert.equal(
      (await fetchJson(`${adminUrl}/api/auth/session`)).status,
      401,
      "the Admin should remain unauthenticated during desktop monitoring",
    )
    assert.equal(
      await admin.evaluate(
        "window.desktopApi.getMonitoring().then(() => 'resolved', () => 'rejected')",
      ),
      "rejected",
      "the Admin window must not be able to invoke Manager-only monitoring",
    )
  } catch (error) {
    throw new Error(`Packaged smoke test failed while trying to ${stage}: ${error.message}`, {
      cause: error,
    })
  } finally {
    manager?.close()
    admin?.close()
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      try {
        if (process.platform === "win32") {
          child.kill("SIGTERM")
        } else {
          process.kill(-child.pid, "SIGTERM")
        }
      } catch (error) {
        if (error.code !== "ESRCH") cleanupError = error
      }
      if (child.exitCode === null && !(await waitForChildExit(child, 5_000))) {
        try {
          if (process.platform === "win32") {
            child.kill("SIGKILL")
          } else {
            process.kill(-child.pid, "SIGKILL")
          }
        } catch (error) {
          if (error.code !== "ESRCH") cleanupError = error
        }
        if (
          child.exitCode === null &&
          !(await waitForChildExit(child, 5_000)) &&
          !cleanupError
        ) {
          cleanupError = new Error(
            "The packaged Electron process could not be cleaned up.",
          )
        }
      }
    }
    fs.rmSync(profileDir, { recursive: true, force: true })
    if (cleanupError) {
      throw cleanupError
    }
  }
})
