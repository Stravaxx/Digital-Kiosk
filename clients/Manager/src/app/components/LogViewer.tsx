import { useEffect, useRef } from "react"

export interface LogViewerEntry {
  time: string
  type: "debug" | "info" | "error" | "warning" | "critical" | "success"
  source: string
  message: string
  details?: Record<string, unknown>
}

interface LogViewerProps {
  logs: LogViewerEntry[]
  compact?: boolean
  autoScroll?: boolean
  label?: string
  language?: "fr" | "en"
}

const severity = {
  info: { label: "INFO", color: "text-slate-200" },
  success: { label: "INFO", color: "text-cyan-200" },
  warning: { label: "WARN", color: "text-amber-200" },
  error: { label: "ERR", color: "text-rose-300" },
  critical: { label: "CRIT", color: "text-red-400" },
  debug: { label: "DEBUG", color: "text-blue-300" },
} as const

export function LogViewer({
  logs,
  compact = false,
  autoScroll = true,
  label = "Service log",
  language = "fr",
}: LogViewerProps) {
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [autoScroll, logs])

  return (
    <div
      ref={scrollRef}
      role="log"
      aria-label={label}
      aria-live="polite"
      aria-relevant="additions"
      className={`${compact ? "max-h-[25rem]" : "h-96"} min-w-0 overflow-auto rounded-md border border-[#263b55] bg-[#0a1728]`}
    >
      <table className="w-full min-w-[540px] border-collapse text-left">
        <thead className="sticky top-0 z-10 bg-[#1a3049] text-[9px] font-medium uppercase tracking-wide text-slate-400">
          <tr>
            <th scope="col" className="w-[7.8rem] px-3 py-2">{label === "Journal du service" ? "HEURE" : "TIME"}</th>
            <th scope="col" className="w-[4.25rem] px-2 py-2">{label === "Journal du service" ? "NIVEAU" : "LEVEL"}</th>
            <th scope="col" className="w-[7rem] px-2 py-2">{label === "Journal du service" ? "SOURCE" : "SOURCE"}</th>
            <th scope="col" className="px-2 py-2">{label === "Journal du service" ? "MESSAGE" : "MESSAGE"}</th>
            <th scope="col" className="w-[6rem] px-2 py-2">{language === "fr" ? "CONTEXTE" : "CONTEXT"}</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((log, index) => (
            <tr key={`${log.time}-${log.source}-${index}`} className="border-b border-[#1e334a] last:border-0 hover:bg-[#13263c]">
              <td className="whitespace-nowrap px-3 py-1.5 font-mono text-[10px] tabular-nums text-slate-400">{log.time}</td>
              <td className={`px-2 py-1.5 font-mono text-[10px] font-semibold ${severity[log.type].color}`}>{severity[log.type].label}</td>
              <td className="max-w-28 truncate px-2 py-1.5 font-mono text-[10px] text-cyan-200">{log.source || "server"}</td>
              <td className="break-words px-2 py-1.5 text-[11px] leading-4 text-slate-200">{log.message}</td>
              <td className="px-2 py-1.5 text-[10px]">
                {log.details && Object.keys(log.details).length > 0 ? (
                  <details className="min-w-20">
                    <summary className="cursor-pointer rounded text-cyan-200 hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">
                      {language === "fr" ? "Afficher" : "Show"}
                    </summary>
                    <pre className="mt-2 max-w-[32rem] whitespace-pre-wrap break-words rounded border border-[#263b55] bg-[#07101d] p-2 font-mono text-[10px] leading-4 text-slate-300">
                      {JSON.stringify(log.details, null, 2)}
                    </pre>
                  </details>
                ) : <span className="text-slate-600">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
