import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  LoaderCircle,
  Maximize2,
  Minimize2,
  RefreshCw,
  Search,
  Square,
  Terminal,
  X,
} from "lucide-react"
import { ConnectedClients, type ConnectedClientItem } from "./components/ConnectedClients"
import { ControlPanel } from "./components/ControlPanel"
import { LanguageSelector } from "./components/LanguageSelector"
import { LogOverlay } from "./components/LogOverlay"
import { LogViewer } from "./components/LogViewer"
import { ServerStatus } from "./components/ServerStatus"
import { LocaleProvider, useLocale } from "../../../../localization/react"

type UiLogType = "debug" | "info" | "warning" | "error" | "critical" | "success"
type MonitorStatus = "running" | "stopped" | "crashed" | "starting"

interface MonitorLogRecord {
  timestamp?: string
  level?: string
  source?: string
  location?: string
  message?: string
  details?: Record<string, unknown>
}

interface UiLog {
  time: string
  type: UiLogType
  source: string
  message: string
  details?: Record<string, unknown>
}

interface DesktopMonitorState {
  status?: string
  startedAt?: string | null
  platform?: string
  config?: {
    adminUrl?: string
    titleBarMode?: "custom" | "system"
  }
}

interface FleetResponse {
  online: number
  degraded: number
  offline: number
  pending: number
  total: number
}

interface ConnectedClientRecord {
  id: string
  name: string
  lastHeartbeatAt: string | null
  platform: string | null
}

interface ConnectedClientsResponse {
  records: ConnectedClientRecord[]
}

interface SystemUsageResponse {
  process?: {
    rssBytes?: number
    uptimeSeconds?: number
  }
  host?: {
    cpuCount?: number
    loadAverage?: number[]
    totalMemoryBytes?: number
  }
  measuredAt?: string
}

interface DesktopMonitoringResult {
  status: number
  body: unknown
}

interface DesktopMonitoringResponse {
  fleet: DesktopMonitoringResult
  connectedClients: DesktopMonitoringResult
  systemUsage: DesktopMonitoringResult
}

interface UpdateStatus {
  supported: boolean
  platform: string
  currentVersion: string
  status: string
  availableVersion: string | null
  progress: number | null
  error: string | null
  rollbackAvailable: boolean
  operation: "update" | "rollback" | null
  message: string
}

interface RollbackVersion {
  version: string
  tag: string
  publishedAt: string | null
  url: string
}

interface DesktopApi {
  getState: () => Promise<DesktopMonitorState>
  getUpdateStatus: () => Promise<UpdateStatus | null>
  checkForUpdate: () => Promise<UpdateStatus>
  downloadUpdate: () => Promise<UpdateStatus>
  listRollbackVersions: () => Promise<RollbackVersion[]>
  rollbackToVersion: (version: string) => Promise<UpdateStatus>
  installUpdate: () => UpdateStatus
  onUpdateStatusChanged: (callback: (payload: UpdateStatus) => void) => () => void
  getLogs: () => Promise<{ lines?: MonitorLogRecord[] }>
  getMonitoring: () => Promise<DesktopMonitoringResponse>
  startServer: () => Promise<unknown>
  stopServer: () => Promise<unknown>
  restartServer: () => Promise<unknown>
  openAdmin: () => Promise<unknown>
  minimizeWindow: () => Promise<boolean>
  toggleMaximizeWindow: () => Promise<{ ok: boolean; isMaximized: boolean }>
  closeWindow: () => Promise<boolean>
  quitApp: () => Promise<boolean>
  onStateChanged: (callback: (payload: DesktopMonitorState) => void) => () => void
}

declare global {
  interface Window {
    desktopApi?: DesktopApi
  }
}

function toUiLogType(level: string | undefined): UiLogType {
  if (level === "critical" || level === "fatal") return "critical"
  if (level === "debug" || level === "trace") return "debug"
  if (level === "error") return "error"
  if (level === "warning" || level === "warn") return "warning"
  if (level === "success") return "success"
  return "info"
}

function formatLogTime(value: string | undefined, locale: string): string {
  const date = value ? new Date(value) : new Date()
  if (Number.isNaN(date.getTime())) return "00:00:00 00/00/0000"
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(date)
}

function normalizeStatus(value: string | undefined): MonitorStatus {
  if (value === "running" || value === "stopped" || value === "crashed" || value === "starting") {
    return value
  }
  return "stopped"
}

