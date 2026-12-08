import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto"

export interface EncryptedSecret {
  version: 1
  ciphertext: string
  iv: string
  tag: string
}

export function encryptStoredSecret(
  value: string,
  secret: string,
  purpose: string,
): EncryptedSecret {
  const key = scryptSync(secret, `digital-kiosk:${purpose}:v1`, 32)
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ])
  return {
    version: 1,
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  }
}

export function decryptStoredSecret(
  encrypted: EncryptedSecret,
  secret: string,
  purpose: string,
): string {
  if (encrypted.version !== 1) {
    throw new Error("Version de secret chiffré inconnue.")
  }
  const key = scryptSync(secret, `digital-kiosk:${purpose}:v1`, 32)
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(encrypted.iv, "base64"),
  )
  decipher.setAuthTag(Buffer.from(encrypted.tag, "base64"))
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8")
}
