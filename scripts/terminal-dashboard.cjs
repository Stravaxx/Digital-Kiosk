function clip(value, width) {
  const text = String(value ?? "").replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
  if (text.length <= width) return text
  return width > 1 ? `${text.slice(0, width - 1)}…` : text.slice(0, width)
}

function formatBytes(value) {
  const bytes = Number(value)
  if (!Number.isFinite(bytes) || bytes < 0) return "n/d"
  const units = ["B", "KB", "MB", "GB", "TB"]
  let amount = bytes
  let unit = 0
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024
    unit += 1
  }
  return `${amount.toFixed(unit ? 1 : 0)} ${units[unit]}`
}

function renderDashboard(state, options = {}) {
  const width = Math.max(48, options.width || 80)
  const height = Math.max(12, options.height || 24)
  const lines = []
  const rule = "─".repeat(width)
  const status = state.online ? "EN LIGNE" : "API EN ATTENTE"
  const processInfo = state.systemUsage?.process
  const hostInfo = state.systemUsage?.host
  const memory = processInfo
    ? `${formatBytes(processInfo.rssBytes)} RSS · ${formatBytes(processInfo.heapUsedBytes)} heap`
    : "mesure en attente"
  const load = hostInfo?.loadAverage?.map((value) => Number(value).toFixed(2)).join(" / ") || "n/d"

  lines.push("Digital Kiosk · Supervision du serveur")
  lines.push(rule)
  lines.push(
    `${status} · ${state.host}:${state.port} · processus ${state.pid || "—"} · mémoire ${memory}`,
  )
  lines.push(
    `Charge CPU ${load} · écrans en ligne ${state.fleet?.online ?? "—"}/${state.fleet?.total ?? "—"} · personnes connectées ${state.users?.length ?? "—"}`,
  )
  if (state.monitoringError) {
    lines.push(`Supervision indisponible: ${clip(state.monitoringError, width - 25)}`)
  }
  lines.push(rule)
  lines.push("PERSONNES ACTIVES (5 MIN)")
  if (state.users?.length) {
    for (const user of state.users.slice(0, 4)) {
      const displayName = user.displayName || user.username
      lines.push(`  ${clip(displayName, width - 4)} · ${clip(user.role || "utilisateur", 20)}`)
    }
  } else {
    lines.push(`  ${state.online ? "Aucune session récemment active" : "En attente de disponibilité de l’API"}`)
  }
  lines.push(rule)
  lines.push("JOURNAL RÉCENT")
  const logLines = Math.max(1, height - lines.length - 2)
  const recentLogs = (state.logs || []).slice(-logLines)
  for (const entry of recentLogs) {
    lines.push(
      `${clip(entry.time, 8)} ${clip(entry.level.toUpperCase(), 8)} ${clip(entry.source, 18)} ${clip(entry.message, width - 38)}`,
    )
  }
  while (lines.length < height - 1) lines.push("")
  lines.push("q quitter · c effacer le journal · Ctrl+C arrêter")
  return `\u001b[?25l\u001b[H\u001b[2J${lines.slice(0, height).map((line) => clip(line, width)).join("\n")}\u001b[?25h`
}

module.exports = { formatBytes, renderDashboard }
