import { useEffect, useRef, useState } from "react"
import QRCode from "qrcode"
import {
  acknowledgeCommand,
  createPairing,
  getLocalStatus,
  heartbeat,
  pairingStatus,
  PairingTicket,
  displayRuntime,
  rotatePlayerToken,
  runtime,
  uploadPlayerLog,
  isPlayerPairingRequired,
  createPlayerRealtimeTicket,
  type PlayerRuntime,
} from "./player-api"
import { clearMediaAssetCache } from "./media-cache"
import {
  clearPlayerRuntimeSnapshot,
  loadPlayerRuntimeSnapshot,
  savePlayerRuntimeSnapshot,
} from "./runtime-cache"
import {
  contentReplacementLayout,
  effectiveDisplayTheme,
  normalizeBroadcastSettings,
  normalizeScreenDisplaySettings,
  type PlayerBroadcastSettings,
  type PlayerDisplaySettings,
} from "./layout-renderer"
import { PlayerContent } from "./player-content"
import { createOfflinePairingTicket, pairingQrPayload } from "./offline-pairing"
import { flushBufferedPlayerLogs, logPlayer } from "./logger"
import { LocaleProvider, useLocale } from "../../../localization/react"
import "./layout-renderer-shared.css"
import "../../../src/components/LayoutRendererPreview.css"
import "../../../src/components/LayoutComposition.css"

function Brand() {
  return (
    <div className="brand">
      <img src="/favicon.svg" alt="" />
      <strong>Digital Kiosk</strong>
    </div>
  )
}

type PairingFailure = {
  code?: string
  status?: number
  retryAfter?: number
}

function pairingErrorMessageKey(error: unknown): string {
  const failure =
    typeof error === "object" && error !== null
      ? (error as PairingFailure)
      : {}
  const { code, status } = failure
  if (code === "ORIGIN_DENIED") return "player.pairingOriginDenied"
  if (code === "PAIR_PROOF_INVALID") return "player.pairingProofInvalid"
  if (status === 429) return "player.pairingRateLimited"
  if (status === 401 || status === 403) return "player.pairingConnectionFailed"
  if (status === undefined || status >= 500) {
    return "player.serverUnavailable"
  }
  return "player.pairingFailed"
}

function isTerminalPairingTicket(
  ticket: PairingTicket | null | undefined,
): ticket is PairingTicket & { state: "rejected" | "revoked" } {
  return ticket?.state === "rejected" || ticket?.state === "revoked"
}

function terminalPairingMessage(ticket: PairingTicket) {
  return ticket.state === "rejected"
    ? "player.pairingRejected"
    : "player.pairingRevoked"
}

function startupRetryDelay(error: unknown, attempt: number): number | null {
  const failure =
    typeof error === "object" && error !== null
      ? (error as PairingFailure)
      : {}
  if (
    failure.status !== undefined &&
    failure.status !== 429 &&
    failure.status < 500
  ) {
    return null
  }
  if (failure.status === 429) {
    return Math.min(
      905_000,
      Math.max(1_000, (failure.retryAfter ?? 900) * 1_000 + 1_000),
    )
  }
  return Math.min(30_000, 1_000 * 2 ** Math.min(attempt, 5))
}

