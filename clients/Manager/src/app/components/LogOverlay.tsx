import { X } from "lucide-react"
import { useEffect, useRef } from "react"

interface LogOverlayProps {
  isOpen: boolean
  onClose: () => void
  logs: Array<{
    time: string
    type: "debug" | "info" | "error" | "warning" | "critical" | "success"
    source: string
    message: string
    details?: Record<string, unknown>
  }>
  language: "fr" | "en"
}

export function LogOverlay({
  isOpen,
  onClose,
  logs,
  language,
}: LogOverlayProps) {
  const scrollRef = useRef<HTMLDivElement>(null)

  const translations = {
    fr: {
      title: "Journaux complets",
      close: "Fermer",
      empty: "Aucune entrée de journal.",
      source: "Journal du serveur",
      context: "Contexte détaillé",
    },
    en: {
      title: "Full Logs",
      close: "Close",
      empty: "No log entries.",
      source: "Server log",
      context: "Structured context",
    },
  }

  const t = translations[language]

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose()
      }
    }

    window.addEventListener("keydown", handleEscape)
    return () => window.removeEventListener("keydown", handleEscape)
  }, [isOpen, onClose])

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [logs])

  if (!isOpen) return null

  const getLogColor = (type: string) => {
    switch (type) {
      case "error":
        return "text-red-400"
      case "critical":
        return "text-red-800"
      case "debug":
        return "text-blue-400"
      case "warning":
        return "text-yellow-400"
      case "success":
        return "text-white"
      case "info":
        return "text-white"
      default:
        return "text-green-400"
    }
  }

  const getLogPrefix = (type: string) => {
    switch (type) {
      case "error":
        return "ERROR"
      case "critical":
        return "CRITICAL"
      case "debug":
        return "DEBUG"
      case "warning":
        return "WARN"
      case "success":
        return "INFO"
      default:
        return "INFO"
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6">
      {/* Backdrop */}
      <div
        className="absolute inset-0"
        onClick={onClose}
      />

      {/* Overlay Content */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="full-logs-title"
        className="relative flex h-[min(88vh,56rem)] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-800 px-4 py-3 sm:px-6">
          <h2 id="full-logs-title" className="text-lg font-semibold text-slate-100">
            {t.title}
          </h2>

          <button
            type="button"
            aria-label={t.close}
            onClick={onClose}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-slate-700 text-slate-300 transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>

        {/* Terminal Stats */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-slate-800 px-4 py-3 sm:px-6">
          <div className="text-xs text-slate-300">
            {t.source}
          </div>
          <div className="text-xs text-slate-400">
            {language === "fr" ? "Entrées" : "Entries"}:{" "}
            <span className="font-mono tabular-nums text-slate-200">{logs.length}</span>
          </div>
          <div className="text-xs text-slate-400">
            {language === "fr" ? "Dernière mise à jour" : "Last update"}:{" "}
            <span className="font-mono tabular-nums text-slate-200">
              {logs[logs.length - 1]?.time || "--:--:--"}
            </span>
          </div>
        </div>

        {/* Terminal Logs */}
        <div
          ref={scrollRef}
          role="log"
          aria-label={t.title}
          aria-live="polite"
          aria-relevant="additions"
          className="min-h-0 flex-1 overflow-y-auto bg-slate-950 p-4 font-mono text-sm scrollbar-thin scrollbar-thumb-slate-600 scrollbar-track-transparent sm:p-6"
        >
          {logs.length === 0 && (
            <p className="py-10 text-center font-sans text-sm text-slate-400">{t.empty}</p>
          )}
          {logs.map((log, index) => (
            <div
              key={index}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-3 gap-y-1 rounded px-2 py-2 leading-relaxed hover:bg-slate-900 sm:grid-cols-[9.5rem_3.5rem_minmax(7rem,auto)_minmax(0,1fr)]"
            >
              <span className="break-words text-slate-400">{log.time}</span>
              <span className={`w-fit ${getLogColor(log.type)}`}>
                {getLogPrefix(log.type)}
              </span>
              <span className="break-words text-cyan-200">[{log.source || "server"}]</span>
              <span className="break-words text-slate-200">{log.message}</span>
              {log.details && Object.keys(log.details).length > 0 && (
                <details className="min-w-0 sm:col-start-4">
                  <summary className="w-fit cursor-pointer text-xs text-cyan-200 hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">
                    {t.context}
                  </summary>
                  <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs leading-relaxed text-slate-300">
                    {JSON.stringify(log.details, null, 2)}
                  </pre>
                </details>
              )}
            </div>
          ))}
        </div>

        <div className="flex shrink-0 justify-end border-t border-slate-800 px-4 py-2 sm:px-6">
          <div className="text-xs text-slate-500">
            {language === "fr"
              ? "Appuyez sur ESC pour fermer"
              : "Press ESC to close"}
          </div>
        </div>
      </div>
    </div>
  )
}
