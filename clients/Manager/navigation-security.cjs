const { isIP } = require("node:net")

function parseHttpUrl(value) {
  try {
    const url = new URL(value)
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      return null
    }
    return url
  } catch {
    return null
  }
}

function isLoopbackUrl(value) {
  const url = parseHttpUrl(value)
  if (!url) return false
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase()
  const normalized = hostname.replace(/^::ffff:/, "")
  return (
    hostname === "localhost" ||
    normalized === "::1" ||
    (isIP(normalized) === 4 && normalized.startsWith("127."))
  )
}

function isTrustedNavigation(value, trustedValue) {
  try {
    const target = new URL(value)
    const trusted = new URL(trustedValue)
    if (target.username || target.password) return false
    if (target.protocol === "file:" || trusted.protocol === "file:") {
      return (
        target.protocol === "file:" &&
        trusted.protocol === "file:" &&
        target.pathname === trusted.pathname
      )
    }
    if (target.protocol === "data:" || trusted.protocol === "data:") {
      return target.protocol === "data:" && target.href === trusted.href
    }
    return (
      ["http:", "https:"].includes(target.protocol) &&
      ["http:", "https:"].includes(trusted.protocol) &&
      target.origin === trusted.origin
    )
  } catch {
    return false
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }
    return entities[character]
  })
}

function canExposeBootstrapSecret(input) {
  if (
    !input.isPackaged ||
    !input.sender ||
    input.sender !== input.adminWebContents ||
    !isLoopbackUrl(input.senderUrl) ||
    !isLoopbackUrl(input.adminUrl)
  ) {
    return false
  }
  const sender = parseHttpUrl(input.senderUrl)
  const admin = parseHttpUrl(input.adminUrl)
  return Boolean(sender && admin && sender.origin === admin.origin)
}

function installNavigationGuards(window, trustedUrl, options) {
  const { openExternal, reportOpenExternalError } = options
  const webContents = window.webContents
  let currentTrustedUrl = trustedUrl

  function openSafeExternal(value) {
    const url = parseHttpUrl(value)
    if (!url || isTrustedNavigation(url.href, currentTrustedUrl)) return
    Promise.resolve()
      .then(() => openExternal(url.href))
      .catch(() => reportOpenExternalError())
  }

  webContents.setWindowOpenHandler(({ url }) => {
    openSafeExternal(url)
    return { action: "deny" }
  })

  const denyUntrustedNavigation = (event, url) => {
    if (isTrustedNavigation(url, currentTrustedUrl)) return
    event.preventDefault()
    openSafeExternal(url)
  }

  webContents.on("will-navigate", denyUntrustedNavigation)
  webContents.on("will-redirect", (event, url, _inPlace, isMainFrame) => {
    if (isMainFrame === false) return
    denyUntrustedNavigation(event, url)
  })

  return {
    setTrustedUrl(value) {
      currentTrustedUrl = value
    },
  }
}

module.exports = {
  canExposeBootstrapSecret,
  escapeHtml,
  installNavigationGuards,
  isLoopbackUrl,
  isTrustedNavigation,
}
