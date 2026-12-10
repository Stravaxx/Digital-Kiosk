const assert = require("node:assert/strict")
const { EventEmitter } = require("node:events")
const test = require("node:test")
const {
  channelFileForPlatform,
  createUpdateManager,
  getPlatformSupport,
} = require("../update-manager.cjs")

function createHarness({
  platform = "win32",
  env = {},
  isPackaged = true,
  fetchFn = async () =>
    new Response(
      JSON.stringify([
        {
          tag_name: "v2.1.0",
          assets: [{ name: "latest.yml" }],
        },
      ]),
      { status: 200 },
    ),
} = {}) {
  const updater = new EventEmitter()
  const calls = []
  updater.checkForUpdates = async () => {
    calls.push("check")
    updater.emit("checking-for-update")
    updater.emit("update-available", { version: "2.1.0" })
  }
  updater.downloadUpdate = async () => {
    calls.push("download")
    updater.emit("download-progress", { percent: 65.4 })
    updater.emit("update-downloaded", { version: "2.1.0" })
  }
  updater.quitAndInstall = (...args) => calls.push(["install", ...args])
  updater.setFeedURL = (config) => calls.push(["feed", config])
  const manager = createUpdateManager({
    app: {
      isPackaged,
      getVersion: () => "2.0.0",
    },
    updater,
    platform,
    env,
    fetchFn,
  })
  return { calls, manager, updater }
}

test("only installed supported package formats enable integrated updates", () => {
  assert.equal(
    getPlatformSupport({
      app: { isPackaged: false },
      platform: "win32",
      env: {},
    }).supported,
    false,
  )
  assert.equal(
    getPlatformSupport({
      app: { isPackaged: true },
      platform: "win32",
      env: { PORTABLE_EXECUTABLE_FILE: "Digital-Kiosk.exe" },
    }).supported,
    false,
  )
  assert.equal(
    getPlatformSupport({
      app: { isPackaged: true },
      platform: "linux",
      env: {},
    }).supported,
    false,
  )
  assert.equal(
    getPlatformSupport({
      app: { isPackaged: true },
      platform: "linux",
      env: { APPIMAGE: "/opt/Digital-Kiosk.AppImage" },
    }).supported,
    true,
  )
  assert.equal(
    getPlatformSupport({
      app: { isPackaged: true },
      platform: "darwin",
      env: {},
    }).supported,
    false,
  )
  assert.equal(channelFileForPlatform("darwin"), "latest-mac.yml")
  assert.equal(channelFileForPlatform("linux"), "latest-linux.yml")
  assert.equal(channelFileForPlatform("win32"), "latest.yml")
})

test("checks, downloads, verifies and installs only after explicit confirmation", async () => {
  const { calls, manager, updater } = createHarness()
  assert.equal(updater.autoDownload, false)
  assert.equal(updater.autoInstallOnAppQuit, false)
  assert.equal(manager.getStatus().status, "idle")

  const available = await manager.check()
  assert.equal(available.status, "available")
  assert.equal(available.availableVersion, "2.1.0")
  assert.deepEqual(calls[0], [
    "feed",
    {
      provider: "generic",
      url: "https://github.com/Stravaxx/Digital-Kiosk/releases/download/v2.1.0/",
      channel: "latest",
    },
  ])

  assert.throws(manager.install, /Téléchargez et vérifiez/)
  const downloaded = await manager.download()
  assert.equal(downloaded.status, "downloaded")
  assert.equal(downloaded.progress, 100)

  const installing = manager.install()
  assert.equal(installing.status, "installing")
  assert.deepEqual(calls, [
    [
      "feed",
      {
        provider: "generic",
        url: "https://github.com/Stravaxx/Digital-Kiosk/releases/download/v2.1.0/",
        channel: "latest",
      },
    ],
    "check",
    "download",
    ["install", false, true],
  ])
})

test("does not request a missing update manifest from GitHub", async () => {
  const { calls, manager } = createHarness({
    fetchFn: async () =>
      new Response(
        JSON.stringify([
          { tag_name: "v2.1.0", assets: [{ name: "Digital-Kiosk-Setup.exe" }] },
        ]),
        { status: 200 },
      ),
  })

  await assert.rejects(manager.check(), /latest\.yml requis pour win32/)
  assert.equal(manager.getStatus().status, "error")
  assert.equal(calls.includes("check"), false)
})

test("reports the GitHub API status instead of surfacing a manifest 404", async () => {
  const { calls, manager } = createHarness({
    fetchFn: async () => new Response("Not Found", { status: 404 }),
  })

  await assert.rejects(manager.check(), /API GitHub a répondu HTTP 404/)
  assert.equal(manager.getStatus().status, "error")
  assert.equal(calls.includes("check"), false)
})

