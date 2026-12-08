import {
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto"
import argon2 from "argon2"

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url")
}

export function randomPin() {
  const value = randomBytes(4).readUInt32BE() % 100_000_000
  return value.toString().padStart(8, "0")
}

export function hashOpaque(value: string, pepper: string) {
  return createHmac("sha256", pepper).update(value).digest("hex")
}

export function sha256(value: Buffer | string) {
  return createHash("sha256").update(value).digest("hex")
}

export function safeEqual(left: string, right: string) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function hashPassword(password: string) {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 3,
    parallelism: 1,
  })
}

function verifyLegacyScrypt(hash: string, password: string) {
  const [scheme, salt, encoded] = hash.split("$")
  if (
    scheme !== "scrypt" ||
    !/^[0-9a-f]{32}$/i.test(salt || "") ||
    !/^[0-9a-f]{128}$/i.test(encoded || "")
  ) {
    return Promise.resolve(false)
  }
  const expected = Buffer.from(encoded, "hex")
  return new Promise<boolean>((resolve, reject) => {
    scrypt(password, salt, expected.length, (error, derived) => {
      if (error) {
        reject(error)
        return
      }
      resolve(timingSafeEqual(expected, derived))
    })
  })
}

export function verifyPassword(hash: string, password: string) {
  if (hash.startsWith("$argon2")) return argon2.verify(hash, password)
  return verifyLegacyScrypt(hash, password)
}

export function passwordNeedsRehash(hash: string) {
  return !hash.startsWith("$argon2id$") || argon2.needsRehash(hash)
}
