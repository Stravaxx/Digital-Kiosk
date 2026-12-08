import { Monitor, Tablet, Smartphone, Wifi } from "lucide-react"

export interface ConnectedClientItem {
  id: string
  name: string
  lastHeartbeatAt: string | null
  platform: string | null
}

interface ConnectedClientsProps {
  language: "fr" | "en"
  clients: ConnectedClientItem[]
}

function formatSignalTime(value: string | null, language: "fr" | "en"): string {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return date.toLocaleTimeString(language === "fr" ? "fr-FR" : "en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}

function deviceIcon(platform: string | null) {
  const normalized = platform?.toLowerCase() || ""
  if (normalized.includes("tablet") || normalized.includes("ipad")) return Tablet
  if (normalized.includes("mobile") || normalized.includes("android") || normalized.includes("ios")) return Smartphone
  return Monitor
}

export function ConnectedClients({ language, clients }: ConnectedClientsProps) {
  const emptyMessage = language === "fr"
    ? "Aucun appareil en ligne."
    : "No devices are online."

  if (clients.length === 0) {
    return (
      <div className="flex items-center gap-2 px-4 py-7 text-sm text-slate-400">
        <Wifi aria-hidden="true" className="size-4 text-slate-500" />
        {emptyMessage}
      </div>
    )
  }

  return (
    <div className="max-h-[22rem] min-w-0 overflow-auto">
      <table className="w-full min-w-[260px] table-fixed border-collapse text-left">
        <thead className="sr-only">
          <tr>
            <th scope="col">{language === "fr" ? "Appareil" : "Device"}</th>
            <th scope="col">{language === "fr" ? "Dernier signal" : "Last signal"}</th>
            <th scope="col">{language === "fr" ? "État" : "Status"}</th>
          </tr>
        </thead>
        <tbody>
          {clients.map((client) => {
            const Icon = deviceIcon(client.platform)
            return (
              <tr key={client.id} className="border-b border-[#263b55] last:border-0 hover:bg-[#172c44]">
                <td className="min-w-0 px-4 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Icon aria-hidden="true" className="size-4 shrink-0 text-cyan-300" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-slate-200">{client.name || client.id}</p>
                      <p className="truncate text-[10px] text-slate-500">
                        {client.platform || (language === "fr" ? "Plateforme non renseignée" : "Platform not provided")}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="w-[6.5rem] px-2 py-2 font-mono text-[10px] tabular-nums text-slate-400">
                  {formatSignalTime(client.lastHeartbeatAt, language)}
                </td>
                <td className="w-[5.5rem] px-3 py-2">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[10px] font-medium text-emerald-200">
                    <span className="size-1.5 rounded-full bg-emerald-400" />
                    {language === "fr" ? "En ligne" : "Online"}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
