const DEFAULT_PLAYER_WINDOW_BOUNDS = Object.freeze({ width: 1280, height: 800 })

function getPlayerWindowOptions({ kioskMode, launchFullscreen, displayBounds }) {
  const bounds = launchFullscreen
    ? {
        x: displayBounds.x,
        y: displayBounds.y,
        width: displayBounds.width,
        height: displayBounds.height,
      }
    : { ...DEFAULT_PLAYER_WINDOW_BOUNDS }
  if (kioskMode) {
    // Electron's Linux fullscreen window leaves one pixel uncovered at each edge.
    bounds.width += 1
    bounds.height += 1
  }
  return { bounds, frame: !kioskMode }
}

async function startPlayerWindow({
  window,
  config,
  fullscreenBounds,
  resolvePlayerUrl,
  createFallbackPage,
  installNavigationGuards,
  openExternal,
  reportOpenExternalError,
  onError,
}) {
  const startupUrl = createFallbackPage(
    "Démarrage de DK Player",
    "Initialisation du lecteur…",
  )
  let navigationGuard

  try {
    if (config.launchFullscreen) {
      window.setFullScreen(true)
      if (config.kioskMode && fullscreenBounds) window.setBounds(fullscreenBounds)
    }
    window.show()
    await window.loadURL(startupUrl)
    if (window.isDestroyed()) return false

    navigationGuard = installNavigationGuards(window, startupUrl, {
      openExternal,
      reportOpenExternalError,
    })

    const targetUrl = await resolvePlayerUrl(config)
    if (window.isDestroyed()) return false

    navigationGuard.setTrustedUrl(targetUrl)
    await window.loadURL(targetUrl)
    return true
  } catch (error) {
    onError(error)
    if (window.isDestroyed()) return false

    const message = error instanceof Error ? error.message : "Erreur inconnue."
    const fallbackUrl = createFallbackPage("Player indisponible", message)
    navigationGuard?.setTrustedUrl(fallbackUrl)
    try {
      await window.loadURL(fallbackUrl)
    } catch (fallbackError) {
      onError(fallbackError)
    }
    if (!window.isVisible()) window.show()
    return false
  }
}

module.exports = { getPlayerWindowOptions, startPlayerWindow }
