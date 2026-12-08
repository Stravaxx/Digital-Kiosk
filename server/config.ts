import { mkdirSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { z } from "zod"

const environmentSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  LOG_LEVEL: z
    .enum(["trace", "debug", "info", "warn", "error", "fatal", "silent"])
    .default("info"),
  HOST: z.string().default(process.env.FIGMA_DEV_SERVER_HOST || "0.0.0.0"),
  PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .default(Number(process.env.PORT || 4173)),
  PUBLIC_ORIGIN: z.string().url().optional(),
  FIGMA_PUBLIC_URL: z.string().url().optional(),
  DB_DRIVER: z
    .enum(["sqlite", "postgres", "mysql", "mariadb"])
    .default("sqlite"),
  DATABASE_URL: z.string().optional(),
  DK_DATA_DIR: z.string().optional(),
  DK_IMPORTS_DIR: z.string().optional(),
  SESSION_SECRET: z.string().min(32).optional(),
  BOOTSTRAP_SECRET: z.string().min(32).optional(),
  TOKEN_PEPPER: z.string().min(32).optional(),
  DESKTOP_MONITOR_TOKEN: z.string().min(32).optional(),
  CSRF_SECRET: z.string().min(32).optional(),
  COOKIE_SECURE: z.enum(["true", "false"]).optional(),
  OIDC_ISSUER: z.string().url().optional(),
  OIDC_CONFIGURATION_URL: z.string().url().optional(),
  OIDC_AUTHORIZATION_URL: z.string().url().optional(),
  OIDC_TOKEN_URL: z.string().url().optional(),
  OIDC_USERINFO_URL: z.string().url().optional(),
  OIDC_JWKS_URL: z.string().url().optional(),
  OIDC_LOGOUT_URL: z.string().url().optional(),
  OIDC_CLIENT_ID: z.string().trim().min(1).optional(),
  OIDC_CLIENT_SECRET: z.string().min(1).optional(),
  OIDC_REDIRECT_URI: z.string().url().optional(),
  OIDC_ROLE_CLAIM: z.string().trim().min(1).optional(),
  OIDC_ROLE_MAP: z.string().optional(),
  OIDC_GROUP_CLAIM: z.string().trim().min(1).optional(),
  OIDC_GROUP_MAP: z.string().optional(),
  GITHUB_TOKEN: z.string().trim().min(1).optional(),
  UPDATE_MANIFEST_URL: z.string().url().optional(),
  UPDATE_PUBLIC_KEY: z.string().trim().min(1).optional(),
  DK_UPDATE_INSTALL_ENABLED: z.enum(["true", "false"]).default("false"),
  TRUSTED_ORIGINS: z.string().optional(),
  TRUST_PROXY: z.enum(["true", "false"]).default("false"),
  MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(512 * 1024 * 1024),
  STORAGE_QUOTA_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(10 * 1024 * 1024 * 1024),
  SESSION_TTL_MINUTES: z.coerce.number().int().min(5).max(10080).default(480),
  DB_SYNCHRONIZE: z.enum(["true", "false"]).optional(),
})

function platformDataDirectory() {
  if (process.platform === "win32") {
    return join(
      process.env.APPDATA || join(homedir(), "AppData", "Roaming"),
      "DK",
      "data",
    )
  }
  if (process.platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "DK", "data")
  }
  return join(
    process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
    "DK",
    "data",
  )
}

function developmentSecret(label: string) {
  return `digital-kiosk-v2-development-only-${label}-change-me`
}

