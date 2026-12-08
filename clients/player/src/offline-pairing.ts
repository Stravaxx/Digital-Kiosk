import type { PairingTicket } from "./player-api"
import { randomUuid } from "../../../src/utils/randomUuid"

const pairingPinRange = 100_000_000
const unbiasedRandomLimit =
  Math.floor(0x1_0000_0000 / pairingPinRange) * pairingPinRange

function randomPairingPin() {
  const sample = new Uint32Array(1)
  do {
    crypto.getRandomValues(sample)
  } while (sample[0] >= unbiasedRandomLimit)
  return String(sample[0] % pairingPinRange).padStart(8, "0")
}

export function createOfflinePairingTicket(): PairingTicket {
  return {
    ticketId: randomUuid(),
    pin: randomPairingPin(),
    expiresAt: "",
    localOnly: true,
  }
}

export function pairingQrPayload(
  ticket: Pick<PairingTicket, "ticketId" | "pin">,
) {
  const payload = new URL("digital-kiosk://pair")
  payload.searchParams.set("ticketId", ticket.ticketId)
  payload.searchParams.set("pin", ticket.pin)
  return payload.toString()
}