test("failed update requests remain visible and propagate errors", async () => {
  const { manager, updater } = createHarness()
  const failure = new Error("GitHub unavailable")
  updater.checkForUpdates = async () => {
    throw failure
  }

  await assert.rejects(manager.check(), failure)
  assert.equal(manager.getStatus().status, "error")
  assert.equal(manager.getStatus().error, "GitHub unavailable")
})

test("update operations cannot overlap", async () => {
  const { manager, updater } = createHarness()
  let finishCheck
  updater.checkForUpdates = () =>
    new Promise((resolve) => {
      finishCheck = () => {
        updater.emit("update-available", { version: "2.1.0" })
        resolve()
      }
    })

  const pendingCheck = manager.check()
  await assert.rejects(manager.check(), /opération de mise à jour est déjà en cours/)
  await new Promise(setImmediate)
  finishCheck()
  await pendingCheck
})

test("unsupported targets reject update actions with their platform reason", async () => {
  const { manager } = createHarness({ platform: "linux", isPackaged: true })
  assert.equal(manager.getStatus().status, "unsupported")
  await assert.rejects(manager.check(), /AppImage/)
})

test("rollback lists only older releases with platform update metadata", async () => {
  const { manager } = createHarness({
    fetchFn: async () =>
      new Response(
        JSON.stringify([
          {
            tag_name: "v2.1.0",
            assets: [{ name: "latest.yml" }],
          },
          {
            tag_name: "v1.9.0",
            published_at: "2026-01-01T00:00:00Z",
            html_url: "https://github.com/Stravaxx/Digital-Kiosk/releases/tag/v1.9.0",
            assets: [{ name: "latest.yml" }],
          },
          {
            tag_name: "v1.8.0",
            assets: [{ name: "Digital-Kiosk-Setup-1.8.0.exe" }],
          },
        ]),
        { status: 200 },
      ),
  })
  assert.deepEqual(await manager.listRollbackVersions(), [
    {
      version: "1.9.0",
      tag: "v1.9.0",
      publishedAt: "2026-01-01T00:00:00Z",
      url: "https://github.com/Stravaxx/Digital-Kiosk/releases/tag/v1.9.0",
    },
  ])
})

test("rollback verifies the selected older package before allowing installation", async () => {
  const { calls, manager, updater } = createHarness({
    fetchFn: async () =>
      new Response(
        JSON.stringify([
          { tag_name: "v2.1.0", assets: [{ name: "latest.yml" }] },
          { tag_name: "v1.9.0", assets: [{ name: "latest.yml" }] },
        ]),
        { status: 200 },
      ),
  })
  updater.checkForUpdates = async () => {
    updater.emit("checking-for-update")
    updater.emit("update-available", { version: "1.9.0" })
    return { updateInfo: { version: "1.9.0" } }
  }

  const result = await manager.rollback("1.9.0")
  assert.equal(result.status, "available")
  assert.equal(result.operation, "rollback")
  assert.equal(result.availableVersion, "1.9.0")
  assert.equal(updater.allowDowngrade, true)
  assert.deepEqual(calls[0], [
    "feed",
    {
      provider: "generic",
      url: "https://github.com/Stravaxx/Digital-Kiosk/releases/download/v1.9.0/",
      channel: "latest",
    },
  ])

  updater.checkForUpdates = async () => {
    updater.emit("update-available", { version: "2.1.0" })
    return { updateInfo: { version: "2.1.0" } }
  }
  const checked = await manager.check()
  assert.equal(checked.operation, "update")
  assert.equal(updater.allowDowngrade, false)
  assert.deepEqual(calls.at(-1), [
    "feed",
    {
      provider: "generic",
      url: "https://github.com/Stravaxx/Digital-Kiosk/releases/download/v2.1.0/",
      channel: "latest",
    },
  ])
})

test("failed rollback restores the normal GitHub release feed", async () => {
  const { calls, manager, updater } = createHarness({
    fetchFn: async () =>
      new Response(
        JSON.stringify([
          { tag_name: "v1.9.0", assets: [{ name: "latest.yml" }] },
        ]),
        { status: 200 },
      ),
  })
  updater.checkForUpdates = async () => ({
    updateInfo: { version: "1.8.0" },
  })

  await assert.rejects(manager.rollback("1.9.0"), /ne correspond pas/)
  assert.equal(manager.getStatus().status, "error")
  assert.equal(updater.allowDowngrade, false)
  assert.deepEqual(calls.at(-1), [
    "feed",
    {
      provider: "github",
      owner: "Stravaxx",
      repo: "Digital-Kiosk",
      releaseType: "release",
    },
  ])
})
