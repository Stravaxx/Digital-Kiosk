import { useState } from "react"
import {
  ExternalLink,
  LoaderCircle,
  LogOut,
  Play,
  RotateCw,
  Square,
} from "lucide-react"

type ServerStatus = "running" | "stopped" | "crashed" | "starting"
type ControlAction = "start" | "stop" | "restart" | "admin" | "shutdown"

interface ControlPanelProps {
  serverStatus: ServerStatus
  adminAvailable: boolean
  onStart: () => void | Promise<void>
  onStop: () => void | Promise<void>
  onRestart: () => void | Promise<void>
  onOpenAdmin: () => void | Promise<void>
  onShutdown: () => void | Promise<void>
  language: "fr" | "en"
}

export function ControlPanel({
  serverStatus,
  adminAvailable,
  onStart,
  onStop,
  onRestart,
  onOpenAdmin,
  onShutdown,
  language,
}: ControlPanelProps) {
  const [activeAction, setActiveAction] = useState<ControlAction | null>(null)
  const [actionError, setActionError] = useState(false)
  const isFrench = language === "fr"
  const busy = activeAction !== null
  const labels = isFrench
    ? {
        start: "Démarrer",
        stop: "Arrêter",
        restart: "Redémarrer",
        admin: "Administration",
        shutdown: "Quitter l’application",
        starting: "Démarrage…",
        stopping: "Arrêt…",
        restarting: "Redémarrage…",
        opening: "Ouverture…",
        shuttingDown: "Fermeture…",
        stopConfirm: "Arrêter le serveur Digital Kiosk ?",
        shutdownConfirm: "Quitter Digital Kiosk ?",
        actionFailed: "L’action n’a pas pu être exécutée.",
        adminUnavailable: "L’administration n’est pas disponible.",
      }
    : {
        start: "Start",
        stop: "Stop",
        restart: "Restart",
        admin: "Administration",
        shutdown: "Quit application",
        starting: "Starting…",
        stopping: "Stopping…",
        restarting: "Restarting…",
        opening: "Opening…",
        shuttingDown: "Closing…",
        stopConfirm: "Stop the Digital Kiosk server?",
        shutdownConfirm: "Quit Digital Kiosk?",
        actionFailed: "The action could not be completed.",
        adminUnavailable: "Administration is unavailable.",
      }

  const runAction = async (action: ControlAction, callback: () => void | Promise<void>) => {
    if (busy) return
    setActiveAction(action)
    setActionError(false)
    try {
      await callback()
    } catch {
      setActionError(true)
    } finally {
      setActiveAction(null)
    }
  }

  const actionLabel = (action: ControlAction, label: string) => {
    if (activeAction !== action) return label
    return ({
      start: labels.starting,
      stop: labels.stopping,
      restart: labels.restarting,
      admin: labels.opening,
      shutdown: labels.shuttingDown,
    })[action]
  }

  const ButtonIcon = ({ action, icon: Icon }: { action: ControlAction; icon: typeof Play }) =>
    activeAction === action
      ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
      : <Icon aria-hidden="true" className="size-4" />

  const buttonClass = "inline-flex min-h-10 min-w-0 items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-not-allowed disabled:opacity-45"

  return (
    <div className="space-y-3" aria-busy={busy}>
      {actionError && <p role="alert" className="rounded-md border border-rose-400/25 bg-rose-950/30 p-2.5 text-xs text-rose-100">{labels.actionFailed}</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <button type="button" onClick={() => void runAction("start", onStart)} disabled={busy || serverStatus === "running" || serverStatus === "starting"} className={`${buttonClass} border-emerald-400/25 bg-emerald-400/5 text-emerald-200 hover:bg-emerald-400/15`}>
          <ButtonIcon action="start" icon={Play} />
          <span>{actionLabel("start", labels.start)}</span>
        </button>
        <button type="button" onClick={() => { if (window.confirm(labels.stopConfirm)) void runAction("stop", onStop) }} disabled={busy || serverStatus === "stopped" || serverStatus === "starting"} className={`${buttonClass} border-rose-400/25 bg-rose-400/5 text-rose-200 hover:bg-rose-400/15`}>
          <ButtonIcon action="stop" icon={Square} />
          <span>{actionLabel("stop", labels.stop)}</span>
        </button>
        <button type="button" onClick={() => void runAction("restart", onRestart)} disabled={busy || serverStatus === "stopped" || serverStatus === "starting"} className={`${buttonClass} border-[#38516a] bg-[#172c44] text-[#9ce4da] hover:bg-[#203b55]`}>
          <ButtonIcon action="restart" icon={RotateCw} />
          <span>{actionLabel("restart", labels.restart)}</span>
        </button>
        <button type="button" onClick={() => void runAction("admin", onOpenAdmin)} disabled={busy || !adminAvailable} className={`${buttonClass} border-[#62d2c5] bg-[#62d2c5] text-[#09202a] hover:bg-[#8de2d6]`}>
          <ButtonIcon action="admin" icon={ExternalLink} />
          <span className="truncate">{actionLabel("admin", labels.admin)}</span>
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!adminAvailable && <p className="text-[11px] text-slate-500">{labels.adminUnavailable}</p>}
        <button type="button" onClick={() => { if (window.confirm(labels.shutdownConfirm)) void runAction("shutdown", onShutdown) }} disabled={busy} className="ml-auto inline-flex min-h-8 items-center gap-2 rounded-md px-2 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-40">
          <ButtonIcon action="shutdown" icon={LogOut} />
          <span>{actionLabel("shutdown", labels.shutdown)}</span>
        </button>
      </div>
    </div>
  )
}
