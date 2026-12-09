const test = require("node:test")
const assert = require("node:assert/strict")
const {
  getPlayerWindowOptions,
  startPlayerWindow,
} = require("../player-window-startup.cjs")

test("kiosk Player window uses primary display bounds without a frame", () => {
  assert.deepEqual(
    getPlayerWindowOptions({
      kioskMode: true,
      launchFullscreen: true,
      displayBounds: { x: 0, y: 0, width: 1920, height: 1080 },
    }),
    {
      bounds: { x: 0, y: 0, width: 1921, height: 1081 },
      frame: false,
    },
  )
  assert.deepEqual(
    getPlayerWindowOptions({
      kioskMode: false,
      launchFullscreen: false,
    }),
    { bounds: { width: 1280, height: 800 }, frame: true },
  )
})

function createWindow() {
  const loadedUrls = []
  const calls = []
  let visible = false
  return {
    loadedUrls,
    calls,
    showCalls: 0,
    fullScreenCalls: 0,
    isDestroyed: () => false,
    isVisible: () => visible,
    loadURL: async (url) => {
      loadedUrls.push(url)
    },
    setBounds(bounds) {
      calls.push(`bounds:${bounds.width}x${bounds.height}`)
    },
    setFullScreen(enabled) {
      calls.push(`fullscreen:${enabled}`)
      this.fullScreenCalls += 1
    },
    show() {
      calls.push("show")
      visible = true
      this.showCalls += 1
    },
  }
}

function dependencies(window, resolvePlayerUrl, errors = []) {
  return {
    window,
    config: { launchFullscreen: true },
    resolvePlayerUrl,
    createFallbackPage: (title, message) => `data:${title}:${message}`,
    installNavigationGuards: (_window, trustedUrl) => ({
      setTrustedUrl(url) {
        trustedUrl = url
      },
    }),
    openExternal() {},
    reportOpenExternalError() {},
    onError: (error) => errors.push(error),
  }
}

test("Player window is shown while the local backend is still starting", async () => {
  const window = createWindow()
  let resolveTarget
  const targetPromise = new Promise((resolve) => {
    resolveTarget = resolve
  })

  const startup = startPlayerWindow(
    dependencies(window, () => targetPromise),
  )

  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(window.isVisible(), true)
  assert.deepEqual(window.calls, ["fullscreen:true", "show"])
  assert.deepEqual(window.loadedUrls, [
    "data:Démarrage de DK Player:Initialisation du lecteur…",
  ])
  assert.equal(window.fullScreenCalls, 1)

  resolveTarget("http://127.0.0.1:4175/")
  assert.equal(await startup, true)
  assert.equal(window.fullScreenCalls, 1)
  assert.equal(window.loadedUrls.at(-1), "http://127.0.0.1:4175/")
})

test("kiosk startup reapplies display bounds after enabling fullscreen", async () => {
  const window = createWindow()
  await startPlayerWindow({
    ...dependencies(window, async () => "http://127.0.0.1:4175/"),
    config: { launchFullscreen: true, kioskMode: true },
    fullscreenBounds: { x: 0, y: 0, width: 1920, height: 1080 },
  })

  assert.deepEqual(window.calls.slice(0, 3), [
    "fullscreen:true",
    "bounds:1920x1080",
    "show",
  ])
})

test("Player startup failure leaves a visible diagnostic window", async () => {
  const window = createWindow()
  const errors = []
  const startup = startPlayerWindow(
    dependencies(
      window,
      async () => {
        throw new Error("backend failed")
      },
      errors,
    ),
  )

  assert.equal(await startup, false)
  assert.equal(window.isVisible(), true)
  assert.equal(window.loadedUrls.at(-1), "data:Player indisponible:backend failed")
  assert.equal(errors.length, 1)
})