function formatUptime(startedAt: string | null | undefined): string {
  if (!startedAt) return "—"
  const startMs = Date.parse(startedAt)
  if (Number.isNaN(startMs)) return "—"
  const diffSec = Math.max(0, Math.floor((Date.now() - startMs) / 1000))
  const hours = Math.floor(diffSec / 3600)
  const minutes = Math.floor((diffSec % 3600) / 60)
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`
}

function redactServerAddress(value: string, adminUrl: string | undefined): string {
  let result = value
  if (adminUrl) {
    result = result.split(adminUrl).join("[adresse locale masquée]")
    try {
      const hostname = new URL(adminUrl).hostname
      if (hostname) result = result.split(hostname).join("[hôte masqué]")
    } catch {
      // An invalid URL is never rendered; leave unrelated log text intact.
    }
  }
  return result
    .replace(/https?:\/\/[^\s<>"']+/gi, "[URL masquée]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[adresse IP masquée]")
}

function redactLogDetails(
  details: Record<string, unknown> | undefined,
  adminUrl: string | undefined,
): Record<string, unknown> | undefined {
  if (!details) return undefined
  const redactValue = (value: unknown): unknown => {
    if (typeof value === "string") return redactServerAddress(value, adminUrl)
    if (Array.isArray(value)) return value.map(redactValue)
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(
          ([key, nestedValue]) => [key, redactValue(nestedValue)] as const,
        ),
      )
    }
    return value
  }
  return Object.fromEntries(
    Object.entries(details).map(([key, value]) => [key, redactValue(value)] as const),
  )
}

const electronMessageKeys = [
  "appLabel", "title", "subtitle", "service", "update", "logs", "devices",
  "serviceState", "lastUpdated", "notUpdated", "refresh", "checking",
  "checkUpdate", "downloadUpdate", "installUpdate", "currentVersion",
  "updateUnsupported", "updateError", "releaseHistory", "listRollbackVersions",
  "prepareRollback", "rollbackDownload", "rollbackInstall", "rollbackEmpty",
  "rollbackVersion", "progress", "entries", "search", "allLevels", "allSources",
  "export", "autoScroll", "emptyLogs", "emptyFilter", "noMonitoring",
  "monitoringUnavailable", "online", "degraded", "offline", "pending", "total",
  "lastSignal", "platform", "connectedAt", "unknownPlatform", "memory", "cpuLoad",
  "uptime", "networkUnavailable", "logsNotLive", "noServer", "footer", "window",
  "minimize", "maximize", "restore", "close", "terminal", "administration",
  "refreshDeviceData", "startServiceDevices", "status",
  "unableToReadLogs", "cores", "running", "stopped", "crashed", "starting",
  "currentSession", "shown", "rollbackHelp", "chooseLanguage",
] as const
type ElectronMessageKey = typeof electronMessageKeys[number]

function AppContent() {
  const brandIconCandidates = useMemo(() => window.location.protocol === "file:"
    ? [
        new URL("./kiosk-icon.svg", window.location.href).toString(),
        new URL("./kiosk-icon.png", window.location.href).toString(),
      ]
    : ["/kiosk-icon.svg", "/kiosk-icon.png"], [])
  const [brandIconIndex, setBrandIconIndex] = useState(0)
  const brandIconSrc = brandIconCandidates[Math.min(brandIconIndex, brandIconCandidates.length - 1)]
  const handleBrandIconError = () => {
    setBrandIconIndex((previous) => Math.min(previous + 1, brandIconCandidates.length - 1))
  }
  const [serverStatus, setServerStatus] = useState<MonitorStatus>("starting")
  const [monitorState, setMonitorState] = useState<DesktopMonitorState | null>(null)
  const [logs, setLogs] = useState<UiLog[]>([])
  const [logsReadAt, setLogsReadAt] = useState<Date | null>(null)
  const [fleet, setFleet] = useState<FleetResponse | null>(null)
  const [connectedClients, setConnectedClients] = useState<ConnectedClientItem[]>([])
  const [monitoringError, setMonitoringError] = useState<"unavailable" | null>(null)
  const [usage, setUsage] = useState<SystemUsageResponse | null>(null)
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null)
  const [updateError, setUpdateError] = useState<string | null>(null)
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false)
  const [isDownloadingUpdate, setIsDownloadingUpdate] = useState(false)
  const [rollbackVersions, setRollbackVersions] = useState<RollbackVersion[]>([])
  const [selectedRollbackVersion, setSelectedRollbackVersion] = useState("")
  const [loadingRollbackVersions, setLoadingRollbackVersions] = useState(false)
  const { locale, setLocale, t: translate } = useLocale()
  const language = locale === "fr-FR" ? "fr" : "en"
  const [isLogOverlayOpen, setIsLogOverlayOpen] = useState(false)
  const [isWindowMaximized, setIsWindowMaximized] = useState(false)
  const [logSearch, setLogSearch] = useState("")
  const [logLevel, setLogLevel] = useState("all")
  const [logSource, setLogSource] = useState("all")
  const [autoScroll, setAutoScroll] = useState(true)
  const t = useMemo(
    () =>
      Object.fromEntries(
        electronMessageKeys.map((key) => [
          key,
          translate(`electron.${key}`),
        ]),
      ) as Record<ElectronMessageKey, string>,
    [translate],
  )

  const titleBarMode = monitorState?.config?.titleBarMode === "system" ? "system" : "custom"
  const isMacOS =
    monitorState?.platform === "darwin" ||
    window.navigator.platform.toLowerCase().includes("mac")
  const showCustomTitleBar = titleBarMode === "custom" && !isMacOS
  const adminUrl = monitorState?.config?.adminUrl

  const refreshLogs = useCallback(async () => {
    const desktopApi = window.desktopApi
    if (!desktopApi) return
    try {
      const payload = await desktopApi.getLogs()
      const normalized = Array.isArray(payload?.lines)
        ? payload.lines.slice(-250).map((entry) => ({
            time: formatLogTime(entry.timestamp, locale),
            type: toUiLogType(entry.level),
            source: redactServerAddress(entry.source || entry.location || "server", adminUrl),
            message: redactServerAddress(entry.message || "", adminUrl),
            details: redactLogDetails(entry.details, adminUrl),
          }))
        : []
      setLogs(normalized)
      setLogsReadAt(new Date())
    } catch {
      setLogs((previous) =>
        previous.length
          ? previous
          : [{
              time: formatLogTime(undefined, locale),
              type: "warning",
              source: "monitor",
              message: t.unableToReadLogs,
            }],
      )
    }
  }, [adminUrl, locale, t.unableToReadLogs])

  useEffect(() => {
    const desktopApi = window.desktopApi
    if (!desktopApi) {
      setServerStatus("stopped")
      return
    }

    let active = true
    let refreshingState = false
    const refreshState = async () => {
      if (refreshingState) return
      refreshingState = true
      try {
        const snapshot = await desktopApi.getState()
        if (!active) return
        setMonitorState(snapshot)
        setServerStatus(normalizeStatus(snapshot?.status))
      } catch {
        if (active) setServerStatus("crashed")
      } finally {
        refreshingState = false
      }
    }

    void refreshState()
    void refreshLogs()
    const stateRefreshTimer = setInterval(() => {
      void refreshState()
    }, 1_000)
    const dispose = desktopApi.onStateChanged((payload) => {
      if (!active) return
      setMonitorState(payload)
      setServerStatus(normalizeStatus(payload?.status))
      void refreshLogs()
    })

    return () => {
      active = false
      clearInterval(stateRefreshTimer)
      dispose?.()
    }
  }, [refreshLogs])

  useEffect(() => {
    if (serverStatus !== "running" || !adminUrl) {
      setFleet(null)
      setConnectedClients([])
      setUsage(null)
      setMonitoringError(null)
      return
    }
    let active = true
    const refreshMonitoring = async () => {
      try {
        const desktopApi = window.desktopApi
        if (!desktopApi) {
          setMonitoringError("unavailable")
          return
        }
        const { fleet: fleetResponse, connectedClients: clientsResponse, systemUsage: usageResponse } =
          await desktopApi.getMonitoring()
        if (!active) return
        if ([fleetResponse, clientsResponse, usageResponse].some((response) => response.status === 401 || response.status === 403)) {
          setMonitoringError("unavailable")
          return
        }

        let receivedData = false
        if (fleetResponse.status >= 200 && fleetResponse.status < 300) {
          const value = fleetResponse.body as Partial<FleetResponse>
          if (!active) return
          if (
            Number.isFinite(value.online) &&
            Number.isFinite(value.degraded) &&
            Number.isFinite(value.offline) &&
            Number.isFinite(value.pending) &&
            Number.isFinite(value.total)
          ) {
            setFleet(value as FleetResponse)
            receivedData = true
          }
        }
        if (clientsResponse.status >= 200 && clientsResponse.status < 300) {
          const value = clientsResponse.body as Partial<ConnectedClientsResponse>
          if (!active) return
          const records = Array.isArray(value.records) ? value.records : []
          setConnectedClients(records.map((item) => ({
            id: String(item.id),
            name: String(item.name),
            lastHeartbeatAt: item.lastHeartbeatAt ? String(item.lastHeartbeatAt) : null,
            platform: item.platform ? String(item.platform) : null,
          })))
          receivedData = true
        }
        if (usageResponse.status >= 200 && usageResponse.status < 300) {
          const value = usageResponse.body as SystemUsageResponse
          if (!active) return
          setUsage(value)
          receivedData = true
        }
        setMonitoringError(receivedData ? null : "unavailable")
      } catch {
        if (active) setMonitoringError("unavailable")
      }
    }

    void refreshMonitoring()
    const timer = window.setInterval(() => void refreshMonitoring(), 8000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [adminUrl, serverStatus, monitoringError])

  const checkForUpdate = useCallback(async () => {
    const desktopApi = window.desktopApi
    if (!desktopApi || isCheckingUpdate) return
    setIsCheckingUpdate(true)
    setUpdateError(null)
    try {
      setUpdateStatus(await desktopApi.checkForUpdate())
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : t.updateError)
    } finally {
      setIsCheckingUpdate(false)
    }
  }, [isCheckingUpdate, t.updateError])

  const downloadUpdate = useCallback(async () => {
    const desktopApi = window.desktopApi
    if (!desktopApi || isDownloadingUpdate) return
    setIsDownloadingUpdate(true)
    setUpdateError(null)
    try {
      setUpdateStatus(await desktopApi.downloadUpdate())
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : t.updateError)
    } finally {
      setIsDownloadingUpdate(false)
    }
  }, [isDownloadingUpdate, t.updateError])

  const installUpdate = useCallback(() => {
    if (!window.desktopApi || updateStatus?.status !== "downloaded") return
    const message = translate("electron.installConfirm", {
      version: updateStatus.availableVersion,
    })
    if (!window.confirm(message)) return
    try {
      setUpdateStatus(window.desktopApi.installUpdate())
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : t.updateError)
    }
  }, [t.updateError, translate, updateStatus])

  const loadRollbackVersions = useCallback(async () => {
    const desktopApi = window.desktopApi
    if (!desktopApi || loadingRollbackVersions) return
    setLoadingRollbackVersions(true)
    setUpdateError(null)
    try {
      const versions = await desktopApi.listRollbackVersions()
      setRollbackVersions(versions)
      setSelectedRollbackVersion((current) =>
        versions.some((item) => item.version === current)
          ? current
          : versions[0]?.version || "",
      )
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : t.updateError)
    } finally {
      setLoadingRollbackVersions(false)
    }
  }, [loadingRollbackVersions, t.updateError])

  const prepareRollback = useCallback(async () => {
    if (!window.desktopApi || !selectedRollbackVersion) return
    const message = translate("electron.rollbackConfirm", {
      version: selectedRollbackVersion,
    })
    if (!window.confirm(message)) return
    setIsCheckingUpdate(true)
    setUpdateError(null)
    try {
      setUpdateStatus(
        await window.desktopApi.rollbackToVersion(selectedRollbackVersion),
      )
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : t.updateError)
    } finally {
      setIsCheckingUpdate(false)
    }
  }, [selectedRollbackVersion, t.updateError, translate])

  useEffect(() => {
    const desktopApi = window.desktopApi
    if (!desktopApi) return
    let active = true
    const unsubscribe = desktopApi.onUpdateStatusChanged((status) => {
      if (active) {
        setUpdateStatus(status)
        setUpdateError(status.error)
      }
    })
    void desktopApi.getUpdateStatus()
      .then((status) => {
        if (active && status) {
          setUpdateStatus(status)
          setUpdateError(status.error)
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setUpdateError(error instanceof Error ? error.message : t.updateError)
        }
      })
    return () => {
      active = false
      unsubscribe()
    }
  }, [t.updateError])

  const handleStart = async () => { await window.desktopApi?.startServer() }
  const handleStop = async () => { await window.desktopApi?.stopServer() }
  const handleRestart = async () => { await window.desktopApi?.restartServer() }
  const handleOpenAdmin = async () => { await window.desktopApi?.openAdmin() }
  const handleShutdown = async () => { await window.desktopApi?.quitApp() }
  const handleMinimize = async () => { await window.desktopApi?.minimizeWindow() }
  const handleToggleMaximize = async () => {
    const result = await window.desktopApi?.toggleMaximizeWindow()
    if (result) setIsWindowMaximized(result.isMaximized)
  }
  const handleClose = async () => { await window.desktopApi?.closeWindow() }

  const sources = useMemo(
    () => [...new Set(logs.map((log) => log.source).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [logs],
  )
  const filteredLogs = useMemo(() => {
    const query = logSearch.trim().toLocaleLowerCase()
    return logs.filter((log) =>
      (logLevel === "all" || log.type === logLevel) &&
      (logSource === "all" || log.source === logSource) &&
      (!query || `${log.time} ${log.source} ${log.message} ${JSON.stringify(log.details || {})}`.toLocaleLowerCase().includes(query)),
    )
  }, [logs, logLevel, logSearch, logSource])

  const exportLogs = () => {
    const content = filteredLogs.map((log) => {
      const level = ({ info: "INFO", success: "INFO", warning: "WARN", error: "ERR", critical: "CRIT", debug: "DEBUG" })[log.type]
      const details = log.details && Object.keys(log.details).length > 0
        ? `\n${JSON.stringify(log.details, null, 2)}`
        : ""
      return `${log.time} [${level}] [${log.source}] ${log.message}${details}`
    }).join("\n")
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `digital-kiosk-journaux-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`
    link.click()
    URL.revokeObjectURL(url)
  }

  const platformLabel = monitorState?.platform === "darwin"
    ? "macOS"
    : monitorState?.platform === "win32"
      ? "Windows"
      : monitorState?.platform === "linux"
        ? "Linux"
        : null
  const memoryPercent = usage?.process?.rssBytes && usage.host?.totalMemoryBytes
    ? usage.process.rssBytes / usage.host.totalMemoryBytes * 100
    : undefined
  const loadAverage = usage?.host?.loadAverage?.[0]
  const cpuCount = usage?.host?.cpuCount
  const systemLoad = Number.isFinite(loadAverage) && Number.isFinite(cpuCount) && cpuCount
    ? `${loadAverage!.toFixed(2)} / ${cpuCount} ${t.cores}`
    : undefined
  const logsReadLabel = logsReadAt
    ? logsReadAt.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : t.notUpdated
  const statusLabels: Record<MonitorStatus, string> = {
    running: t.running,
    stopped: t.stopped,
    crashed: t.crashed,
    starting: t.starting,
  }

  return (
    <div className="min-h-full bg-[#081426] text-slate-100">
      <div className="flex min-h-full w-full flex-col">
        {showCustomTitleBar && (
          <div className="window-titlebar flex h-10 w-full shrink-0 items-center border-b border-[#263b55] bg-[#07101d] px-3 shadow-md">
            <div className="window-no-drag flex h-full shrink-0 items-center gap-2 truncate pr-3 text-xs font-medium tracking-wide text-slate-400">
              <img src={brandIconSrc} alt="" className="size-4 shrink-0 object-contain" draggable={false} onError={handleBrandIconError} />
              <span>Digital Kiosk</span>
            </div>
            <div className="window-titlebar-drag-region h-full min-w-0 flex-1" aria-hidden="true" />
            <div className="window-no-drag flex h-full shrink-0 items-center gap-1">
              <button type="button" aria-label={`${t.window}: ${t.minimize}`} title={`${t.window}: ${t.minimize}`} onClick={handleMinimize} className="rounded px-2.5 text-slate-300 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"><Minimize2 aria-hidden="true" className="size-4" /></button>
              <button type="button" aria-label={`${t.window}: ${isWindowMaximized ? t.restore : t.maximize}`} title={`${t.window}: ${isWindowMaximized ? t.restore : t.maximize}`} onClick={handleToggleMaximize} className="rounded px-2.5 text-slate-300 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">{isWindowMaximized ? <Square aria-hidden="true" className="size-4" /> : <Maximize2 aria-hidden="true" className="size-4" />}</button>
              <button type="button" aria-label={`${t.window}: ${t.close}`} title={`${t.window}: ${t.close}`} onClick={handleClose} className="rounded px-2.5 text-rose-300 hover:bg-rose-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><X aria-hidden="true" className="size-4" /></button>
            </div>
          </div>
        )}

        <div className="mx-auto flex min-h-0 w-full max-w-[1680px] flex-1 flex-col">
        <main className="flex-1 px-4 py-3 sm:px-6 sm:py-3 xl:px-8">
          <header className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-[#263b55] pb-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-[#2a4665] bg-[#14283f]">
                <img src={brandIconSrc} alt="" className="size-7 object-contain" draggable={false} onError={handleBrandIconError} />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-300">{t.appLabel}</p>
                <h1 className="truncate text-lg font-semibold tracking-tight text-slate-100">Digital Kiosk</h1>
              </div>
            </div>
            <div className="window-no-drag flex flex-wrap items-center gap-2">
              <span className="hidden items-center gap-2 rounded-md border border-[#263b55] bg-[#102137] px-2.5 py-2 text-xs text-slate-300 sm:inline-flex">
                <span className={`size-2 rounded-full ${serverStatus === "running" ? "bg-emerald-400" : serverStatus === "crashed" ? "bg-rose-400" : "bg-slate-500"}`} />
                {statusLabels[serverStatus]}
              </span>
              <button type="button" onClick={() => setIsLogOverlayOpen(true)} aria-label={t.terminal} className="inline-flex min-h-9 items-center gap-2 rounded-md border border-[#263b55] bg-[#102137] px-3 text-sm font-medium text-slate-200 hover:bg-[#172c44] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">
                <Terminal aria-hidden="true" className="size-4 text-cyan-300" />
                <span className="hidden sm:inline">{t.terminal}</span>
              </button>
              <LanguageSelector
                language={language}
                onLanguageChange={(value) =>
                  setLocale(value === "fr" ? "fr-FR" : "en-US")
                }
              />
            </div>
          </header>

          <section className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-slate-100 sm:text-2xl">{t.title}</h2>
              <p className="mt-1 text-xs text-slate-400 sm:text-sm">{t.subtitle}</p>
            </div>
            <p className="font-mono text-[11px] tabular-nums text-slate-400">
              {t.lastUpdated}: <span className="text-slate-300">{logsReadLabel}</span>
            </p>
          </section>

          <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.8fr)_minmax(290px,1fr)]">
            <section aria-labelledby="service-heading" className="min-w-0 rounded-xl border border-[#263b55] bg-[#12243a] p-3 sm:p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h3 id="service-heading" className="flex items-center gap-2 text-base font-semibold text-slate-100">
                  <Activity aria-hidden="true" className="size-4 text-[#62d2c5]" />
                  {t.service}
                </h3>
                <span className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
                  serverStatus === "running"
                    ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-200"
                    : serverStatus === "crashed"
                      ? "border-rose-400/25 bg-rose-400/10 text-rose-200"
                      : serverStatus === "starting"
                        ? "border-amber-300/20 bg-amber-300/10 text-amber-100"
                        : "border-slate-600 bg-slate-800/70 text-slate-300"
                }`}>
                  {serverStatus === "running" ? <CheckCircle2 className="size-3.5" /> : serverStatus === "crashed" ? <AlertCircle className="size-3.5" /> : serverStatus === "starting" ? <LoaderCircle className="size-3.5 animate-spin" /> : <span className="size-1.5 rounded-full bg-slate-400" />}
                  {statusLabels[serverStatus]}
                </span>
              </div>

              <ServerStatus
                status={serverStatus}
                language={language}
                uptimeLabel={serverStatus === "running" ? formatUptime(monitorState?.startedAt) : "—"}
                memoryPercent={serverStatus === "running" ? memoryPercent : undefined}
                systemLoad={serverStatus === "running" ? systemLoad : undefined}
                activeConnections={serverStatus === "running" ? fleet?.online : undefined}
              />
              {serverStatus === "running" && (
                <p className="mt-2 text-[10px] text-slate-500">{t.networkUnavailable}</p>
              )}

              <div className="mt-3 border-t border-[#263b55] pt-3">
                <ControlPanel
                  serverStatus={serverStatus}
                  adminAvailable={Boolean(adminUrl)}
                  onStart={handleStart}
                  onStop={handleStop}
                  onRestart={handleRestart}
                  onOpenAdmin={handleOpenAdmin}
                  onShutdown={handleShutdown}
                  language={language}
                />
              </div>
            </section>

            <section aria-labelledby="update-heading" className="flex min-w-0 flex-col rounded-xl border border-[#263b55] bg-[#12243a] p-3 sm:p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 id="update-heading" className="text-base font-semibold text-slate-100">{t.update}</h3>
                <span className="text-right text-xs font-medium text-slate-400">
                  {t.currentVersion}: {updateStatus?.currentVersion || "—"}
                </span>
              </div>
              {updateError ? (
                <div role="alert" className="mb-3 flex items-start gap-2 rounded-md border border-rose-400/25 bg-rose-950/30 p-3 text-sm text-rose-100">
                  <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  <span>{updateError}</span>
                </div>
              ) : null}
              <div
                role="status"
                className={`mb-3 flex items-start gap-2 rounded-md border p-3 text-sm ${
                  updateStatus?.status === "error"
                    ? "border-rose-400/25 bg-rose-950/30 text-rose-100"
                    : updateStatus?.status === "available" || updateStatus?.status === "downloaded"
                      ? "border-emerald-400/20 bg-emerald-400/5 text-emerald-100"
                      : "border-[#263b55] bg-[#0d1b2c] text-slate-300"
                }`}
              >
                {updateStatus?.status === "error"
                  ? <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  : updateStatus?.status === "available" || updateStatus?.status === "downloaded"
                    ? <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    : <RefreshCw aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
                <span>{updateStatus?.message || t.notUpdated}</span>
              </div>
              {updateStatus?.status === "downloading" && updateStatus.progress !== null ? (
                <div className="mb-3">
                  <div className="mb-1 flex justify-between text-xs text-slate-400">
                    <span>{t.progress}</span>
                    <span>{updateStatus.progress}%</span>
                  </div>
                  <progress
                    className="h-2 w-full accent-cyan-300"
                    max={100}
                    value={updateStatus.progress}
                    aria-label={`${t.progress}: ${updateStatus.progress}%`}
                  />
                </div>
              ) : null}
              {!updateStatus?.supported ? (
                <p className="mb-3 text-xs leading-5 text-slate-400">
                  {updateStatus?.message || t.updateUnsupported}
                </p>
              ) : null}
              <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-[#263b55] pt-3">
                <button
                  type="button"
                  onClick={() => void checkForUpdate()}
                  disabled={!updateStatus?.supported || isCheckingUpdate || isDownloadingUpdate}
                  className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[#2a5965] bg-[#173a49] px-3 text-sm font-semibold text-[#a9eee4] transition-colors hover:bg-[#1c4a58] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isCheckingUpdate ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <RefreshCw aria-hidden="true" className="size-4" />}
                  {isCheckingUpdate ? t.checking : t.checkUpdate}
                </button>
                {updateStatus?.status === "available" ? (
                  <button
                    type="button"
                    onClick={() => void downloadUpdate()}
                    disabled={isDownloadingUpdate}
                    className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[#263b55] bg-[#102137] px-3 text-sm font-semibold text-slate-200 transition-colors hover:bg-[#172c44] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isDownloadingUpdate ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <Download aria-hidden="true" className="size-4" />}
                    {updateStatus.operation === "rollback" ? t.rollbackDownload : t.downloadUpdate}
                  </button>
                ) : null}
                {updateStatus?.status === "downloaded" ? (
                  <button
                    type="button"
                    onClick={installUpdate}
                    className="inline-flex min-h-11 items-center gap-2 rounded-md border border-emerald-400/30 bg-emerald-400/10 px-3 text-sm font-semibold text-emerald-100 transition-colors hover:bg-emerald-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                  >
                    <Download aria-hidden="true" className="size-4" />
                    {updateStatus.operation === "rollback" ? t.rollbackInstall : t.installUpdate}
                  </button>
                ) : null}
                <a
                  href="https://github.com/Stravaxx/Digital-Kiosk/releases"
                  target="_blank"
                  rel="noreferrer noopener"
                  className="ml-auto text-xs font-medium text-cyan-200 underline-offset-4 hover:underline"
                >
                  {t.releaseHistory}
                </a>
              </div>
              {updateStatus?.supported ? (
                <div className="mt-3 grid gap-2 border-t border-[#263b55] pt-3">
                  <button
                    type="button"
                    onClick={() => void loadRollbackVersions()}
                    disabled={loadingRollbackVersions || isCheckingUpdate || isDownloadingUpdate}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[#263b55] bg-[#102137] px-3 text-sm font-medium text-slate-200 transition-colors hover:bg-[#172c44] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {loadingRollbackVersions ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <RefreshCw aria-hidden="true" className="size-4" />}
                    {t.listRollbackVersions}
                  </button>
                  {rollbackVersions.length > 0 ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="grid min-w-[160px] flex-1 gap-1 text-xs text-slate-300">
                        {t.rollbackVersion}
                        <select
                          value={selectedRollbackVersion}
                          onChange={(event) => setSelectedRollbackVersion(event.target.value)}
                          disabled={isCheckingUpdate || isDownloadingUpdate}
                          className="min-h-11 rounded-md border border-[#263b55] bg-[#0d1b2c] px-3 text-sm text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                        >
                          {rollbackVersions.map((item) => (
                            <option key={item.tag} value={item.version}>
                              {item.version}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        onClick={() => void prepareRollback()}
                        disabled={!selectedRollbackVersion || isCheckingUpdate || isDownloadingUpdate}
                        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-amber-300/25 bg-amber-300/10 px-3 text-sm font-medium text-amber-100 transition-colors hover:bg-amber-300/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {t.prepareRollback}
                      </button>
                    </div>
                  ) : null}
                  {rollbackVersions.length === 0 && !loadingRollbackVersions ? (
                    <p className="text-xs leading-5 text-slate-500">{t.rollbackEmpty}</p>
                  ) : null}
                </div>
              ) : null}
              <p className="mt-2 text-xs leading-5 text-slate-500">
                {t.rollbackHelp}
              </p>
            </section>
          </div>

          <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(290px,1fr)]">
            <section aria-labelledby="logs-heading" className="flex min-w-0 flex-col rounded-xl border border-[#263b55] bg-[#12243a] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <h3 id="logs-heading" className="text-base font-semibold text-slate-100">{t.logs}</h3>
                  <span className="rounded-full border border-[#2a5965] bg-[#143342] px-2 py-0.5 text-[10px] font-medium text-[#8de2d6]">{logs.length} {t.entries}</span>
                </div>
                <span className="text-[10px] text-slate-500">{t.logsNotLive}</span>
              </div>
              <div className="mb-2 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(140px,1fr)_minmax(105px,auto)_minmax(105px,auto)_auto]">
                <label className="relative min-w-0">
                  <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
                  <input value={logSearch} onChange={(event) => setLogSearch(event.target.value)} placeholder={t.search} className="h-9 w-full min-w-0 rounded-md border border-[#263b55] bg-[#0d1b2c] pl-9 pr-3 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-300/60 focus:outline-none focus:ring-1 focus:ring-cyan-300/40" />
                </label>
                <select aria-label={t.allLevels} value={logLevel} onChange={(event) => setLogLevel(event.target.value)} className="h-9 min-w-0 rounded-md border border-[#263b55] bg-[#0d1b2c] px-2 text-xs text-slate-200 focus:border-cyan-300/60 focus:outline-none">
                  <option value="all">{t.allLevels}</option>
                  {(["info", "warning", "error", "critical", "debug"] as const).map((level) => <option key={level} value={level}>{({ info: "INFO", warning: "WARN", error: "ERR", critical: "CRIT", debug: "DEBUG" })[level]}</option>)}
                </select>
                <select aria-label={t.allSources} value={logSource} onChange={(event) => setLogSource(event.target.value)} className="h-9 min-w-0 rounded-md border border-[#263b55] bg-[#0d1b2c] px-2 text-xs text-slate-200 focus:border-cyan-300/60 focus:outline-none">
                  <option value="all">{t.allSources}</option>
                  {sources.map((source) => <option key={source} value={source}>{source}</option>)}
                </select>
                <button type="button" onClick={exportLogs} disabled={filteredLogs.length === 0} className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-[#263b55] bg-[#102137] px-3 text-xs font-medium text-slate-200 hover:bg-[#172c44] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-45">
                  <Download aria-hidden="true" className="size-3.5 text-cyan-300" />{t.export}
                </button>
              </div>
              {logs.length === 0 ? (
                <p className="rounded-md border border-dashed border-[#344a63] px-3 py-6 text-center text-sm text-slate-400">{window.desktopApi ? t.emptyLogs : t.noServer}</p>
              ) : filteredLogs.length === 0 ? (
                <p className="rounded-md border border-dashed border-[#344a63] px-3 py-10 text-center text-sm text-slate-400">{t.emptyFilter}</p>
              ) : (
                <LogViewer logs={filteredLogs} compact autoScroll={autoScroll} label={t.logs} language={language} />
              )}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#263b55] pt-2 text-[10px] text-slate-500">
                <span>{t.currentSession} · {filteredLogs.length} {t.shown}</span>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={autoScroll} onChange={(event) => setAutoScroll(event.target.checked)} className="accent-cyan-300" />
                  {t.autoScroll}
                </label>
              </div>
            </section>

            <section aria-labelledby="devices-heading" className="min-w-0 overflow-hidden rounded-xl border border-[#263b55] bg-[#12243a]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#263b55] p-3">
                <div>
                  <h3 id="devices-heading" className="text-base font-semibold text-slate-100">{t.devices}</h3>
                  <p className="mt-1 text-[10px] text-slate-500">{t.refreshDeviceData}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs text-cyan-200">
                  <RefreshCw aria-hidden="true" className="size-3.5" />
                  {fleet ? `${fleet.online} ${t.online.toLocaleLowerCase()}` : "—"}
                </span>
              </div>
              {fleet && (
                <div className="grid grid-cols-2 gap-px border-b border-[#263b55] bg-[#263b55] sm:grid-cols-4">
                  {[
                    [t.online, fleet.online, "text-emerald-200"],
                    [t.degraded, fleet.degraded, "text-amber-200"],
                    [t.offline, fleet.offline, "text-rose-200"],
                    [t.pending, fleet.pending, "text-slate-300"],
                  ].map(([label, count, color]) => (
                    <div key={String(label)} className="min-w-0 bg-[#102137] px-3 py-1.5">
                      <p className="truncate text-[10px] text-slate-500">{label}</p>
                      <p className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${color}`}>{count}</p>
                    </div>
                  ))}
                </div>
              )}
              {monitoringError === "unavailable" ? (
                <p role="status" className="m-3 rounded-md border border-rose-400/20 bg-rose-400/5 p-3 text-sm leading-5 text-rose-100">{t.monitoringUnavailable}</p>
              ) : !fleet ? (
                <p role="status" className="m-3 rounded-md border border-dashed border-[#344a63] p-3 text-sm text-slate-400">{serverStatus === "running" ? t.noMonitoring : t.startServiceDevices}</p>
              ) : (
                <>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 bg-[#192f48] px-4 py-2 text-[9px] font-medium uppercase tracking-wide text-slate-400">
                    <span>{t.devices} / {t.lastSignal}</span><span>{t.status}</span>
                  </div>
                  <ConnectedClients language={language} clients={connectedClients} />
                  <div className="border-t border-[#263b55] px-4 py-2 text-[10px] text-slate-500">
                    {connectedClients.length} {t.online.toLocaleLowerCase()} · {fleet.total} {t.total.toLocaleLowerCase()}
                  </div>
                </>
              )}
            </section>
          </div>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#263b55] bg-[#0a1728] px-4 py-2 text-[10px] text-slate-500 sm:px-6">
          <span>{t.footer}{platformLabel ? ` · ${platformLabel}` : ""}</span>
          <span>{monitorState ? statusLabels[serverStatus] : t.notUpdated}</span>
        </footer>
      </div>
      </div>
      <LogOverlay isOpen={isLogOverlayOpen} onClose={() => setIsLogOverlayOpen(false)} logs={logs} language={language} />
    </div>
  )
}

export default function App() {
  return (
    <LocaleProvider app="electron">
      <AppContent />
    </LocaleProvider>
  )
}
