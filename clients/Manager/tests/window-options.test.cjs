const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const adminPackage = require("../../../electron-builder.admin.json")
const playerPackage = require("../../../electron-builder.player.json")
const {
  getWindowFrameOptions,
  managerWindowOptions,
} = require("../window-options.cjs")

const projectRoot = path.join(__dirname, "../../..")

test("Admin manager window can be resized vertically", () => {
  assert.equal(managerWindowOptions.resizable, true)
  assert.ok(managerWindowOptions.minHeight < managerWindowOptions.height)
  assert.equal(managerWindowOptions.minHeight, 520)
})

test("macOS uses its native title bar regardless of the configured mode", () => {
  assert.deepEqual(getWindowFrameOptions("darwin"), {})
  assert.deepEqual(getWindowFrameOptions("darwin", "custom"), {})
  assert.deepEqual(getWindowFrameOptions("darwin", "system"), {})
})

test("custom title bars remain limited to Windows and Linux", () => {
  assert.deepEqual(getWindowFrameOptions("win32", "custom"), { frame: false })
  assert.deepEqual(getWindowFrameOptions("linux", "custom"), { frame: false })
  assert.deepEqual(getWindowFrameOptions("win32", "system"), {})
})

test("Admin package declares an available branded icon for each desktop platform", () => {
  const signatures = {
    win: ["kiosk-icon.ico", Buffer.from([0x00, 0x00, 0x01, 0x00])],
    mac: ["kiosk-icon.icns", Buffer.from("icns")],
    linux: ["kiosk-icon.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  }
  for (const platform of ["win", "mac", "linux"]) {
    const iconPath = adminPackage[platform]?.icon
    assert.ok(iconPath, `missing ${platform} icon configuration`)
    const absolutePath = path.join(projectRoot, iconPath)
    assert.ok(fs.existsSync(absolutePath), `${platform} icon does not exist: ${iconPath}`)
    const [expectedName, signature] = signatures[platform]
    assert.equal(path.basename(iconPath), expectedName)
    assert.deepEqual(
      fs.readFileSync(absolutePath).subarray(0, signature.length),
      signature,
      `${platform} icon has an invalid file signature`,
    )
  }
})

test("Admin package includes its main-process modules", () => {
  for (const file of [
    "clients/Manager/main.cjs",
    "clients/Manager/server-network.cjs",
    "clients/Manager/update-manager.cjs",
    "clients/Manager/logging.cjs",
    "clients/Manager/navigation-security.cjs",
    "clients/Manager/server-secrets.cjs",
    "clients/Manager/window-options.cjs",
    "clients/Manager/monitoring-api.cjs",
    "clients/Manager/preload.cjs",
  ]) {
    assert.ok(adminPackage.files.includes(file), `missing packaged file: ${file}`)
  }
})

test("Admin package publishes Electron update metadata to the project releases", () => {
  assert.deepEqual(adminPackage.publish, [
    {
      provider: "github",
      owner: "Stravaxx",
      repo: "Digital-Kiosk",
      releaseType: "release",
    },
  ])
  assert.equal(
    adminPackage.mac.artifactName,
    "DK-Server-${version}-${arch}-mac.${ext}",
  )
  assert.equal(
    adminPackage.linux.artifactName,
    "DK-Server-${version}-${arch}.${ext}",
  )
})

test("Player package includes the startup and navigation modules", () => {
  assert.equal(playerPackage.npmRebuild, false)
  assert.ok(
    playerPackage.files.includes("clients/Manager/navigation-security.cjs"),
    "missing packaged navigation security module",
  )
  assert.ok(
    playerPackage.files.includes("clients/Manager/player-window-startup.cjs"),
    "missing packaged Player window startup module",
  )
  assert.ok(
    playerPackage.files.includes("clients/Manager/player-shortcuts.cjs"),
    "missing packaged Player shortcut module",
  )
})

test("Debian Player package installs the CLI kiosk launcher and Xorg dependencies", () => {
  assert.equal(playerPackage.linux.executableName, "dk-player")
  assert.equal(playerPackage.deb.artifactName, "DK-Player-${version}-${arch}.${ext}")
  assert.ok(playerPackage.linux.target.includes("deb"))
  assert.ok(playerPackage.deb.depends.includes("libgtk-3-0"))
  assert.ok(playerPackage.deb.depends.includes("libnss3"))
  assert.ok(playerPackage.deb.depends.includes("xserver-xorg"))
  assert.ok(playerPackage.deb.depends.includes("xinit"))
  for (const script of [playerPackage.deb.afterInstall, playerPackage.deb.afterRemove]) {
    assert.ok(
      fs.existsSync(path.join(projectRoot, script)),
      `missing Debian package hook: ${script}`,
    )
  }
})
