import { Activity, AlertTriangle, CheckCircle2, Clock3, Cpu, HardDrive, MonitorCheck } from "lucide-react"

interface ServerStatusProps {
  status: "running" | "stopped" | "crashed" | "starting"
  language: "fr" | "en"
  uptimeLabel: string
  memoryPercent?: number
  systemLoad?: string
  activeConnections?: number
}

export function ServerStatus({
  status,
  language,
  uptimeLabel,
  memoryPercent,
  systemLoad,
  activeConnections,
}: ServerStatusProps) {
  const labels = language === "fr"
    ? {
        uptime: "Actif depuis",
        memory: "Mémoire du processus",
        memoryHelp: "RSS / mémoire totale",
      cpu: "Charge · 1 min",
        connections: "Écrans en ligne",
        unavailable: "Non disponible",
      }
    : {
        uptime: "Uptime",
        memory: "Process memory",
        memoryHelp: "RSS / total memory",
      cpu: "Load · 1 min",
        connections: "Screens online",
        unavailable: "Unavailable",
      }

  const displayedMemory = Number.isFinite(memoryPercent)
    ? `${memoryPercent!.toFixed(1)}%`
    : "—"
  const cards = [
    { label: labels.uptime, value: uptimeLabel, icon: Clock3, detail: null },
    { label: labels.cpu, value: systemLoad || "—", icon: Cpu, detail: null },
    { label: labels.memory, value: displayedMemory, icon: HardDrive, detail: memoryPercent === undefined ? null : labels.memoryHelp },
    { label: labels.connections, value: activeConnections === undefined ? "—" : String(activeConnections), icon: MonitorCheck, detail: null },
  ]

  return (
    <div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cards.map(({ label, value, icon: Icon, detail }) => (
          <div key={label} className="min-w-0 rounded-md border border-[#263b55] bg-[#0e1e31] px-2 py-2">
            <div className="mb-1 flex min-w-0 items-start gap-1.5 text-[10px] leading-3 text-slate-400">
              <Icon aria-hidden="true" className="size-3.5 shrink-0 text-[#62d2c5]" />
              <span className="line-clamp-2" title={label}>{label}</span>
            </div>
            <p className="truncate font-mono text-base font-semibold tabular-nums text-slate-100">{value}</p>
            {detail && <p className="mt-0.5 truncate text-[9px] text-slate-500">{detail}</p>}
          </div>
        ))}
      </div>
      {status === "crashed" && (
        <p role="status" className="mt-3 flex items-center gap-2 text-xs text-rose-200">
          <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
          {language === "fr" ? "Le service a subi un incident." : "The service encountered an incident."}
        </p>
      )}
      {status === "running" && activeConnections !== undefined && (
        <p className="sr-only">
          <CheckCircle2 aria-hidden="true" />
          {language === "fr" ? "État opérationnel" : "Operational"}
        </p>
      )}
      {status === "running" && memoryPercent === undefined && systemLoad === undefined && activeConnections === undefined && (
        <p role="status" className="mt-2 flex items-center gap-2 text-[10px] text-slate-500">
          <Activity aria-hidden="true" className="size-3.5" />
          {labels.unavailable}
        </p>
      )}
    </div>
  )
}
