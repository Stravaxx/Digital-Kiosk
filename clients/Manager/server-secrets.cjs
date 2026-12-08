const fs = require("node:fs")
const path = require("node:path")
const { randomBytes } = require("node:crypto")

const REQUIRED_SECRET_KEYS = ["SESSION_SECRET", "TOKEN_PEPPER", "CSRF_SECRET"]
const SERVER_SECRET_KEYS = [...REQUIRED_SECRET_KEYS, "BOOTSTRAP_SECRET"]

function isValidSecret(value) {
  return typeof value === "string" && value.length >= 32
}

function writeSecretsAtomically(secretsPath, secrets) {
  const temporaryPath = `${secretsPath}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`
  try {
    fs.writeFileSync(temporaryPath, `${JSON.stringify(secrets, null, 2)}\n`, {
      encoding: "utf-8",
      flag: "wx",
      mode: 0o600,
    })
    fs.renameSync(temporaryPath, secretsPath)
  } catch (error) {
    fs.rmSync(temporaryPath, { force: true })
    throw error
  }
  if (process.platform !== "win32") fs.chmodSync(secretsPath, 0o600)
}

function getOrCreateServerSecrets(secretsPath) {
  let existing
  try {
    existing = fs.readFileSync(secretsPath, "utf-8")
  } catch (error) {
    if (error.code !== "ENOENT") throw error
  }

  if (existing !== undefined) {
    let parsed
    try {
      parsed = JSON.parse(existing)
    } catch {
      throw new Error("Le fichier de secrets du serveur est invalide.")
    }
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      REQUIRED_SECRET_KEYS.some((key) => !isValidSecret(parsed[key])) ||
      (Object.hasOwn(parsed, "BOOTSTRAP_SECRET") &&
        !isValidSecret(parsed.BOOTSTRAP_SECRET))
    ) {
      throw new Error("Le fichier de secrets du serveur est incomplet ou invalide.")
    }

    const secrets = Object.fromEntries(
      SERVER_SECRET_KEYS.map((key) => [
        key,
        parsed[key] ||
          (key === "BOOTSTRAP_SECRET"
            ? randomBytes(48).toString("base64url")
            : undefined),
      ]),
    )
    if (!parsed.BOOTSTRAP_SECRET) writeSecretsAtomically(secretsPath, secrets)
    if (process.platform !== "win32") fs.chmodSync(secretsPath, 0o600)
    return secrets
  }

  const secrets = Object.fromEntries(
    SERVER_SECRET_KEYS.map((key) => [
      key,
      randomBytes(48).toString("base64url"),
    ]),
  )
  try {
    fs.writeFileSync(secretsPath, `${JSON.stringify(secrets, null, 2)}\n`, {
      encoding: "utf-8",
      flag: "wx",
      mode: 0o600,
    })
  } catch (error) {
    if (error.code === "EEXIST") return getOrCreateServerSecrets(secretsPath)
    throw error
  }
  return secrets
}

module.exports = { getOrCreateServerSecrets }