export type AppConfig = ReturnType<typeof loadConfig>
export type OidcConfig = {
  issuer: string
  connectionMode: "discovery" | "manual"
  configurationUrl?: string
  authorizationUrl?: string
  tokenUrl?: string
  userinfoUrl?: string
  jwksUrl?: string
  logoutUrl?: string
  clientId: string
  clientSecret: string
  redirectUri: string
  roleClaim: string
  roleMap: Record<string, string>
  groupClaim?: string
  groupMap: Record<string, string>
  defaultRole?: string
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const env = environmentSchema.parse(source)
  if (env.NODE_ENV === "production" && env.DB_SYNCHRONIZE === "true") {
    throw new Error(
      "DB_SYNCHRONIZE=true est interdit en production; appliquez les migrations explicites.",
    )
  }
  const dataDir = resolve(
    env.DK_DATA_DIR ||
      (env.NODE_ENV === "production" ? platformDataDirectory() : "./data"),
  )
  const importsDir = resolve(env.DK_IMPORTS_DIR || join(dataDir, "imports"))
  mkdirSync(importsDir, { recursive: true, mode: 0o700 })

  const requireSecret = (value: string | undefined, label: string) => {
    if (value) return value
    if (env.NODE_ENV === "production")
      throw new Error(`${label} doit être défini en production`)
    return developmentSecret(label)
  }

  if (env.DB_DRIVER !== "sqlite" && !env.DATABASE_URL) {
    throw new Error("DATABASE_URL est requis pour PostgreSQL, MySQL ou MariaDB")
  }

  const oidcValues = [
    env.OIDC_ISSUER,
    env.OIDC_CLIENT_ID,
    env.OIDC_CLIENT_SECRET,
    env.OIDC_REDIRECT_URI,
    env.OIDC_ROLE_CLAIM,
    env.OIDC_ROLE_MAP,
  ]
  const oidcConfigured = oidcValues.some((value) => value !== undefined)
  if (oidcConfigured && oidcValues.some((value) => value === undefined)) {
    throw new Error(
      "OIDC requiert OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_REDIRECT_URI, OIDC_ROLE_CLAIM et OIDC_ROLE_MAP.",
    )
  }
  if (
    (env.OIDC_GROUP_CLAIM === undefined) !==
    (env.OIDC_GROUP_MAP === undefined)
  ) {
    throw new Error(
      "OIDC_GROUP_CLAIM et OIDC_GROUP_MAP doivent être configurés ensemble.",
    )
  }
  if (!oidcConfigured && env.OIDC_GROUP_CLAIM !== undefined) {
    throw new Error("OIDC_GROUP_CLAIM ne peut être défini sans OIDC.")
  }
  const manualOidcValues = [
    env.OIDC_AUTHORIZATION_URL,
    env.OIDC_TOKEN_URL,
    env.OIDC_USERINFO_URL,
    env.OIDC_JWKS_URL,
  ]
  const oidcEndpointOverrides = [
    env.OIDC_CONFIGURATION_URL,
    ...manualOidcValues,
    env.OIDC_LOGOUT_URL,
  ]
  if (
    oidcEndpointOverrides.some((value) => value !== undefined) &&
    !oidcConfigured
  ) {
    throw new Error(
      "Les endpoints OIDC ne peuvent être définis sans la configuration OIDC complète.",
    )
  }
  if (
    manualOidcValues.some((value) => value !== undefined) &&
    manualOidcValues.some((value) => value === undefined)
  ) {
    throw new Error(
      "La configuration manuelle OIDC requiert OIDC_AUTHORIZATION_URL, OIDC_TOKEN_URL, OIDC_USERINFO_URL et OIDC_JWKS_URL ensemble.",
    )
  }
  if (
    env.OIDC_CONFIGURATION_URL &&
    manualOidcValues.some((value) => value !== undefined)
  ) {
    throw new Error(
      "Choisissez la découverte OIDC (OIDC_CONFIGURATION_URL) ou les endpoints manuels, pas les deux.",
    )
  }

  const publicOrigin = env.PUBLIC_ORIGIN || `http://127.0.0.1:${env.PORT}`
  if (
    (env.UPDATE_MANIFEST_URL === undefined) !==
    (env.UPDATE_PUBLIC_KEY === undefined)
  ) {
    throw new Error(
      "Les mises à jour signées requièrent UPDATE_MANIFEST_URL et UPDATE_PUBLIC_KEY ensemble.",
    )
  }
  if (env.UPDATE_MANIFEST_URL) {
    const manifestUrl = new URL(env.UPDATE_MANIFEST_URL)
    if (
      manifestUrl.protocol !== "https:" ||
      manifestUrl.username ||
      manifestUrl.password ||
      manifestUrl.hash
    ) {
      throw new Error(
        "UPDATE_MANIFEST_URL doit être une URL HTTPS sans credentials ni fragment.",
      )
    }
  }

  const trustedOrigins = new Set([
    publicOrigin,
    // Capacitor's default iOS and Android origins, including legacy Android.
    "capacitor://localhost",
    "http://localhost",
    "https://localhost",
    ...(env.FIGMA_PUBLIC_URL ? [new URL(env.FIGMA_PUBLIC_URL).origin] : []),
    ...(env.TRUSTED_ORIGINS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  ])

  function parseOidcMap(
    value: string | undefined,
    name: string,
  ): Record<string, string> {
    if (value === undefined) return {}
    let parsed: unknown
    try {
      parsed = JSON.parse(value)
    } catch {
      throw new Error(`${name} doit être un objet JSON valide.`)
    }
    const result = z
      .record(z.string().min(1), z.string().trim().min(1))
      .safeParse(parsed)
    if (!result.success || Object.keys(result.data).length === 0) {
      throw new Error(
        `${name} doit contenir au moins une correspondance texte.`,
      )
    }
    return result.data
  }

  let oidc: OidcConfig | null = null
  if (oidcConfigured) {
    const issuer = new URL(env.OIDC_ISSUER!)
    const redirectUri = new URL(env.OIDC_REDIRECT_URI!)
    const oidcEndpoints = [
      env.OIDC_CONFIGURATION_URL,
      env.OIDC_AUTHORIZATION_URL,
      env.OIDC_TOKEN_URL,
      env.OIDC_USERINFO_URL,
      env.OIDC_JWKS_URL,
      env.OIDC_LOGOUT_URL,
    ].filter((value): value is string => Boolean(value))
    const parsedOidcEndpoints = oidcEndpoints.map((value) => new URL(value))
    if (
      issuer.username ||
      issuer.password ||
      issuer.search ||
      issuer.hash ||
      redirectUri.username ||
      redirectUri.password
    ) {
      throw new Error(
        "Les URL OIDC ne peuvent contenir ni credentials ni fragments.",
      )
    }
    if (
      parsedOidcEndpoints.some(
        (url) =>
          url.username ||
          url.password ||
          url.search ||
          url.hash ||
          (url.protocol !== "https:" &&
            !(
              env.NODE_ENV !== "production" &&
              ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
              url.protocol === "http:"
            )),
      )
    ) {
      throw new Error(
        "Les endpoints OIDC doivent être des URL HTTPS valides (HTTP loopback est autorisé uniquement hors production).",
      )
    }
    if (
      redirectUri.pathname !== "/api/auth/oidc/callback" ||
      redirectUri.search ||
      redirectUri.hash ||
      redirectUri.origin !== publicOrigin
    ) {
      throw new Error(
        "OIDC_REDIRECT_URI doit être PUBLIC_ORIGIN/api/auth/oidc/callback sans query ni fragment.",
      )
    }
    const isLoopbackIssuer = ["127.0.0.1", "localhost", "[::1]"].includes(
      issuer.hostname,
    )
    if (
      (issuer.protocol !== "https:" &&
        !(
          issuer.protocol === "http:" &&
          env.NODE_ENV !== "production" &&
          isLoopbackIssuer
        )) ||
      (env.NODE_ENV === "production" && redirectUri.protocol !== "https:")
    ) {
      throw new Error(
        "OIDC exige HTTPS en production et n’autorise HTTP que pour un issuer de bouclage hors production.",
      )
    }
    oidc = {
      issuer: issuer.href,
      connectionMode: manualOidcValues.some((value) => value !== undefined)
        ? "manual"
        : "discovery",
      ...(env.OIDC_CONFIGURATION_URL
        ? { configurationUrl: env.OIDC_CONFIGURATION_URL }
        : {}),
      ...(env.OIDC_AUTHORIZATION_URL
        ? { authorizationUrl: env.OIDC_AUTHORIZATION_URL }
        : {}),
      ...(env.OIDC_TOKEN_URL ? { tokenUrl: env.OIDC_TOKEN_URL } : {}),
      ...(env.OIDC_USERINFO_URL
        ? { userinfoUrl: env.OIDC_USERINFO_URL }
        : {}),
      ...(env.OIDC_JWKS_URL ? { jwksUrl: env.OIDC_JWKS_URL } : {}),
      ...(env.OIDC_LOGOUT_URL ? { logoutUrl: env.OIDC_LOGOUT_URL } : {}),
      clientId: env.OIDC_CLIENT_ID!,
      clientSecret: env.OIDC_CLIENT_SECRET!,
      redirectUri: redirectUri.href,
      roleClaim: env.OIDC_ROLE_CLAIM!,
      roleMap: parseOidcMap(env.OIDC_ROLE_MAP, "OIDC_ROLE_MAP"),
      groupClaim: env.OIDC_GROUP_CLAIM,
      groupMap: parseOidcMap(env.OIDC_GROUP_MAP, "OIDC_GROUP_MAP"),
    }
  }

  return {
    nodeEnv: env.NODE_ENV,
    logLevel: env.LOG_LEVEL,
    host: env.HOST,
    port: env.PORT,
    publicOrigin,
    trustedOrigins,
    trustProxy: env.TRUST_PROXY === "true",
    db: {
      driver: env.DB_DRIVER,
      url: env.DATABASE_URL,
      sqlitePath: join(dataDir, "digital-kiosk.sqlite"),
      synchronize: env.DB_SYNCHRONIZE
        ? env.DB_SYNCHRONIZE === "true"
        : env.NODE_ENV === "test",
    },
    dataDir,
    importsDir,
    sessionSecret: requireSecret(env.SESSION_SECRET, "SESSION_SECRET"),
    bootstrapSecret:
      env.NODE_ENV === "production"
        ? requireSecret(env.BOOTSTRAP_SECRET, "BOOTSTRAP_SECRET")
        : env.BOOTSTRAP_SECRET,
    oidc,
    githubToken: env.GITHUB_TOKEN,
    updates:
      env.UPDATE_MANIFEST_URL && env.UPDATE_PUBLIC_KEY
        ? {
            manifestUrl: env.UPDATE_MANIFEST_URL,
            publicKey: env.UPDATE_PUBLIC_KEY,
          }
        : null,
    updateInstallEnabled: env.DK_UPDATE_INSTALL_ENABLED === "true",
    tokenPepper: requireSecret(env.TOKEN_PEPPER, "TOKEN_PEPPER"),
    csrfSecret: requireSecret(env.CSRF_SECRET, "CSRF_SECRET"),
    desktopMonitorToken: env.DESKTOP_MONITOR_TOKEN,
    cookieSecure: env.COOKIE_SECURE
      ? env.COOKIE_SECURE === "true"
      : env.NODE_ENV === "production",
    maxUploadBytes: env.MAX_UPLOAD_BYTES,
    storageQuotaBytes: env.STORAGE_QUOTA_BYTES,
    sessionTtlMs: env.SESSION_TTL_MINUTES * 60_000,
  }
}

export function isTrustedOrigin(
  origin: string,
  config: Pick<AppConfig, "nodeEnv" | "trustedOrigins">,
) {
  if (config.trustedOrigins.has(origin)) return true
  if (config.nodeEnv !== "development") return false

  try {
    const parsedOrigin = new URL(origin)
    return (
      (parsedOrigin.protocol === "http:" ||
        parsedOrigin.protocol === "https:") &&
      !parsedOrigin.username &&
      !parsedOrigin.password &&
      parsedOrigin.origin === origin
    )
  } catch {
    return false
  }
}
