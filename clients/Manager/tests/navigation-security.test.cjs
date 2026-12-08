const test = require("node:test")
const assert = require("node:assert/strict")
const {
  canExposeBootstrapSecret,
  escapeHtml,
  installNavigationGuards,
  isLoopbackUrl,
  isTrustedNavigation,
} = require("../navigation-security.cjs")

function createWebContents() {
  const listeners = new Map()
  return {
    listeners,
    setWindowOpenHandler(handler) {
      this.windowOpenHandler = handler
    },
    on(eventName, handler) {
      listeners.set(eventName, handler)
    },
  }
}

test("blocks popups and opens only safe external HTTP(S) destinations externally", async () => {
  const opened = []
  const webContents = createWebContents()
  installNavigationGuards(
    { webContents },
    "http://127.0.0.1:4173/admin",
    {
      openExternal: async (url) => opened.push(url),
      reportOpenExternalError: () => assert.fail("unexpected open failure"),
    },
  )

  assert.deepEqual(
    webContents.windowOpenHandler({ url: "https://docs.example.test/help" }),
    { action: "deny" },
  )
  assert.deepEqual(
    webContents.windowOpenHandler({ url: "javascript:alert(1)" }),
    { action: "deny" },
  )
  assert.deepEqual(
    webContents.windowOpenHandler({ url: "http://127.0.0.1:4173/other" }),
    { action: "deny" },
  )
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(opened, ["https://docs.example.test/help"])
})

test("blocks cross-origin navigation and redirects while preserving trusted-origin navigation", async () => {
  const opened = []
  const webContents = createWebContents()
  installNavigationGuards(
    { webContents },
    "https://admin.example.test/",
    {
      openExternal: (url) => opened.push(url),
      reportOpenExternalError: () => assert.fail("unexpected open failure"),
    },
  )

  let prevented = false
  webContents.listeners.get("will-navigate")(
    { preventDefault: () => (prevented = true) },
    "https://attacker.example.test/payload",
  )
  assert.equal(prevented, true)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(opened, ["https://attacker.example.test/payload"])

  prevented = false
  webContents.listeners.get("will-navigate")(
    { preventDefault: () => (prevented = true) },
    "https://admin.example.test/settings",
  )
  assert.equal(prevented, false)

  prevented = false
  webContents.listeners.get("will-redirect")(
    { preventDefault: () => (prevented = true) },
    "https://attacker.example.test/redirect",
    false,
    true,
  )
  assert.equal(prevented, true)

  prevented = false
  webContents.listeners.get("will-redirect")(
    { preventDefault: () => (prevented = true) },
    "https://attacker.example.test/iframe",
    false,
    false,
  )
  assert.equal(prevented, false)
})

test("recognizes local HTTP admin origins for bootstrap-secret IPC only", () => {
  const adminWebContents = {}
  const allowed = {
    isPackaged: true,
    sender: adminWebContents,
    adminWebContents,
    senderUrl: "http://127.0.0.1:4173/setup",
    adminUrl: "http://127.0.0.1:4173",
  }
  assert.equal(canExposeBootstrapSecret(allowed), true)
  assert.equal(isLoopbackUrl("http://[::1]:4173"), true)
  assert.equal(isLoopbackUrl("https://192.168.1.10"), false)
  assert.equal(
    canExposeBootstrapSecret({ ...allowed, senderUrl: "https://evil.test/" }),
    false,
  )
  assert.equal(
    canExposeBootstrapSecret({
      ...allowed,
      sender: {},
    }),
    false,
  )
  assert.equal(canExposeBootstrapSecret({ ...allowed, isPackaged: false }), false)
})

test("escapes HTML inserted in privileged Electron fallback pages", () => {
  assert.equal(
    escapeHtml(`<img src=x onerror="alert('x')">&`),
    "&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;&amp;",
  )
  assert.equal(
    isTrustedNavigation("file:///app/index.html?view=admin", "file:///app/index.html"),
    true,
  )
  assert.equal(
    isTrustedNavigation("file:///tmp/attacker.html", "file:///app/index.html"),
    false,
  )
})

test("reports failures to open an external URL instead of swallowing them", async () => {
  let reported = false
  const webContents = createWebContents()
  installNavigationGuards(
    { webContents },
    "https://admin.example.test/",
    {
      openExternal: () => Promise.reject(new Error("system browser unavailable")),
      reportOpenExternalError: () => (reported = true),
    },
  )
  webContents.windowOpenHandler({ url: "https://docs.example.test/" })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(reported, true)
})
