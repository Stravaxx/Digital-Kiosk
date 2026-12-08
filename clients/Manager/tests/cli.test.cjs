const test = require("node:test")
const assert = require("node:assert/strict")
const { spawnSync } = require("node:child_process")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const {
  normalizePlayerUrl,
  monitorUrl,
  parseOptions,
  resolvePlayerLaunch,
} = require("../../../scripts/digital-kiosk.cjs")

test("adds the default Player port and path without overriding an explicit port", () => {
  assert.equal(
    normalizePlayerUrl("192.168.1.20"),
    "http://192.168.1.20:4173/player",
  )
  assert.equal(
    normalizePlayerUrl("https://kiosk.example:8443/board"),
    "https://kiosk.example:8443/board",
  )
  assert.equal(
    normalizePlayerUrl("kiosk.example?screen=front"),
    "http://kiosk.example:4173/player?screen=front",
  )
})

test("accepts debug and value options and rejects missing option values", () => {
  assert.deepEqual(
    parseOptions(["--debug", "--url", "https://kiosk.example"]),
    { debug: true, url: "https://kiosk.example" },
  )
  assert.throws(() => parseOptions(["--browser"]), /Unknown option/)
})

function createExecutable(directory, name) {
  const executable = path.join(directory, name)
  fs.writeFileSync(executable, "#!/bin/sh\nexit 0\n", { mode: 0o755 })
  return executable
}

test("launches the Electron Player directly when a display session exists", (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dk-player-cli-"))
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const player = createExecutable(directory, "dk-player")

  assert.deepEqual(
    resolvePlayerLaunch({}, { PATH: directory, DISPLAY: ":0" }, "linux", false),
    { command: player, args: [] },
  )
})

test("starts the Electron Player from a local CLI session using xinit", (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dk-player-cli-"))
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const player = createExecutable(directory, "dk-player")
  const xinit = createExecutable(directory, "xinit")

  assert.deepEqual(
    resolvePlayerLaunch(
      {},
      { PATH: directory, TTY: "/dev/tty2" },
      "linux",
      true,
    ),
    {
      command: xinit,
      args: [player, "--", ":0", "vt2", "-keeptty", "-nolisten", "tcp"],
    },
  )
})

test("requires a local TTY and xinit when no Linux display session exists", (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dk-player-cli-"))
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  createExecutable(directory, "dk-player")
  const xinit = createExecutable(directory, "xinit")

  assert.throws(
    () =>
      resolvePlayerLaunch(
        {},
        { PATH: directory, TTY: "/dev/pts/2" },
        "linux",
        false,
      ),
    /local TTY session/,
  )

  fs.rmSync(xinit)
  assert.throws(
    () =>
      resolvePlayerLaunch(
        {},
        { PATH: directory },
        "linux",
        true,
      ),
    /xinit was not found/,
  )
})

test("parses cross-platform server terminal options", () => {
  assert.deepEqual(
    parseOptions([
      "--terminal",
      "--host",
      "127.0.0.1",
      "--port",
      "4800",
      "--data-dir",
      "var/dk-data",
      "--log-level",
      "debug",
      "--no-color",
    ]),
    {
      debug: false,
      terminal: true,
      host: "127.0.0.1",
      port: 4800,
      dataDir: require("node:path").resolve("var/dk-data"),
      logLevel: "debug",
      color: false,
    },
  )
  assert.throws(() => parseOptions(["--port", "0"]), /between 1 and 65535/)
  assert.throws(() => parseOptions(["--log-level", "verbose"]), /--log-level/)
  assert.equal(monitorUrl("0.0.0.0", 4800), "http://127.0.0.1:4800/api/monitoring")
  assert.equal(monitorUrl("::1", 4800), "http://[::1]:4800/api/monitoring")
  assert.equal(monitorUrl("updates.example.test", 4800), "http://127.0.0.1:4800/api/monitoring")
})

test("rejects explicit terminal dashboard mode when stdin is not a TTY", () => {
  const result = spawnSync(
    process.execPath,
    [path.resolve(__dirname, "../../../scripts/digital-kiosk.cjs"), "server", "start", "--terminal"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  )
  assert.equal(result.status, 1)
  assert.match(result.stderr, /--terminal requires an interactive terminal/)
})

test("rejects non-HTTP Player URLs", () => {
  assert.throws(
    () => normalizePlayerUrl("file:///tmp/player"),
    /must use HTTP or HTTPS/,
  )
})

test("rejects malformed URLs and unsupported ports", () => {
  assert.throws(() => normalizePlayerUrl("https://"), /valid HTTP\(S\) URL/)
  assert.throws(
    () => normalizePlayerUrl("kiosk.example:70000"),
    /valid HTTP\(S\) URL/,
  )
})