function AppContent() {
  const { locale, setLocale, t } = useLocale()
  const [now, setNow] = useState(() => new Date())
  const [payload, setPayload] = useState<{
    context: unknown
    layout: unknown
    layoutRevision: string | null
    calendarRevision: string | null
    offline: boolean
    playback: PlayerBroadcastSettings
    displaySettings: PlayerDisplaySettings
    contentPublishedAt: string | null
    announcements: unknown[]
    news: unknown[]
  } | null>(null)
  const [loadState, setLoadState] =
    useState<"checking" | "pairing" | "loading" | "ready" | "error">("checking")
  const [ticket, setTicket] = useState<PairingTicket | null>(null)
  const [pairError, setPairError] = useState("")
  const [qr, setQr] = useState("")
  const [expiresIn, setExpiresIn] = useState(0)
  const [displayUrls, setDisplayUrls] = useState<string[]>([])
  const networkDisplay = window.location.pathname === "/display"
  const pairingRequestInFlight = useRef(false)
  const offlinePairingTicket = useRef<PairingTicket | null>(null)
  const pairingRetryCount = useRef(0)
  const pairingRetryTimer = useRef<number | null>(null)
  const startupRetryCount = useRef(0)
  const startupRetryTimer = useRef<number | null>(null)

  useEffect(() => {
    logPlayer("info", "player.lifecycle", "Player renderer initialisé.")
    const handlePageHide = () =>
      logPlayer("info", "player.lifecycle", "Player suspendu ou fermé.")
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    window.addEventListener("pagehide", handlePageHide)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("pagehide", handlePageHide)
    }
  }, [])

  useEffect(
    () => () => {
      if (pairingRetryTimer.current !== null)
        window.clearTimeout(pairingRetryTimer.current)
      if (startupRetryTimer.current !== null)
        window.clearTimeout(startupRetryTimer.current)
    },
    [],
  )

  const loadPlayer = async (): Promise<boolean> => {
    setLoadState("loading")
    try {
      const result = networkDisplay ? await displayRuntime() : await runtime()
      if (!networkDisplay) savePlayerRuntimeSnapshot(result)
      applyRuntime(result)
      startupRetryCount.current = 0
      if (startupRetryTimer.current !== null) {
        window.clearTimeout(startupRetryTimer.current)
        startupRetryTimer.current = null
      }
      setLoadState("ready")
      logPlayer(
        "info",
        "player.playback",
        result.offline
          ? "Lecture du dernier contenu synchronisé hors ligne."
          : "Contenu du Player synchronisé et prêt.",
      )
      return true
    } catch (error) {
      if (networkDisplay) {
        logPlayer(
          "warning",
          "player.network-display",
          "L’affichage réseau n’est plus autorisé ou le serveur est indisponible.",
          error,
        )
        setPayload(null)
        setLoadState("error")
        return false
      }
      if (isPlayerPairingRequired(error)) {
        logPlayer("info", "player.pairing", "Pairing requis pour ce Player.")
        clearPlayerRuntimeSnapshot()
        setPayload(null)
        setLoadState("pairing")
        await startPairing()
        return false
      }
      const failureStatus =
        typeof error === "object" &&
        error !== null &&
        "status" in error &&
        typeof error.status === "number"
          ? error.status
          : undefined
      if (failureStatus === undefined || failureStatus >= 500) {
        const cached = loadPlayerRuntimeSnapshot()
        if (cached) {
          logPlayer(
            "warning",
            "player.playback",
            "Serveur indisponible : restauration de la dernière configuration locale.",
            error,
          )
          applyRuntime(cached)
          setLoadState("ready")
          scheduleStartupRetry(() => void loadPlayer(), error)
          return false
        }
      }
      logPlayer(
        "error",
        "player.startup",
        "Chargement du Player impossible.",
        error,
      )
      setPairError(pairingErrorMessageKey(error))
      setLoadState("error")
      scheduleStartupRetry(() => void loadPlayer(), error)
      return false
    }
  }

  function applyRuntime(result: PlayerRuntime) {
    const contentReplacement = result.bootstrap.contentReplacement
    const layout =
      contentReplacementLayout(contentReplacement, locale) ??
      result.bootstrap.layout ??
      null
    setPayload({
      context: {
        ...result.context,
        screen: result.bootstrap.screen,
        offline: result.offline,
      },
      layout,
      layoutRevision:
        typeof result.bootstrap.layoutRevision === "string"
          ? result.bootstrap.layoutRevision
          : null,
      calendarRevision:
        typeof result.context.calendarRevision === "string"
          ? result.context.calendarRevision
          : null,
      offline: result.offline,
      playback: normalizeBroadcastSettings(result.bootstrap.broadcast),
      displaySettings: normalizeScreenDisplaySettings(
        result.bootstrap.screen,
      ),
      contentPublishedAt:
        typeof contentReplacement === "object" &&
        contentReplacement !== null &&
        "publishedAt" in contentReplacement &&
        typeof contentReplacement.publishedAt === "string"
          ? contentReplacement.publishedAt
          : null,
      announcements: Array.isArray(result.bootstrap.announcements)
        ? result.bootstrap.announcements
        : [],
      news: Array.isArray(result.bootstrap.news)
        ? result.bootstrap.news
        : [],
    })
  }

  useEffect(() => {
    if (loadState !== "ready") return
    let stopped = false
    let socket: WebSocket | null = null
    let retryTimer: number | null = null
    let refreshTimer: number | null = null
    let attempt = 0

    const connect = async () => {
      if (stopped) return
      try {
        const ticket = await createPlayerRealtimeTicket()
        if (stopped) return
        let socketUrl = ticket.webSocketUrl
        if (!socketUrl) {
          const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
          socketUrl = `${protocol}//${window.location.host}/ws/player-sync`
        }
        const url = new URL(socketUrl)
        url.searchParams.set("ticket", ticket.ticket)
        socket = new WebSocket(url.toString())
        socket.addEventListener("message", (event) => {
          try {
            const message = JSON.parse(String(event.data))
            if (message?.type !== "config-invalidate") return
            if (refreshTimer !== null) window.clearTimeout(refreshTimer)
            refreshTimer = window.setTimeout(() => {
              refreshTimer = null
              void loadPlayer()
            }, 100)
          } catch {
            // Ignore malformed realtime messages; heartbeat remains the fallback.
          }
        })
        socket.addEventListener("close", () => {
          if (stopped) return
          attempt += 1
          retryTimer = window.setTimeout(connect, Math.min(10_000, 500 * 2 ** Math.min(attempt, 5)))
        })
        socket.addEventListener("error", () => {
          socket?.close()
        })
        attempt = 0
      } catch (error) {
        if (stopped) return
        attempt += 1
        retryTimer = window.setTimeout(connect, Math.min(10_000, 500 * 2 ** Math.min(attempt, 5)))
      }
    }
    void connect()
    return () => {
      stopped = true
      if (retryTimer !== null) window.clearTimeout(retryTimer)
      if (refreshTimer !== null) window.clearTimeout(refreshTimer)
      socket?.close()
    }
  }, [loadState, networkDisplay])

  const showPairingTicket = async (next: PairingTicket) => {
    if (!next.ticketId || !next.pin || (!next.localOnly && !next.expiresAt))
      throw new Error("Réponse d’association incomplète.")
    setTicket(next)
    if (
      !next.localOnly &&
      (isTerminalPairingTicket(next) ||
        Date.parse(next.expiresAt) <= Date.now())
    ) {
      setQr("")
      return
    }
    setQr(
      await QRCode.toDataURL(pairingQrPayload(next), {
        width: 360,
        margin: 1,
        color: { dark: "#0d1c33", light: "#ffffff" },
      }),
    )
  }

  const ensureOfflinePairingTicket = async () => {
    if (offlinePairingTicket.current) return
    const next = createOfflinePairingTicket()
    offlinePairingTicket.current = next
    try {
      await showPairingTicket(next)
    } catch (error) {
      offlinePairingTicket.current = null
      throw error
    }
  }

  const startPairing = async () => {
    if (pairingRequestInFlight.current) return
    if (pairingRetryTimer.current !== null) {
      window.clearTimeout(pairingRetryTimer.current)
      pairingRetryTimer.current = null
    }
    pairingRequestInFlight.current = true
    if (!offlinePairingTicket.current) {
      setTicket(null)
      setQr("")
    }
    setPairError("")
    setLoadState("pairing")
    logPlayer("info", "player.pairing", "Demande de pairing en cours.")
    try {
      const result = await createPairing()
      if (!result.ticket) throw new Error("Réponse d’association incomplète.")
      offlinePairingTicket.current = null
      await showPairingTicket(result.ticket)
      pairingRetryCount.current = 0
      logPlayer("info", "player.pairing", "PIN et QR de pairing affichés.")
    } catch (error) {
      logPlayer(
        "warning",
        "player.pairing",
        "Impossible de créer la demande de pairing.",
        error,
      )
      setPairError(pairingErrorMessageKey(error))
      if (!offlinePairingTicket.current) {
        try {
          await ensureOfflinePairingTicket()
        } catch (ticketError) {
          logPlayer(
            "error",
            "player.pairing",
            "Impossible de générer un PIN local de liaison.",
            ticketError,
          )
        }
      }
      const status = (error as { status?: number }).status
      if (status === 429 || status === undefined || status >= 500) {
        const retryAfter = (error as { retryAfter?: number }).retryAfter
        const delay =
          status === 429
            ? Math.min(
                905_000,
                Math.max(1_000, (retryAfter ?? 900) * 1_000 + 1_000),
              )
            : Math.min(30_000, 1_000 * 2 ** pairingRetryCount.current)
        pairingRetryCount.current = Math.min(pairingRetryCount.current + 1, 5)
        pairingRetryTimer.current = window.setTimeout(() => {
          pairingRetryTimer.current = null
          void startPairing()
        }, delay)
      }
    } finally {
      pairingRequestInFlight.current = false
    }
  }

  const scheduleStartupRetry = (retry: () => void, error: unknown) => {
    const delay = startupRetryDelay(error, startupRetryCount.current)
    if (delay === null) return
    startupRetryCount.current = Math.min(startupRetryCount.current + 1, 5)
    if (startupRetryTimer.current !== null)
      window.clearTimeout(startupRetryTimer.current)
    startupRetryTimer.current = window.setTimeout(() => {
      startupRetryTimer.current = null
      retry()
    }, delay)
  }

  const initializePlayer = async () => {
    if (networkDisplay) {
      await loadPlayer()
      return
    }
    setLoadState("checking")
    try {
      const status = await getLocalStatus()
      setDisplayUrls(status.displayUrls ?? [])
      if (pairingRetryTimer.current !== null) {
        window.clearTimeout(pairingRetryTimer.current)
        pairingRetryTimer.current = null
      }
      if (startupRetryTimer.current !== null) {
        window.clearTimeout(startupRetryTimer.current)
        startupRetryTimer.current = null
      }
      logPlayer(
        "info",
        "player.startup",
        status.paired
          ? "Credentials locales de pairing détectées."
          : "Aucun pairing actif détecté.",
      )
      if (!status.configured) {
        setPairError(
          status.discovery === "ambiguous"
            ? "player.serverDiscoveryAmbiguous"
            : status.discovery === "secureTransportRequired"
              ? "player.serverHttpsRequired"
              : "",
        )
        setLoadState("pairing")
        if (status.ticket && isTerminalPairingTicket(status.ticket)) {
          offlinePairingTicket.current = null
          await showPairingTicket(status.ticket)
          setPairError(terminalPairingMessage(status.ticket))
        } else if (
          status.ticket &&
          Date.parse(status.ticket.expiresAt) > Date.now()
        ) {
          offlinePairingTicket.current = null
          await showPairingTicket(status.ticket)
        } else {
          await ensureOfflinePairingTicket()
        }
        scheduleStartupRetry(
          () => void initializePlayer(),
          new Error("No unique Digital Kiosk server was discovered."),
        )
      } else {
        startupRetryCount.current = 0
        if (status.paired) {
          offlinePairingTicket.current = null
          setTicket(null)
          setQr("")
          void loadPlayer()
        } else if (isTerminalPairingTicket(status.ticket)) {
          offlinePairingTicket.current = null
          await showPairingTicket(status.ticket)
          setPairError(terminalPairingMessage(status.ticket))
          setLoadState("pairing")
        } else if (status.ticket) {
          offlinePairingTicket.current = null
          void showPairingTicket(status.ticket)
            .then(() => setLoadState("pairing"))
            .catch((error) => {
              setPairError("player.pairingFailed")
              setLoadState("pairing")
              scheduleStartupRetry(() => void initializePlayer(), error)
            })
        } else void startPairing()
      }
    } catch (error) {
      logPlayer(
        "error",
        "player.backend",
        "Backend Lecteur inaccessible au démarrage.",
        error,
      )
      setPairError("player.serverUnavailable")
      setLoadState("pairing")
      try {
        await ensureOfflinePairingTicket()
      } catch (ticketError) {
        logPlayer(
          "error",
          "player.pairing",
          "Impossible de générer un PIN local de liaison.",
          ticketError,
        )
      }
      scheduleStartupRetry(() => void initializePlayer(), error)
    }
  }

  useEffect(() => {
    void initializePlayer()
  }, [])

  useEffect(() => {
    if (!networkDisplay || (loadState !== "ready" && loadState !== "error"))
      return
    const timer = window.setInterval(() => void loadPlayer(), 15_000)
    return () => window.clearInterval(timer)
  }, [networkDisplay, loadState, payload?.contentPublishedAt])

  useEffect(() => {
    if (loadState !== "ready") return
    const flush = () => {
      void flushBufferedPlayerLogs(uploadPlayerLog)
    }
    flush()
    const timer = window.setInterval(flush, 15_000)
    return () => window.clearInterval(timer)
  }, [loadState])

  useEffect(() => {
    if (!ticket || loadState !== "pairing") return
    if (ticket.localOnly) {
      setExpiresIn(0)
      return
    }
    if (isTerminalPairingTicket(ticket)) {
      setExpiresIn(0)
      setPairError(terminalPairingMessage(ticket))
      return
    }
    const updateRemaining = () => {
      const seconds = Math.max(
        0,
        Math.ceil((new Date(ticket.expiresAt).getTime() - Date.now()) / 1000),
      )
      setExpiresIn(seconds)
    }
    updateRemaining()
    const countdown = window.setInterval(updateRemaining, 1000)
    let stopped = false
    let polling = false
    let retryDelay = 2500
    let retryTimer: number | undefined
    const schedulePoll = (delay: number) => {
      retryTimer = window.setTimeout(() => void poll(), delay)
    }
    const poll = async () => {
      if (stopped || polling) return
      polling = true
      try {
        const result = await pairingStatus()
        if (stopped) return
        if (result.paired) {
          setTicket(null)
          setPairError("")
          await loadPlayer()
          return
        }
        if (
          result.ticket?.ticketId === ticket.ticketId &&
          isTerminalPairingTicket(result.ticket)
        ) {
          setTicket(result.ticket)
          setQr("")
          setPairError(terminalPairingMessage(result.ticket))
          logPlayer(
            "warning",
            "player.pairing",
            result.ticket.state === "rejected"
              ? "Le serveur a refusé la demande d’appairage."
              : "Le serveur a révoqué la demande d’appairage.",
          )
          return
        }
        if (result.ticket && result.ticket.ticketId !== ticket.ticketId) {
          setPairError("")
          await showPairingTicket(result.ticket)
          return
        }
        retryDelay = 2500
      } catch (error) {
        if (!stopped) {
          logPlayer(
            "warning",
            "player.pairing",
            "Vérification de l’approbation du Player impossible.",
            error,
          )
          setPairError(pairingErrorMessageKey(error))
        }
        retryDelay = Math.min(30_000, retryDelay * 2)
      } finally {
        polling = false
      }
      if (!stopped) schedulePoll(retryDelay)
    }
    schedulePoll(0)
    return () => {
      stopped = true
      clearInterval(countdown)
      if (retryTimer !== undefined) clearTimeout(retryTimer)
    }
  }, [ticket, loadState])

  useEffect(() => {
    if (loadState !== "ready") return
    const sendHeartbeat = async () => {
      try {
        const result = await heartbeat(
          payload?.layoutRevision ?? null,
          payload?.calendarRevision ?? null,
        )
        const layoutChanged =
          "layoutRevision" in result &&
          (result.layoutRevision ?? null) !== (payload?.layoutRevision ?? null)
        const calendarChanged =
          "calendarRevision" in result &&
          (result.calendarRevision ?? null) !==
            (payload?.calendarRevision ?? null)
        if (layoutChanged || calendarChanged) {
          await loadPlayer()
          return
        }
        if (result.displaySettings) {
          const displaySettings = normalizeScreenDisplaySettings({
            displaySettings: result.displaySettings,
          })
          setPayload((current) =>
            current &&
            (current.displaySettings.lowVision !== displaySettings.lowVision ||
              current.displaySettings.theme !== displaySettings.theme ||
              current.displaySettings.logoBanner !== displaySettings.logoBanner)
              ? { ...current, displaySettings }
              : current,
          )
        }
        if (result.logoBanner) {
          setPayload((current) => {
            if (
              !current ||
              typeof current.context !== "object" ||
              current.context === null
            ) {
              return current
            }
            return {
              ...current,
              context: {
                ...current.context,
                logoBanner: result.logoBanner,
              },
            }
          })
        }
        if (Array.isArray(result.weather)) {
          setPayload((current) => {
            if (
              !current ||
              typeof current.context !== "object" ||
              current.context === null
            ) {
              return current
            }
            return {
              ...current,
              context: {
                ...current.context,
                weather: result.weather,
              },
            }
          })
        }
        if (result.broadcast) {
          setPayload((current) =>
            current
              ? {
                  ...current,
                  playback: normalizeBroadcastSettings(result.broadcast),
                }
              : current,
          )
        }
        if (result.announcements) {
          setPayload((current) =>
            current
              ? { ...current, announcements: result.announcements ?? [] }
              : current,
          )
        }
        const news = result.news
        if (Array.isArray(news)) {
          setPayload((current) =>
            current ? { ...current, news } : current,
          )
        }
        if ("contentReplacement" in result) {
          const publishedAt =
            result.contentReplacement &&
            typeof result.contentReplacement.publishedAt === "string"
              ? result.contentReplacement.publishedAt
              : null
          if (publishedAt !== (payload?.contentPublishedAt ?? null)) {
            await loadPlayer()
            return
          }
        }
        for (const command of result.commands ?? []) {
          if (command.type === "clear-cache") {
            const cleared = await clearMediaAssetCache()
            await acknowledgeCommand(
              command.id,
              cleared,
              cleared ? undefined : "Impossible de vider le cache média du Player.",
            )
            if (cleared) {
              window.location.reload()
              return
            }
          } else if (command.type === "set-language") {
            const requestedLocale =
              typeof command.payload?.locale === "string"
                ? command.payload.locale
                : ""
            const changed = Boolean(requestedLocale) && setLocale(requestedLocale)
            await acknowledgeCommand(
              command.id,
              changed,
              changed
                ? undefined
                : "Langue demandée absente ou non prise en charge.",
            )
          } else if (command.type === "rotate-token") {
            try {
              await rotatePlayerToken()
              await acknowledgeCommand(command.id, true)
              logPlayer(
                "info",
                "player.credentials",
                "Jeton Player renouvelé avec la clé persistante.",
              )
            } catch (error) {
              logPlayer(
                "error",
                "player.credentials",
                "Renouvellement du jeton Player impossible.",
                error,
              )
              if (isPlayerPairingRequired(error)) {
                setPayload(null)
                setTicket(null)
                setQr("")
                setLoadState("pairing")
                await startPairing()
                return
              }
              await acknowledgeCommand(
                command.id,
                false,
                error instanceof Error
                  ? error.message
                  : "Renouvellement du jeton impossible.",
              )
            }
          } else if (command.type === "refresh-layout") {
            const refreshed = await loadPlayer()
            await acknowledgeCommand(
              command.id,
              refreshed,
              refreshed ? undefined : "Actualisation du contenu impossible.",
            )
          } else if (command.type === "reload" || command.type === "restart") {
            await acknowledgeCommand(command.id, true)
            window.location.reload()
          } else {
            await acknowledgeCommand(
              command.id,
              false,
              "Commande non prise en charge par le runtime web.",
            )
          }
        }
      } catch (error) {
        if (isPlayerPairingRequired(error)) {
          logPlayer(
            "warning",
            "player.credentials",
            "Le serveur a refusé le jeton du Player ; nouvelle association.",
            error,
          )
          setPayload(null)
          setTicket(null)
          setQr("")
          void loadPlayer()
          return
        }
        logPlayer(
          "warning",
          "player.sync",
          "La synchronisation du Player a échoué ; le contenu actuel est conservé.",
          error,
        )
      }
    }
    void sendHeartbeat()
    const heartbeatIntervalSeconds =
      payload?.playback.heartbeatIntervalSeconds ?? 30
    const timer = window.setInterval(
      sendHeartbeat,
      heartbeatIntervalSeconds * 1000,
    )
    return () => clearInterval(timer)
  }, [
    loadState,
    payload?.layoutRevision,
    payload?.calendarRevision,
    payload?.contentPublishedAt,
    payload?.displaySettings.lowVision,
    payload?.displaySettings.theme,
    payload?.displaySettings.logoBanner,
    payload?.playback.heartbeatIntervalSeconds,
  ])

  if (loadState === "checking" || loadState === "pairing") {
    const minutes = Math.floor(expiresIn / 60)
    const seconds = String(expiresIn % 60).padStart(2, "0")
    return (
      <main className="setup-screen">
        <section className="pairing-card">
          <Brand />
          <div className="pairing-heading">
            <div>
              <div className="pairing-heading__actions">
                <div>
                  <small>
                    {ticket?.reconnect
                      ? t("player.reconnectingEyebrow")
                      : t("player.pairingEyebrow")}
                  </small>
                  <h1>
                    {ticket?.reconnect
                      ? t("player.reconnectingScreen")
                      : t("player.connectScreen")}
                  </h1>
                </div>
                <label className="sr-only" htmlFor="player-locale">
                  {t("common.language")}
                </label>
                <select
                  id="player-locale"
                  value={locale}
                  onChange={(event) => setLocale(event.target.value)}
                >
                  <option value="fr-FR">{t("common.french")}</option>
                  <option value="en-US">{t("common.english")}</option>
                </select>
              </div>
            </div>
            {isTerminalPairingTicket(ticket) ? null : (
              <span className="waiting-dot">
                {ticket?.localOnly
                  ? t("player.serverConnecting")
                  : t("player.awaitingApproval")}
              </span>
            )}
          </div>
          {ticket && isTerminalPairingTicket(ticket) ? (
            <div className="pairing-error" role="alert">
              <strong>{t(pairError || terminalPairingMessage(ticket))}</strong>
              <button type="button" onClick={() => void startPairing()}>
                {t("common.retry")}
              </button>
            </div>
          ) : ticket ? (
            <div className="pairing-content">
              <div className="qr-panel">
                {qr ? (
                  <img src={qr} alt={t("player.pairingQrAlt")} />
                ) : (
                  <span>{t("player.creatingQr")}</span>
                )}
              </div>
              <div className="pin-panel">
                {ticket.serverCount && ticket.serverCount > 1 ? (
                  <small>{t("player.pairingBroadcast")}</small>
                ) : null}
                <p>
                  {ticket.localOnly
                    ? t("player.offlinePairingInstructions")
                    : ticket.reconnect
                      ? t("player.reconnectingInstructions")
                      : t("player.pairingInstructions")}
                </p>
                <small>{t("player.pairingPin")}</small>
                <strong className="pin">
                  {ticket.pin.replace(/(\d{4})(?=\d)/, "$1 ")}
                </strong>
                {ticket.localOnly ? null : (
                  <dl>
                    <div>
                      <dt>{t("player.expiration")}</dt>
                      <dd>
                        {minutes}:{seconds}
                      </dd>
                    </div>
                  </dl>
                )}
                {pairError && <small role="alert">{t(pairError)}</small>}
              </div>
            </div>
          ) : (
            <div className="pairing-error">
              <strong>
                {pairError ? t(pairError) : t("player.serverConnecting")}
              </strong>
            </div>
          )}
        </section>
      </main>
    )
  }

  if (!payload) {
    return (
      <main
        className="player player--layout"
        data-display-theme={effectiveDisplayTheme(
          normalizeScreenDisplaySettings(null),
          null,
        )}
      >
        <section
          className="layout-empty"
          role={loadState === "error" ? "alert" : "status"}
        >
          {loadState === "loading"
            ? t("player.loadingScreen")
            : t("player.screenUnavailable")}
          {pairError ? <small>{t(pairError)}</small> : null}
        </section>
      </main>
    )
  }

  return (
    <PlayerContent
      layout={payload.layout}
      context={payload.context}
      now={now}
      playback={payload.playback}
      displaySettings={payload.displaySettings}
      locale={locale}
      t={t}
      announcements={payload.announcements}
      news={payload.news}
    />
  )
}

export default function App() {
  return (
    <LocaleProvider app="player">
      <AppContent />
    </LocaleProvider>
  )
}
