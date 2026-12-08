import { createHash, createPublicKey, verify } from "node:crypto"
import { AppError } from "./errors.js"

const ed25519SpkiPrefix = Buffer.from("302a300506032b6570032100", "hex")
const acceptedClockSkewMs = 60_000
const replayWindowMs = acceptedClockSkewMs * 2
const maxConsumedNonces = 10_000
const consumedNonces = new Map<string, number>()
let lastNonceCleanupAt = 0

export function mobileProofMessage(
  method: string,
  url: string,
  timestamp: string,
  nonce: string,
  body: Buffer,
) {
  const bodyHash = createHash("sha256").update(body).digest("hex")
  return `${method.toUpperCase()}\n${url}\n${timestamp}\n${nonce}\n${bodyHash}`
}

export function requireMobileProof(input: {
  publicKey: string
  subject: string
  method: string
  url: string
  timestamp: string | undefined
  nonce: string | undefined
  signature: string | undefined
  body: Buffer
}) {
  const { publicKey, subject, method, url, timestamp, nonce, signature, body } =
    input
  const timestampValue = Number(timestamp)
  if (
    !Number.isSafeInteger(timestampValue) ||
    Math.abs(Date.now() - timestampValue) > acceptedClockSkewMs ||
    !nonce ||
    !/^[A-Za-z0-9_-]{22,128}$/.test(nonce) ||
    !signature ||
    !/^[A-Za-z0-9_-]{86}$/.test(signature) ||
    !/^[A-Za-z0-9_-]{43}$/.test(publicKey)
  ) {
    throw new AppError(401, "MOBILE_PROOF_INVALID", "Preuve mobile invalide.")
  }

  const replayKey = `${subject}:${nonce}`
  const now = Date.now()
  if (
    now - lastNonceCleanupAt > 30_000 ||
    consumedNonces.size >= maxConsumedNonces
  ) {
    for (const [key, expiresAt] of consumedNonces) {
      if (expiresAt <= now) consumedNonces.delete(key)
    }
    lastNonceCleanupAt = now
  }
  if (consumedNonces.size >= maxConsumedNonces) {
    throw new AppError(429, "MOBILE_PROOF_CAPACITY", "Trop de requêtes mobiles.")
  }
  if (consumedNonces.has(replayKey)) {
    throw new AppError(401, "MOBILE_PROOF_REPLAYED", "Requête mobile rejouée.")
  }

  try {
    const rawPublicKey = Buffer.from(publicKey, "base64url")
    const rawSignature = Buffer.from(signature, "base64url")
    if (rawPublicKey.length !== 32 || rawSignature.length !== 64) {
      throw new Error("Invalid Ed25519 key or signature length.")
    }
    const key = createPublicKey({
      key: Buffer.concat([ed25519SpkiPrefix, rawPublicKey]),
      format: "der",
      type: "spki",
    })
    const message = mobileProofMessage(method, url, timestamp!, nonce!, body)
    if (!verify(null, Buffer.from(message), key, rawSignature)) {
      throw new Error("Signature verification failed.")
    }
  } catch {
    throw new AppError(401, "MOBILE_PROOF_INVALID", "Preuve mobile invalide.")
  }

  consumedNonces.set(replayKey, now + replayWindowMs)
}
