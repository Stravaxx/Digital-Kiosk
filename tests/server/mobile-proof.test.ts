import { generateKeyPairSync, randomBytes, sign } from "node:crypto"
import { describe, expect, it } from "vitest"
import { mobileProofMessage, requireMobileProof } from "../../server/security/mobile-proof.js"

function createProof(
  method: string,
  url: string,
  body: Buffer,
  subject: string,
) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519")
  const publicKeyBytes = publicKey.export({ format: "der", type: "spki" }).subarray(-32)
  const timestamp = String(Date.now())
  const nonce = randomBytes(24).toString("base64url")
  const message = mobileProofMessage(method, url, timestamp, nonce, body)
  const signature = sign(null, Buffer.from(message), privateKey).toString(
    "base64url",
  )
  return {
    publicKey: publicKeyBytes.toString("base64url"),
    subject,
    method,
    url,
    timestamp,
    nonce,
    signature,
    body,
  }
}

describe("mobile request proofs", () => {
  it("verifies Ed25519 signatures bound to method, URL, timestamp, nonce, and body", () => {
    const proof = createProof(
      "POST",
      "/api/mobile/connect/exchange",
      Buffer.from('{"requestId":"request-1"}'),
      "request-1",
    )

    expect(() => requireMobileProof(proof)).not.toThrow()
    expect(() => requireMobileProof(proof)).toThrow("Requête mobile rejouée.")
  })

  it("rejects a signature when the request body has changed", () => {
    const proof = createProof(
      "POST",
      "/api/mobile/connect/exchange",
      Buffer.from('{"requestId":"request-1"}'),
      "body-tampering",
    )

    expect(() =>
      requireMobileProof({ ...proof, body: Buffer.from('{"requestId":"other"}') }),
    ).toThrow("Preuve mobile invalide.")
  })

  it("rejects expired signed requests", () => {
    const proof = createProof(
      "GET",
      "/api/mobile/connect/status?requestId=request-1",
      Buffer.alloc(0),
      "expired-proof",
    )

    expect(() =>
      requireMobileProof({
        ...proof,
        timestamp: String(Date.now() - 120_000),
      }),
    ).toThrow("Preuve mobile invalide.")
  })
})
