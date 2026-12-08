import { randomUUID } from "node:crypto"

export type PlayerRealtimeInvalidation = {
  type: "config-invalidate"
  revision: string
  kind: string
  screenId?: string
}

type PlayerRealtimeTicket = {
  deviceId: string
  screenId: string
  instanceId: string
  expiresAt: number
  used: boolean
}

type PlayerRealtimeSocket = {
  socket: RealtimeSocket
  screenId: string
}

type RealtimeSocket = {
  readyState: number
  send(payload: string): void
  ping(): void
  terminate(): void
  on(event: "close" | "pong" | "error", listener: () => void): void
}

export class PlayerRealtimeHub {
  private tickets = new Map<string, PlayerRealtimeTicket>()
  private sockets = new Map<string, Set<PlayerRealtimeSocket>>()
  private revisions = new Map<string, number>()

  createTicket(device: {
    deviceId: string
    screenId: string
    instanceId: string
  }) {
    this.closeExpiredTickets()
    const ticket = randomUUID()
    this.tickets.set(ticket, {
      ...device,
      expiresAt: Date.now() + 30_000,
      used: false,
    })
    return { ticket, expiresInSeconds: 30 }
  }

  consumeTicket(ticketId: unknown) {
    if (typeof ticketId !== "string") return null
    const ticket = this.tickets.get(ticketId)
    if (!ticket) return null
    this.tickets.delete(ticketId)
    if (ticket.used || ticket.expiresAt <= Date.now()) return null
    ticket.used = true
    return ticket
  }

  connect(
    instanceId: string,
    screenId: string,
    socket: RealtimeSocket,
  ) {
    const entry = { socket, screenId }
    const sockets = this.sockets.get(instanceId) ?? new Set<PlayerRealtimeSocket>()
    sockets.add(entry)
    this.sockets.set(instanceId, sockets)
    return () => {
      sockets.delete(entry)
      if (sockets.size === 0) this.sockets.delete(instanceId)
    }
  }

  publish(
    instanceId: string,
    kind: string,
    screenId?: string,
  ) {
    const revision = String(
      (this.revisions.get(instanceId) ?? 0) + 1,
    )
    this.revisions.set(instanceId, Number(revision))
    const message: PlayerRealtimeInvalidation = {
      type: "config-invalidate",
      revision,
      kind,
      ...(screenId ? { screenId } : {}),
    }
    const payload = JSON.stringify(message)
    for (const entry of this.sockets.get(instanceId) ?? []) {
      if (
        screenId &&
        entry.screenId !== screenId
      ) continue
      if (entry.socket.readyState === 1) {
        entry.socket.send(payload)
      }
    }
  }

  closeExpiredTickets() {
    const now = Date.now()
    for (const [ticket, value] of this.tickets) {
      if (value.expiresAt <= now) this.tickets.delete(ticket)
    }
  }
}
