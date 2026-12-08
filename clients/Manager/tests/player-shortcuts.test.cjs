const test = require("node:test")
const assert = require("node:assert/strict")
const { playerShortcuts, playerShortcutHelpText } = require("../player-shortcuts.cjs")

test("Player uses the same shortcut accelerators on Windows and macOS", () => {
  assert.deepEqual(playerShortcuts, {
    quit: "Control+Alt+Q",
    reload: "Control+Alt+R",
    fullscreen: "F11",
  })
})

test("Player displays the native modifier label on macOS", () => {
  assert.match(playerShortcutHelpText("darwin"), /Ctrl\+Option \(Alt\)\+R/)
  assert.match(playerShortcutHelpText("win32"), /Ctrl\+Alt\+R/)
})
