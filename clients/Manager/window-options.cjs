const managerWindowOptions = Object.freeze({
  width: 1280,
  height: 840,
  minWidth: 840,
  minHeight: 520,
  resizable: true,
})

function getWindowFrameOptions(platform, titleBarMode) {
  if (platform === "darwin" || titleBarMode === "system") {
    return {}
  }

  if (platform === "win32" || platform === "linux") {
    return { frame: false }
  }

  return {}
}

module.exports = { getWindowFrameOptions, managerWindowOptions }
