import { cpus, freemem, loadavg, totalmem, uptime } from "node:os"
import { createHash, createPublicKey, randomUUID, verify } from "node:crypto"
import { mkdir, rm } from "node:fs/promises"
import { join } from "node:path"
import type { FastifyInstance, FastifyReply } from "fastify"
import {
  And,
  ILike,
  In,
  IsNull,
  LessThan,
  MoreThanOrEqual,
  type EntityManager,
} from "typeorm"
import { z } from "zod"
import maintainersConfig from "../../../maintainers.json" with { type: "json" }
import sanitizeHtml from "sanitize-html"
import { paginationSchema } from "../../../packages/contracts/src/index.js"
import {
  DEFAULT_OFFLINE_RETENTION_DAYS,
  MAX_OFFLINE_RETENTION_DAYS,
} from "../../../packages/contracts/src/player-protocol.js"
import { roleSchema } from "../../../packages/contracts/src/index.js"
import {
  Asset,
  Audit,
  Instance,
  LogEntry,
  ResourceRecord,
  Session,
  User,
} from "../../db/entities.js"
import { audit } from "../../security/audit.js"
import { DEFAULT_INSTANCE_ID, instanceResourceId } from "../../db/instances.js"
import {
  requireActiveInstance,
  requireAnyPermission,
  requirePermission,
  requireDesktopMonitorOrPermission,
  requireSession,
} from "../../security/auth.js"
import { AppError } from "../../security/errors.js"
import { encryptStoredSecret } from "../../security/secret-storage.js"
import type { OidcConfig } from "../../config.js"
import { readNodePackages, readProjectVersion } from "../../version.js"
import { registerReportRoutes } from "./reports.js"
import { storageCapacity } from "../assets/storage-capacity.js"
import {
  currentUpdatePlatform,
  fetchUpdateResource,
  readManagedUpdateState,
  startManagedInstall,
  startManagedRollback,
  supportsManagedUpdate,
} from "./update-installation.js"
import { isNewerVersion } from "../../../packages/contracts/src/semver.js"
import {
  effectiveHeartbeatIntervalSeconds,
  withEffectiveScreenStatus,
} from "../player/presence.js"

const githubRepository = "Stravaxx/Digital-Kiosk"
const githubApiRoot = "https://api.github.com"
const githubCacheTtlMs = 10 * 60_000
const projectMaintainers = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(120),
      url: z.string().url(),
      sinceVersion: z
        .string()
        .regex(/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/),
    }),
  )
  .parse(maintainersConfig)

interface GithubAboutViews {
  total: number
  unique: number
}

interface GithubAboutMaintainer {
  name: string
  url: string
  sinceVersion: string
}

interface GithubAbout {
  stars: number
  forks: number
  views: GithubAboutViews | null
  viewsUnavailableReason: string | null
  release: {
    name: string
    tag: string
    publishedAt: string | null
    body: string
    url: string
  } | null
  maintainers: GithubAboutMaintainer[]
  repositoryUrl: string
}

interface GithubAboutCache {
  expiresAt: number
  value: GithubAbout
}

let githubAboutCache: GithubAboutCache | undefined

const alertConfigSchema = z.object({
  offlineAfterSeconds: z.number().int().min(30).max(86_400),
  storageWarningPercent: z.number().min(1).max(99),
})
const defaultAlertConfig = {
  offlineAfterSeconds: 300,
  storageWarningPercent: 85,
}
const storagePolicySchema = z
  .object({
    maxUploadBytes: z
      .number()
      .int()
      .min(1_048_576)
      .max(10 * 1024 * 1024 * 1024),
    quotaBytes: z.number().int().min(1_048_576).max(Number.MAX_SAFE_INTEGER),
    retentionDays: z
      .number()
      .int()
      .min(1)
      .max(MAX_OFFLINE_RETENTION_DAYS)
      .default(DEFAULT_OFFLINE_RETENTION_DAYS),
    storage: z.literal("local").optional(),
  })
  .strict()
  .refine((value) => value.quotaBytes >= value.maxUploadBytes, {
    path: ["quotaBytes"],
    message:
      "Le quota doit être supérieur ou égal à la taille maximale d’un fichier.",
  })

const broadcastSettingsSchema = z
  .object({
    defaultItemDurationSeconds: z.number().int().min(1).max(86_400).default(30),
    heartbeatIntervalSeconds: z.number().int().min(5).max(600).default(30),
    transitionEffect: z
      .enum(["none", "fade", "slide", "wipe", "zoom"])
      .default("fade"),
    transitionDurationMs: z.number().int().min(0).max(10_000).default(500),
  })
  .strict()

const oidcSettingsSchema = z
  .object({
    enabled: z.boolean().default(false),
    provider: z
      .enum(["oidc", "authentik", "keycloak", "google", "microsoft-entra"])
      .default("oidc"),
    connectionMode: z.enum(["discovery", "manual"]).default("discovery"),
    configurationUrl: z.string().trim().max(2048).default(""),
    issuer: z.string().trim().max(2048).default(""),
    authorizationUrl: z.string().trim().max(2048).default(""),
    tokenUrl: z.string().trim().max(2048).default(""),
    userinfoUrl: z.string().trim().max(2048).default(""),
    jwksUrl: z.string().trim().max(2048).default(""),
    logoutUrl: z.string().trim().max(2048).default(""),
    clientId: z.string().trim().max(512).default(""),
    redirectUri: z.string().trim().max(2048).default(""),
    roleClaim: z.string().trim().max(120).default("roles"),
    roleMap: z
      .record(z.string().trim().min(1).max(200), roleSchema)
      .default({}),
    groupClaim: z.string().trim().max(120).default(""),
    groupMap: z
      .record(z.string().trim().min(1).max(200), z.string().uuid())
      .default({}),
    defaultRole: roleSchema.default("viewer"),
    clientSecret: z.string().max(4096).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (!value.enabled) return
    if (!value.issuer) {
      context.addIssue({
        code: "custom",
        path: ["issuer"],
        message: "L’émetteur OIDC est requis.",
      })
    }
    if (
      value.connectionMode === "manual" &&
      (!value.authorizationUrl ||
        !value.tokenUrl ||
        !value.userinfoUrl ||
        !value.jwksUrl)
    ) {
      context.addIssue({
        code: "custom",
        path: ["authorizationUrl"],
        message:
          "La configuration manuelle requiert les URL Authorize, Token, Userinfo et JWKS.",
      })
    }
    if (!value.clientId) {
      context.addIssue({
        code: "custom",
        path: ["clientId"],
        message: "Le Client ID est requis.",
      })
    }
    if (!value.redirectUri) {
      context.addIssue({
        code: "custom",
        path: ["redirectUri"],
        message: "L’URI de retour est requise.",
      })
    }
    if (!value.roleClaim && Object.keys(value.roleMap).length === 0) {
      context.addIssue({
        code: "custom",
        path: ["roleMap"],
        message: "Configurez un claim de rôle ou un rôle par défaut explicite.",
      })
    }
  })

const securitySettingsSchema = z
  .object({
    oidc: oidcSettingsSchema.default({
      enabled: false,
      provider: "oidc",
      connectionMode: "discovery",
      configurationUrl: "",
      issuer: "",
      authorizationUrl: "",
      tokenUrl: "",
      userinfoUrl: "",
      jwksUrl: "",
      logoutUrl: "",
      clientId: "",
      redirectUri: "",
      roleClaim: "roles",
      roleMap: {},
      groupClaim: "",
      groupMap: {},
      defaultRole: "viewer",
    }),
  })
  .strict()

const defaultBroadcastSettings = {
  defaultItemDurationSeconds: 30,
  heartbeatIntervalSeconds: 30,
  transitionEffect: "fade" as const,
  transitionDurationMs: 500,
}

const updatePayloadSchema = z.object({
  version: z.string().regex(/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
  publishedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  downloadUrl: z.string().url(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
  releaseNotes: z.string().max(100_000).default(""),
  platform: z
    .enum(["win32-x64", "linux-x64", "darwin-arm64", "darwin-x64"])
    .optional(),
})

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
    return `{${entries.join(",")}}`
  }
  return JSON.stringify(value)
}

function safeArtifactUrl(value: string) {
  const url = new URL(value)
  return (
    url.protocol === "https:" && !url.username && !url.password && !url.hash
  )
}

const logInputSchema = z.object({
  level: z.enum(["debug", "info", "warn", "error"]),
  source: z.string().trim().min(1).max(120),
  message: z.string().trim().min(1).max(10_000),
  context: z.record(z.string(), z.unknown()).default({}),
})

function redactLogContext(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactLogContext)
  if (!value || typeof value !== "object") return value
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      /authorization|password|token|secret|credential|private.?key|nonce|pin/i.test(
        key,
      )
        ? "[REDACTED]"
        : redactLogContext(item),
    ]),
  )
}

function redactLogMessage(message: string) {
  return message.replace(
    /\b(authorization|bearer|password|token|secret|credential)\b(\s*[:=]\s*|\s+)([^\s,;]+)/gi,
    "$1$2[REDACTED]",
  )
}

const instanceNameSettingSchema = z.string().trim().max(120)
const localeSettingSchema = z.enum(["fr", "en"])
const timeZoneSettingSchema = z.string().trim().max(100)
const weatherLocationSettingSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string().trim().min(1).max(120),
    country: z.string().trim().min(1).max(120),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  })
  .strict()
  .nullable()
const logoBannerSettingSchema = z
  .object({
    enabled: z.boolean().default(false),
    caption: z.string().max(2000).default(""),
    logos: z
      .array(
        z.object({
          assetId: z.string().trim().min(1).max(128),
          position: z.number().int().min(0).max(49),
        }),
      )
      .max(50)
      .default([]),
  })
  .superRefine((value, context) => {
    const ids = value.logos.map((logo) => logo.assetId)
    if (new Set(ids).size !== ids.length) {
      context.addIssue({
        code: "custom",
        path: ["logos"],
        message: "Un logo ne peut apparaître qu’une seule fois.",
      })
    }
    const positions = value.logos.map((logo) => logo.position)
    if (new Set(positions).size !== positions.length) {
      context.addIssue({
        code: "custom",
        path: ["logos"],
        message: "Chaque logo doit avoir une position distincte.",
      })
    }
  })

function validateTimeZone(
  timeZone: string | undefined,
  context: z.RefinementCtx,
) {
  if (!timeZone) return
  try {
    new Intl.DateTimeFormat("en", { timeZone })
  } catch {
    context.addIssue({
      code: "custom",
      path: ["timeZone"],
      message: "Le fuseau horaire n’est pas reconnu.",
    })
  }
}

const generalSettingSchema = z
  .object({
    instanceName: instanceNameSettingSchema.default(""),
    locale: localeSettingSchema.default("fr"),
    timeZone: timeZoneSettingSchema.default(""),
    weatherLocation: weatherLocationSettingSchema.default(null),
    logoBanner: logoBannerSettingSchema.default({
      enabled: false,
      caption: "",
      logos: [],
    }),
  })
  .strict()
  .superRefine((value, context) =>
    validateTimeZone(value.timeZone, context),
  )

const generalSettingPatchSchema = z
  .object({
    instanceName: instanceNameSettingSchema.optional(),
    locale: localeSettingSchema.optional(),
    timeZone: timeZoneSettingSchema.optional(),
    weatherLocation: weatherLocationSettingSchema.optional(),
    logoBanner: logoBannerSettingSchema.optional(),
  })
  .strict()
  .superRefine((value, context) =>
    validateTimeZone(value.timeZone, context),
  )

const allowedSystemKeys = new Set([
  "instance.general",
  "instance.broadcast",
  "instance.security",
  "alerts.config",
  "storage.policy",
])

function objectRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function isAllowedProviderUrl(
  value: string,
  nodeEnv: string,
  redirectUri = false,
) {
  try {
    const url = new URL(value)
    const loopback =
      url.hostname === "localhost" ||
      url.hostname === "127.0.0.1" ||
      url.hostname === "[::1]"
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.protocol !== "https:" &&
        !(nodeEnv !== "production" && loopback && url.protocol === "http:"))
    ) {
      return false
    }
    return !redirectUri || url.pathname === "/api/auth/oidc/callback"
  } catch {
    return false
  }
}

async function storageCapacityForInstance(
  app: FastifyInstance,
  instanceId: string,
) {
  const assets = await app.db.getRepository(Asset).find({
    where: { instanceId },
    select: { size: true },
  })
  const usedBytes = assets.reduce(
    (total, asset) => total + Number(asset.size),
    0,
  )
  return storageCapacity(app.config.importsDir, usedBytes)
}

async function setting(app: FastifyInstance, key: string, instanceId: string) {
  return app.db.getRepository(ResourceRecord).findOneBy({
    id: instanceResourceId(instanceId, key),
    kind: "setting",
    instanceId,
  })
}

async function saveSetting(
  app: FastifyInstance,
  key: string,
  name: string,
  data: Record<string, unknown>,
  instanceId: string,
  manager?: EntityManager,
) {
  const repository = manager
    ? manager.getRepository(ResourceRecord)
    : app.db.getRepository(ResourceRecord)
  const id = instanceResourceId(instanceId, key)
  const existing = await repository.findOneBy({
    id,
    kind: "setting",
    instanceId,
  })
  const now = new Date()
  return repository.save({
    id,
    instanceId,
    kind: "setting",
    name,
    data,
    version: existing ? existing.version + 1 : 1,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  })
}

function settingPermission(key: string, write: boolean) {
  if (key === "instance.general" || key === "instance.security") {
    return write ? "security:write" : "security:read"
  }
  if (key === "storage.policy") {
    return write ? "maintenance:write" : "operations:read"
  }
  return write ? "security:write" : "security:read"
}

function encryptedSecretFrom(value: unknown) {
  const encrypted = objectRecord(value)
  if (
    encrypted.version !== 1 ||
    typeof encrypted.ciphertext !== "string" ||
    typeof encrypted.iv !== "string" ||
    typeof encrypted.tag !== "string"
  ) {
    return null
  }
  return {
    version: 1 as const,
    ciphertext: encrypted.ciphertext,
    iv: encrypted.iv,
    tag: encrypted.tag,
  }
}

function publicOidcSettings(
  stored: unknown,
  environment: OidcConfig | null,
): Record<string, unknown> {
  if (environment) {
    return {
      enabled: true,
      provider: "oidc",
      connectionMode: environment.connectionMode,
      configurationUrl: environment.configurationUrl || "",
      issuer: environment.issuer,
      authorizationUrl: environment.authorizationUrl || "",
      tokenUrl: environment.tokenUrl || "",
      userinfoUrl: environment.userinfoUrl || "",
      jwksUrl: environment.jwksUrl || "",
      logoutUrl: environment.logoutUrl || "",
      clientId: environment.clientId,
      redirectUri: environment.redirectUri,
      roleClaim: environment.roleClaim,
      roleMap: environment.roleMap,
      groupClaim: environment.groupClaim || "",
      groupMap: environment.groupMap,
      defaultRole: environment.defaultRole || "",
      clientSecretConfigured: true,
      source: "environment",
      environmentOverride: true,
    }
  }
  const config = objectRecord(stored)
  const encrypted = encryptedSecretFrom(config.clientSecretEncrypted)
  return {
    enabled: config.enabled === true,
    provider: config.provider || "oidc",
    connectionMode: config.connectionMode === "manual" ? "manual" : "discovery",
    configurationUrl:
      typeof config.configurationUrl === "string"
        ? config.configurationUrl
        : "",
    issuer: typeof config.issuer === "string" ? config.issuer : "",
    authorizationUrl:
      typeof config.authorizationUrl === "string"
        ? config.authorizationUrl
        : "",
    tokenUrl: typeof config.tokenUrl === "string" ? config.tokenUrl : "",
    userinfoUrl:
      typeof config.userinfoUrl === "string" ? config.userinfoUrl : "",
    jwksUrl: typeof config.jwksUrl === "string" ? config.jwksUrl : "",
    logoutUrl: typeof config.logoutUrl === "string" ? config.logoutUrl : "",
    clientId: typeof config.clientId === "string" ? config.clientId : "",
    redirectUri:
      typeof config.redirectUri === "string" ? config.redirectUri : "",
    roleClaim:
      typeof config.roleClaim === "string" ? config.roleClaim : "roles",
    roleMap: objectRecord(config.roleMap),
    groupClaim: typeof config.groupClaim === "string" ? config.groupClaim : "",
    groupMap: objectRecord(config.groupMap),
    defaultRole:
      typeof config.defaultRole === "string" ? config.defaultRole : "viewer",
    clientSecretConfigured: Boolean(encrypted),
    source: "database",
    environmentOverride: false,
  }
}

async function saveOidcSettings(
  app: FastifyInstance,
  inputValue: unknown,
  instanceId: string,
) {
  if (app.config.oidc) {
    throw new AppError(
      409,
      "OIDC_CONFIG_ENV_MANAGED",
      "La configuration OIDC est gérée par l’environnement du serveur.",
    )
  }
  const input = securitySettingsSchema.parse(inputValue)
  const oidc = input.oidc
  if (
    oidc.enabled &&
    (!isAllowedProviderUrl(oidc.issuer, app.config.nodeEnv) ||
      !isAllowedProviderUrl(oidc.redirectUri, app.config.nodeEnv, true) ||
      [
        oidc.configurationUrl,
        oidc.authorizationUrl,
        oidc.tokenUrl,
        oidc.userinfoUrl,
        oidc.jwksUrl,
        oidc.logoutUrl,
      ]
        .filter(Boolean)
        .some((url) => !isAllowedProviderUrl(url, app.config.nodeEnv)))
  ) {
    throw new AppError(
      400,
      "OIDC_URL_INVALID",
      "L’émetteur et l’URI de retour doivent être des URL HTTPS valides (HTTP loopback est autorisé uniquement hors production).",
    )
  }
  const existing = await setting(app, "instance.security", instanceId)
  const previousOidc = objectRecord(objectRecord(existing?.data).oidc)
  const previousEncrypted = encryptedSecretFrom(
    previousOidc.clientSecretEncrypted,
  )
  const providedSecret = oidc.clientSecret?.trim()
  const clientSecretEncrypted = providedSecret
    ? encryptStoredSecret(
        providedSecret,
        app.config.sessionSecret,
        "oidc-client-secret",
      )
    : previousEncrypted
  if (oidc.enabled && !clientSecretEncrypted) {
    throw new AppError(
      400,
      "OIDC_CLIENT_SECRET_REQUIRED",
      "Le secret client OIDC doit être renseigné avant l’activation.",
    )
  }
  const publicConfig = { ...oidc }
  delete publicConfig.clientSecret
  const settingInstanceId = DEFAULT_INSTANCE_ID
  const record = await saveSetting(
    app,
    "instance.security",
    "Réglages d’accès et de sécurité",
    {
      oidc: {
        ...publicConfig,
        clientSecretEncrypted,
        configuredAt: new Date().toISOString(),
      },
    },
    settingInstanceId,
  )
  return record
}

async function validateStorageQuota(
  app: FastifyInstance,
  instanceId: string,
  quotaBytes: number,
) {
  const capacity = await storageCapacityForInstance(app, instanceId)
  if (quotaBytes > capacity.quotaLimitBytes) {
    throw new AppError(
      400,
      "STORAGE_QUOTA_EXCEEDS_CAPACITY",
      `Le quota dépasse la limite actuellement allouable de ${capacity.quotaLimitBytes} octets.`,
      {
        quotaBytes: `La limite actuelle est de ${capacity.quotaLimitBytes} octets.`,
      },
    )
  }
  return capacity
}

export async function registerOperationsRoutes(app: FastifyInstance) {
  await registerReportRoutes(app)
  const verifiedUpdateCandidates =
    new Map<string, z.infer<typeof updatePayloadSchema>>()
  const resources = app.db.getRepository(ResourceRecord)
  const logs = app.db.getRepository(LogEntry)
  const audits = app.db.getRepository(Audit)
  const operationsRead = requirePermission("operations:read")
  const desktopMonitoringRead =
    requireDesktopMonitorOrPermission("operations:read")
  let evaluatingAlerts = false
  let managedUpdateInProgress = false
  const scheduleManagedRestart = (reply: FastifyReply) => {
    reply.raw.once("finish", () => {
      const timer = setTimeout(() => {
        void app
          .close()
          .then(() => {
            process.exitCode = 75
          })
          .catch((error: unknown) => {
            app.log.error({ err: error }, "Managed update restart failed.")
            process.exitCode = 1
          })
      }, 300)
      timer.unref()
    })
  }

  async function evaluateOperationalAlerts(instanceId: string) {
    if (evaluatingAlerts) return
    evaluatingAlerts = true
    try {
      const [
        screenRecords,
        assetRecords,
        alertPolicy,
        storagePolicy,
        broadcast,
      ] =
        await Promise.all([
          resources.findBy({ kind: "screen", instanceId }),
          app.db.getRepository(Asset).findBy({ instanceId }),
          setting(app, "alerts.config", instanceId),
          setting(app, "storage.policy", instanceId),
          setting(app, "instance.broadcast", instanceId),
        ])
      const config = alertConfigSchema.parse({
        ...defaultAlertConfig,
        ...alertPolicy?.data,
      })
      const heartbeatIntervalSeconds = effectiveHeartbeatIntervalSeconds(
        broadcast?.data,
      )
      const active = new Map<string, Record<string, unknown>>()
      const alertEvaluationTime = Date.now()
      for (const storedScreen of screenRecords) {
        const screen = withEffectiveScreenStatus(
          storedScreen,
          heartbeatIntervalSeconds,
        )
        if (screen.data.status !== "offline") continue
        const heartbeat =
          typeof storedScreen.data.lastHeartbeatAt === "string"
            ? Date.parse(storedScreen.data.lastHeartbeatAt)
            : Number.NaN
        if (
          storedScreen.data.status !== "offline" &&
          Number.isFinite(heartbeat) &&
          alertEvaluationTime - heartbeat <=
            Number(config.offlineAfterSeconds) * 1000
        ) {
          continue
        }
        const code = `screen-offline:${screen.id}`
        const id = createHash("sha256")
          .update(`digital-kiosk-generated-alert:${instanceId}:${code}`)
          .digest("hex")
          .slice(0, 32)
        active.set(id, {
          code,
          name: `Écran hors ligne · ${screen.name}`,
          severity: "warning",
          status: "new",
          generated: true,
          screenId: screen.id,
          description: "Aucun heartbeat récent n’a été reçu de cet écran.",
        })
      }

      const quotaBytes = Number(
        storagePolicy?.data.quotaBytes || app.config.storageQuotaBytes,
      )
      const usedBytes = assetRecords.reduce(
        (sum, asset) => sum + Number(asset.size || 0),
        0,
      )
      const storagePercent = quotaBytes > 0 ? (usedBytes / quotaBytes) * 100 : 0
      if (storagePercent >= Number(config.storageWarningPercent)) {
        const code = "storage-threshold"
        const id = createHash("sha256")
          .update(`digital-kiosk-generated-alert:${instanceId}:${code}`)
          .digest("hex")
          .slice(0, 32)
        active.set(id, {
          code,
          name: "Seuil de stockage dépassé",
          severity: "warning",
          status: "new",
          generated: true,
          usedBytes,
          quotaBytes,
          storagePercent: Math.round(storagePercent * 10) / 10,
        })
      }

      const generated = await resources.findBy({ kind: "alert", instanceId })
      const now = new Date()
      for (const [id, data] of active) {
        const existing = generated.find((item) => item.id === id)
        if (existing?.data.deletedAt) continue
        const oldStatus = existing?.data.status
        const silenceExpired =
          oldStatus === "silenced" &&
          Date.parse(String(existing?.data.silencedUntil || "")) <= Date.now()
        const status =
          oldStatus && oldStatus !== "resolved" && !silenceExpired
            ? oldStatus
            : "new"
        await resources.save({
          id,
          instanceId,
          kind: "alert",
          name: String(data.name || data.code),
          data: {
            ...(existing?.data || {}),
            ...data,
            status,
            ...(status === "new" ? { openedAt: now.toISOString() } : {}),
          },
          version: (existing?.version || 0) + 1,
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        })
      }
      const activeIds = new Set(active.keys())
      for (const record of generated) {
        if (activeIds.has(record.id)) continue
        if (record.data.generated === true && record.data.deletedAt) {
          await resources.remove(record)
          continue
        }
        if (record.data.generated !== true || record.data.status === "resolved")
          continue
        record.data = {
          ...record.data,
          status: "resolved",
          resolvedAt: now.toISOString(),
        }
        record.version += 1
        record.updatedAt = now
        await resources.save(record)
      }
    } finally {
      evaluatingAlerts = false
    }
  }

  async function evaluateAllOperationalAlerts() {
    const instances = await app.db.getRepository(Instance).find()
    for (const instance of instances) {
      await evaluateOperationalAlerts(instance.id)
    }
  }

  const alertScheduler = setInterval(() => {
    void evaluateAllOperationalAlerts().catch((error: unknown) => {
      app.log.error(
        {
          errorCode:
            error instanceof AppError ? error.code : "ALERT_EVALUATION_FAILED",
        },
        "Operational alert evaluation failed",
      )
    })
  }, 60_000)
  alertScheduler.unref()
  app.addHook("onClose", async () => clearInterval(alertScheduler))
  void evaluateAllOperationalAlerts().catch((error: unknown) => {
    app.log.error(
      {
        errorCode:
          error instanceof AppError ? error.code : "ALERT_EVALUATION_FAILED",
      },
      "Initial operational alert evaluation failed",
    )
  })

  async function getGithubAbout(): Promise<GithubAbout> {
    if (githubAboutCache && githubAboutCache.expiresAt > Date.now()) {
      return githubAboutCache.value
    }

    const headers = new Headers({
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Digital-Kiosk-Admin",
    })
    if (app.config.githubToken) {
      headers.set("Authorization", `Bearer ${app.config.githubToken}`)
    }
    const fetchGithub = async (path: string, allowMissing = false) => {
      const response = await fetch(
        `${githubApiRoot}/repos/${githubRepository}${path}`,
        { headers, signal: AbortSignal.timeout(5000) },
      )
      if (allowMissing && response.status === 404) return null
      if (!response.ok) {
        throw new AppError(
          503,
          "GITHUB_ABOUT_UNAVAILABLE",
          `GitHub a refusé la requête (${response.status}).`,
        )
      }
      return response.json() as Promise<Record<string, unknown>>
    }

    const [repository, releaseResult] = await Promise.all([
      fetchGithub(""),
      fetchGithub("/releases/latest", true),
    ])
    if (!repository) {
      throw new AppError(
        503,
        "GITHUB_ABOUT_UNAVAILABLE",
        "Les informations du dépôt GitHub sont indisponibles.",
      )
    }
    let views: GithubAbout["views"] = null
    let viewsUnavailableReason: string | null = null
    if (app.config.githubToken) {
      try {
        const traffic = await fetchGithub("/traffic/views")
        if (traffic) {
          if (
            typeof traffic.count !== "number" ||
            typeof traffic.uniques !== "number"
          ) {
            throw new AppError(
              503,
              "GITHUB_ABOUT_UNAVAILABLE",
              "GitHub n’a pas renvoyé de statistiques de vues valides.",
            )
          }
          const totals = traffic.count
          const unique = traffic.uniques
          views = { total: totals, unique }
        }
      } catch (error) {
        viewsUnavailableReason =
          error instanceof AppError
            ? error.message
            : "Les statistiques de trafic GitHub n’ont pas pu être récupérées."
      }
    } else {
      viewsUnavailableReason =
        "Les vues GitHub nécessitent un jeton serveur autorisé à lire les statistiques du dépôt."
    }
    const release =
      releaseResult &&
      typeof releaseResult.tag_name === "string" &&
      typeof releaseResult.html_url === "string"
        ? {
            name:
              typeof releaseResult.name === "string"
                ? releaseResult.name
                : releaseResult.tag_name,
            tag: releaseResult.tag_name,
            publishedAt:
              typeof releaseResult.published_at === "string"
                ? releaseResult.published_at
                : null,
            body:
              typeof releaseResult.body === "string" ? releaseResult.body : "",
            url: releaseResult.html_url,
          }
        : null
    if (
      typeof repository.stargazers_count !== "number" ||
      typeof repository.forks_count !== "number"
    ) {
      throw new AppError(
        503,
        "GITHUB_ABOUT_UNAVAILABLE",
        "GitHub n’a pas renvoyé les compteurs du dépôt.",
      )
    }
    if (
      releaseResult &&
      (typeof releaseResult.tag_name !== "string" ||
        typeof releaseResult.html_url !== "string")
    ) {
      throw new AppError(
        503,
        "GITHUB_ABOUT_UNAVAILABLE",
        "GitHub n’a pas renvoyé une release valide.",
      )
    }
    const value: GithubAbout = {
      stars: repository.stargazers_count,
      forks: repository.forks_count,
      views,
      viewsUnavailableReason,
      release,
      maintainers: projectMaintainers,
      repositoryUrl: `https://github.com/${githubRepository}`,
    }
    githubAboutCache = {
      expiresAt: Date.now() + githubCacheTtlMs,
      value,
    }
    return value
  }

  app.get(
    "/api/about",
    { preHandler: requirePermission("dashboard:read") },
    async () => {
      try {
        const [packages, applicationVersion] = await Promise.all([
          readNodePackages(),
          readProjectVersion(),
        ])
        let github: GithubAbout | null = null
        let githubUnavailableReason: string | null = null
        try {
          github = await getGithubAbout()
        } catch (error) {
          githubUnavailableReason =
            error instanceof AppError
              ? error.message
              : "Les informations GitHub n’ont pas pu être récupérées."
          app.log.warn({ err: error }, "GitHub About metadata unavailable")
        }
        return {
          project: {
            name: "Digital Kiosk",
            description:
              "Plateforme open-source de gestion, de programmation et de diffusion d’affichages numériques.",
            repository:
              github?.repositoryUrl || `https://github.com/${githubRepository}`,
          },
          applicationVersion,
          buildVersion:
            process.env.BUILD_VERSION ||
            process.env.GITHUB_SHA?.slice(0, 12) ||
            "local",
          nodeVersion: process.version,
          packages,
          github,
          githubUnavailableReason,
        }
      } catch (error) {
        if (error instanceof AppError) throw error
        app.log.error({ err: error }, "About metadata unavailable")
        throw new AppError(
          503,
          "ABOUT_METADATA_UNAVAILABLE",
          "Les informations du projet sont temporairement indisponibles.",
        )
      }
    },
  )

  app.get("/api/settings", async (request) => {
    const instanceId =
      request.auth?.activeInstanceId ||
      request.apiKeyAuth?.instanceId ||
      request.deviceAuth?.instanceId ||
      DEFAULT_INSTANCE_ID
    const [general, security] = await Promise.all([
      setting(app, "instance.general", instanceId),
      setting(app, "instance.security", DEFAULT_INSTANCE_ID),
    ])
    const storedOidc = objectRecord(objectRecord(security?.data).oidc)
    const smtp = await setting(app, "ops.smtp", instanceId)
    return {
      instanceName: general?.data.instanceName || null,
      locale: general?.data.locale || "fr",
      timeZone: general?.data.timeZone || null,
      weatherLocation: general?.data.weatherLocation || null,
      capabilities: {
        weatherProvider: true,
        oidc:
          app.config.oidc !== null ||
          (storedOidc.enabled === true &&
            Boolean(encryptedSecretFrom(storedOidc.clientSecretEncrypted))),
        smtp: Boolean(smtp),
        customRoles: true,
        pairingV2: true,
      },
    }
  })

  app.get(
    "/api/activity",
    { preHandler: requirePermission("dashboard:read") },
    async (request) => ({
      records: await audits.find({
        where: { instanceId: requireActiveInstance(request) },
        order: { createdAt: "DESC" },
        take: 50,
      }),
    }),
  )

  app.get(
    "/api/monitoring/system-usage",
    { preHandler: desktopMonitoringRead },
    async () => {
      const memory = process.memoryUsage()
      return {
        process: {
          rssBytes: memory.rss,
          heapUsedBytes: memory.heapUsed,
          heapTotalBytes: memory.heapTotal,
          uptimeSeconds: process.uptime(),
        },
        host: {
          cpuCount: cpus().length,
          loadAverage: loadavg(),
          freeMemoryBytes: freemem(),
          totalMemoryBytes: totalmem(),
          uptimeSeconds: uptime(),
        },
        measuredAt: new Date().toISOString(),
      }
    },
  )

  app.get(
    "/api/monitoring/fleet",
    { preHandler: desktopMonitoringRead },
    async (request) => {
      const instanceId = requireActiveInstance(request)
      const [storedScreens, broadcast] = await Promise.all([
        resources.findBy({ kind: "screen", instanceId }),
        setting(app, "instance.broadcast", instanceId),
      ])
      const interval = effectiveHeartbeatIntervalSeconds(broadcast?.data)
      const screens = storedScreens.map((screen) =>
        withEffectiveScreenStatus(screen, interval),
      )
      const totals = {
        online: 0,
        degraded: 0,
        offline: 0,
        pending: 0,
        total: screens.length,
      }
      for (const screen of screens) {
        const status = String(
          screen.data.status || "pending",
        ) as keyof typeof totals
        if (status in totals && status !== "total") totals[status] += 1
        else totals.pending += 1
      }
      return totals
    },
  )

  app.get(
    "/api/monitoring/connected-clients",
    { preHandler: desktopMonitoringRead },
    async (request) => {
      const instanceId = requireActiveInstance(request)
      const [storedScreens, broadcast] = await Promise.all([
        resources.findBy({ kind: "screen", instanceId }),
        setting(app, "instance.broadcast", instanceId),
      ])
      const interval = effectiveHeartbeatIntervalSeconds(broadcast?.data)
      const screens = storedScreens.map((screen) =>
        withEffectiveScreenStatus(screen, interval),
      )
      return {
        records: screens
          .filter((screen) => screen.data.status === "online")
          .map((screen) => ({
            id: screen.id,
            name: screen.name,
            status: screen.data.status,
            lastHeartbeatAt: screen.data.lastHeartbeatAt || null,
            platform: screen.data.platform || null,
          })),
      }
    },
  )

  app.get(
    "/api/monitoring/connected-users",
    { preHandler: desktopMonitoringRead },
    async (request) => {
      const activeInstanceId = requireActiveInstance(request)
      const now = new Date()
      const recentlyActiveSince = new Date(now.getTime() - 5 * 60_000)
      const sessions = await app.db.getRepository(Session).find({
        where: [
          {
            activeInstanceId,
            expiresAt: MoreThanOrEqual(now),
            lastSeenAt: MoreThanOrEqual(recentlyActiveSince),
          },
          {
            activeInstanceId: IsNull(),
            expiresAt: MoreThanOrEqual(now),
            lastSeenAt: MoreThanOrEqual(recentlyActiveSince),
          },
        ],
        order: { lastSeenAt: "DESC" },
      })
      const usernames = [
        ...new Set(sessions.map((session) => session.username)),
      ]
      if (usernames.length === 0) return { records: [] }

      const users = await app.db.getRepository(User).find({
        where: { username: In(usernames), disabled: false },
      })
      const usersByName = new Map(users.map((user) => [user.username, user]))
      const latestSessions = new Map<string, typeof sessions[number]>()
      for (const session of sessions) {
        if (!latestSessions.has(session.username)) {
          latestSessions.set(session.username, session)
        }
      }
      return {
        records: [...latestSessions.entries()]
          .flatMap(([username, session]) => {
            const user = usersByName.get(username)
            if (!user) return []
            return [
              {
                username,
                displayName: user.displayName,
                role: user.role,
                lastSeenAt: session.lastSeenAt,
              },
            ]
          })
          .sort((left, right) =>
            left.displayName.localeCompare(right.displayName),
          ),
      }
    },
  )

  app.get("/api/ops/sla", { preHandler: operationsRead }, async (request) => {
    const instanceId = requireActiveInstance(request)
    const [storedScreens, broadcast] = await Promise.all([
      resources.findBy({ kind: "screen", instanceId }),
      setting(app, "instance.broadcast", instanceId),
    ])
    const interval = effectiveHeartbeatIntervalSeconds(broadcast?.data)
    const screens = storedScreens.map((screen) =>
      withEffectiveScreenStatus(screen, interval),
    )
    const online = screens.filter(
      (screen) => screen.data.status === "online",
    ).length
    return {
      totalScreens: screens.length,
      onlineScreens: online,
      observedAvailabilityPercent: screens.length
        ? (online / screens.length) * 100
        : null,
      note: "Mesure instantanée tant qu’aucun historique SLA agrégé n’est disponible.",
      measuredAt: new Date().toISOString(),
    }
  })

  app.get(
    "/api/alerts/config",
    { preHandler: operationsRead },
    async (request) => {
      const saved = await setting(
        app,
        "alerts.config",
        requireActiveInstance(request),
      )
      return {
        config: alertConfigSchema.parse({
          ...defaultAlertConfig,
          ...saved?.data,
        }),
      }
    },
  )

  app.put(
    "/api/alerts/config",
    { preHandler: requirePermission("alerts:write") },
    async (request) => {
      const config = alertConfigSchema.parse(request.body)
      const instanceId = requireActiveInstance(request)
      const record = await saveSetting(
        app,
        "alerts.config",
        "Configuration des alertes",
        config,
        instanceId,
      )
      await audit(request, "update", "alert-config", record.id, "success")
      return { config: record.data }
    },
  )

  app.get(
    "/api/alerts",
    { preHandler: requirePermission("alerts:read") },
    async (request) => {
      const query = paginationSchema.parse(request.query || {})
      const instanceId = requireActiveInstance(request)
      const records = await resources.find({
        where: { kind: "alert", instanceId },
        order: { updatedAt: "DESC" },
      })
      const visibleRecords = records.filter((record) => !record.data.deletedAt)
      return {
        records: visibleRecords.slice(query.offset, query.offset + query.limit),
        meta: {
          limit: query.limit,
          offset: query.offset,
          total: visibleRecords.length,
        },
      }
    },
  )

  app.delete(
    "/api/alerts/:alertId",
    { preHandler: requirePermission("alerts:write") },
    async (request) => {
      const { alertId } = request.params as { alertId: string }
      const alert = await resources.findOneBy({
        id: alertId,
        kind: "alert",
        instanceId: requireActiveInstance(request),
      })
      if (!alert)
        throw new AppError(404, "ALERT_NOT_FOUND", "Alerte introuvable.")
      alert.data = {
        ...alert.data,
        status: "deleted",
        deletedAt: new Date().toISOString(),
      }
      alert.version += 1
      alert.updatedAt = new Date()
      await resources.save(alert)
      await audit(request, "delete", "alert", alertId, "success")
      return { removed: true }
    },
  )

  for (const action of ["ack", "silence", "resolve"] as const) {
    app.post(
      `/api/alerts/:alertId/${action}`,
      { preHandler: requirePermission("alerts:write") },
      async (request) => {
        const { alertId } = request.params as { alertId: string }
        const alert = await resources.findOneBy({
          id: alertId,
          kind: "alert",
          instanceId: requireActiveInstance(request),
        })
        if (!alert)
          throw new AppError(404, "ALERT_NOT_FOUND", "Alerte introuvable.")
        if (alert.data.deletedAt)
          throw new AppError(404, "ALERT_NOT_FOUND", "Alerte introuvable.")
        const actor = requireSession(request).user.username
        alert.data = {
          ...alert.data,
          status:
            action === "ack"
              ? "in-progress"
              : action === "silence"
                ? "silenced"
                : "resolved",
          [`${action}By`]: actor,
          [`${action}At`]: new Date().toISOString(),
          ...(action === "silence"
            ? {
                silencedUntil: new Date(Date.now() + 60 * 60_000).toISOString(),
              }
            : {}),
        }
        alert.version += 1
        alert.updatedAt = new Date()
        await resources.save(alert)
        await audit(request, action, "alert", alert.id, "success")
        return { record: alert }
      },
    )
  }

  app.get(
    "/api/logs",
    { preHandler: requirePermission("logs:read") },
    async (request) => {
      const query = paginationSchema
        .extend({
          level: z.enum(["debug", "info", "warn", "error"]).optional(),
          source: z.string().max(120).optional(),
          from: z.string().datetime().optional(),
          to: z.string().datetime().optional(),
        })
        .refine(
          (value) =>
            !value.from ||
            !value.to ||
            Date.parse(value.from) < Date.parse(value.to),
          {
            path: ["to"],
            message: "La date de fin doit être postérieure à la date de début.",
          },
        )
        .parse(request.query || {})
      const instanceId = requireActiveInstance(request)
      const createdAt =
        query.from && query.to
          ? And(
              MoreThanOrEqual(new Date(query.from)),
              LessThan(new Date(query.to)),
            )
          : query.from
            ? MoreThanOrEqual(new Date(query.from))
            : query.to
              ? LessThan(new Date(query.to))
              : undefined
      const sourceFilter = query.source
        ? ILike(`%${query.source.replace(/[%_]/g, "\\$&")}%`)
        : undefined
      const searchFilter = ILike(
        `%${query.search?.replace(/[%_]/g, "\\$&") || ""}%`,
      )
      const where = query.search
        ? [
            {
              instanceId,
              ...(query.level ? { level: query.level } : {}),
              ...(sourceFilter ? { source: sourceFilter } : {}),
              ...(createdAt ? { createdAt } : {}),
              message: searchFilter,
            },
            {
              instanceId,
              ...(query.level ? { level: query.level } : {}),
              ...(createdAt ? { createdAt } : {}),
              source: sourceFilter
                ? And(sourceFilter, searchFilter)
                : searchFilter,
            },
          ]
        : {
            instanceId,
            ...(query.level ? { level: query.level } : {}),
            ...(sourceFilter ? { source: sourceFilter } : {}),
            ...(createdAt ? { createdAt } : {}),
          }
      const [records, total] = await logs.findAndCount({
        where,
        order: { createdAt: "DESC" },
        take: query.limit,
        skip: query.offset,
      })
      return {
        records,
        meta: { limit: query.limit, offset: query.offset, total },
      }
    },
  )

  app.post("/api/logs", async (request, reply) => {
    if (!request.auth && !request.deviceAuth) {
      throw new AppError(401, "AUTH_REQUIRED", "Authentification requise.")
    }
    const input = logInputSchema.parse(request.body)
    const instanceId = requireActiveInstance(request)
    const now = new Date()
    const source = request.deviceAuth
      ? `player:${request.deviceAuth.screenId}:${input.source}`.slice(0, 120)
      : input.source
    const context = redactLogContext({
      ...input.context,
      ...(request.deviceAuth ? { screenId: request.deviceAuth.screenId } : {}),
    }) as Record<string, unknown>
    const record = await logs.save({
      id: randomUUID(),
      instanceId,
      ...input,
      source,
      message: redactLogMessage(input.message),
      context,
      createdAt: now,
    })
    await logs.delete({
      instanceId,
      createdAt: LessThan(new Date(now.getTime() - 30 * 24 * 60 * 60_000)),
    })
    const logCount = await logs.countBy({ instanceId })
    if (logCount > 100_000) {
      const oldest = await logs.find({
        where: { instanceId },
        order: { createdAt: "ASC" },
        take: logCount - 100_000,
        select: { id: true },
      })
      if (oldest.length) await logs.delete(oldest.map((entry) => entry.id))
    }
    return reply.code(201).send({ record })
  })

  app.delete(
    "/api/logs",
    { preHandler: requirePermission("maintenance:write") },
    async (request) => {
      const result = await logs.delete({
        instanceId: requireActiveInstance(request),
      })
      await audit(request, "purge", "logs", null, "success")
      return { removed: true, result }
    },
  )

  app.get(
    "/api/audit",
    { preHandler: requirePermission("security:read") },
    async (request) => {
      const query = paginationSchema.parse(request.query || {})
      const instanceId = requireActiveInstance(request)
      const [records, total] = await audits.findAndCount({
        where: { instanceId },
        order: { createdAt: "DESC" },
        take: query.limit,
        skip: query.offset,
      })
      return {
        records,
        meta: { limit: query.limit, offset: query.offset, total },
      }
    },
  )

  app.get(
    "/api/system/kv/:key",
    {
      preHandler: async (request) => {
        const { key } = request.params as { key: string }
        if (!allowedSystemKeys.has(key))
          throw new AppError(404, "KEY_NOT_ALLOWED", "Clé système non exposée.")
        await requirePermission(settingPermission(key, false))(request)
      },
    },
    async (request) => {
      const { key } = request.params as { key: string }
      if (!allowedSystemKeys.has(key))
        throw new AppError(404, "KEY_NOT_ALLOWED", "Clé système non exposée.")
      const settingInstanceId =
        key === "instance.security"
          ? DEFAULT_INSTANCE_ID
          : requireActiveInstance(request)
      const storedValue = (await setting(app, key, settingInstanceId))?.data
      const value =
        storedValue ??
        (key === "storage.policy"
          ? {
              maxUploadBytes: app.config.maxUploadBytes,
              quotaBytes: app.config.storageQuotaBytes,
              retentionDays: DEFAULT_OFFLINE_RETENTION_DAYS,
              storage: "local",
            }
          : key === "instance.broadcast"
            ? defaultBroadcastSettings
            : key === "instance.security"
              ? { oidc: publicOidcSettings(null, app.config.oidc) }
              : null)
      if (key === "instance.security") {
        const security = objectRecord(value)
        return {
          key,
          value: {
            ...security,
            oidc: publicOidcSettings(
              objectRecord(security.oidc),
              app.config.oidc,
            ),
          },
        }
      }
      if (key === "instance.broadcast") {
        return {
          key,
          value: broadcastSettingsSchema.parse(value),
        }
      }
      return { key, value }
    },
  )

  app.put(
    "/api/system/kv/:key",
    {
      preHandler: async (request) => {
        const { key } = request.params as { key: string }
        if (!allowedSystemKeys.has(key))
          throw new AppError(404, "KEY_NOT_ALLOWED", "Clé système non exposée.")
        await requirePermission(settingPermission(key, true))(request)
      },
    },
    async (request) => {
      const { key } = request.params as { key: string }
      if (!allowedSystemKeys.has(key))
        throw new AppError(404, "KEY_NOT_ALLOWED", "Clé système non exposée.")
      const instanceId = requireActiveInstance(request)
      if (key === "instance.security" && instanceId !== DEFAULT_INSTANCE_ID) {
        throw new AppError(
          403,
          "OIDC_CONFIG_DEFAULT_INSTANCE_ONLY",
          "La configuration OIDC globale doit être modifiée depuis l’instance principale.",
        )
      }
      let value: Record<string, unknown> = {}
      if (key === "instance.general") {
        const existing = await setting(app, key, instanceId)
        const submitted = generalSettingPatchSchema.parse(request.body)
        value = {
          ...generalSettingSchema.parse({}),
          ...objectRecord(existing?.data),
          ...submitted,
        }
        const logoBanner = objectRecord(submitted.logoBanner)
        const logos =
          submitted.logoBanner && Array.isArray(logoBanner.logos)
            ? logoBanner.logos.map(objectRecord)
            : []
        const assetIds = logos.map((logo) => String(logo.assetId))
        if (assetIds.length) {
          const assets = await app.db.getRepository(Asset).find({
            where: { id: In(assetIds), instanceId },
            select: { id: true, mime: true, status: true },
          })
          if (
            assets.length !== assetIds.length ||
            assets.some(
              (asset) =>
                !asset.mime.startsWith("image/") || asset.status !== "ready",
            )
          ) {
            throw new AppError(
              400,
              "INVALID_LOGO_BANNER_ASSET",
              "Le bandeau doit utiliser des images prêtes de la bibliothèque de cette instance.",
            )
          }
        }
      } else if (key === "instance.broadcast") {
        value = broadcastSettingsSchema.parse(request.body)
      } else if (key === "storage.policy") {
        value = storagePolicySchema.parse(request.body)
        await validateStorageQuota(app, instanceId, Number(value.quotaBytes))
      } else if (key !== "instance.security") {
        value = z.record(z.string(), z.unknown()).parse(request.body)
      }
      const record =
        key === "instance.security"
          ? await saveOidcSettings(app, request.body, DEFAULT_INSTANCE_ID)
          : key === "instance.general" &&
              String(value.instanceName || "").trim()
            ? await app.db.transaction(async (manager) => {
                const instanceName = String(value.instanceName).trim()
                const instances = manager.getRepository(Instance)
                const existingInstances = await instances.find()
                if (
                  existingInstances.some(
                    (instance) =>
                      instance.id !== instanceId &&
                      instance.name.trim().toLocaleLowerCase("en-US") ===
                        instanceName.toLocaleLowerCase("en-US"),
                  )
                ) {
                  throw new AppError(
                    409,
                    "INSTANCE_NAME_CONFLICT",
                    "Une instance porte déjà ce nom.",
                  )
                }
                const instance = await instances.findOneBy({ id: instanceId })
                if (!instance) {
                  throw new AppError(
                    404,
                    "INSTANCE_NOT_FOUND",
                    "L’instance active est introuvable.",
                  )
                }
                instance.name = instanceName
                instance.updatedAt = new Date()
                await instances.save(instance)
                return saveSetting(app, key, key, value, instanceId, manager)
              })
            : await saveSetting(app, key, key, value || {}, instanceId)
      await audit(request, "update", "system-setting", key, "success")
      return {
        key,
        value:
          key === "instance.security"
            ? {
                oidc: publicOidcSettings(
                  objectRecord(record.data.oidc),
                  app.config.oidc,
                ),
              }
            : record.data,
      }
    },
  )

  app.put(
    "/api/storage/policy",
    { preHandler: requirePermission("maintenance:write") },
    async (request) => {
      const input = z
        .object({
          maxUploadBytes: z
            .number()
            .int()
            .min(1_048_576)
            .max(10 * 1024 * 1024 * 1024),
          quotaBytes: z.number().int().min(1_048_576),
          retentionDays: z
            .number()
            .int()
            .min(1)
            .max(MAX_OFFLINE_RETENTION_DAYS)
            .default(DEFAULT_OFFLINE_RETENTION_DAYS),
        })
        .strict()
        .refine((value) => value.quotaBytes >= value.maxUploadBytes, {
          path: ["quotaBytes"],
          message:
            "Le quota doit être supérieur ou égal à la taille maximale d’un fichier.",
        })
        .parse(request.body)
      const instanceId = requireActiveInstance(request)
      await validateStorageQuota(app, instanceId, input.quotaBytes)
      const record = await saveSetting(
        app,
        "storage.policy",
        "Politique de stockage",
        {
          ...input,
          storage: "local",
        },
        instanceId,
      )
      await audit(request, "update", "storage-policy", record.id, "success")
      return { policy: record.data }
    },
  )

  app.post(
    "/api/storage/clear-cache",
    { preHandler: requirePermission("maintenance:write") },
    async (request) => {
      const cacheDirectory = join(app.config.dataDir, "cache")
      await rm(cacheDirectory, { recursive: true, force: true })
      await mkdir(cacheDirectory, { recursive: true, mode: 0o700 })
      await audit(request, "clear-cache", "storage", null, "success")
      return { cleared: true }
    },
  )

  app.get("/api/downloads", async (request) => ({
    records: await resources.findBy({
      kind: "download",
      instanceId: requireActiveInstance(request),
    }),
  }))

  app.post(
    "/api/system/update/check",
    { preHandler: requireAnyPermission(["update:read", "update:write"]) },
    async (request) => {
      const provider = app.config.updates
      if (!provider) {
        throw new AppError(
          503,
          "UPDATE_PROVIDER_UNCONFIGURED",
          "Le contrôle des mises à jour est indisponible : aucun manifeste signé n’est configuré.",
        )
      }
      let response: Response
      try {
        response = await fetchUpdateResource(provider.manifestUrl, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(8_000),
        })
      } catch {
        throw new AppError(
          502,
          "UPDATE_MANIFEST_UNAVAILABLE",
          "Le manifeste de mise à jour n’a pas pu être récupéré.",
        )
      }
      if (!response.ok) {
        throw new AppError(
          502,
          "UPDATE_MANIFEST_UNAVAILABLE",
          `Le fournisseur de mises à jour a répondu avec le statut ${response.status}.`,
        )
      }
      let envelope: unknown
      try {
        envelope = await response.json()
      } catch {
        throw new AppError(
          502,
          "UPDATE_MANIFEST_INVALID",
          "Le manifeste de mise à jour n’est pas un JSON valide.",
        )
      }
      const parsedEnvelope = z
        .object({
          payload: z.unknown(),
          signature: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/),
        })
        .safeParse(envelope)
      if (!parsedEnvelope.success) {
        throw new AppError(
          502,
          "UPDATE_MANIFEST_INVALID",
          "Le manifeste signé est incomplet ou mal formé.",
        )
      }
      const payload = updatePayloadSchema.safeParse(parsedEnvelope.data.payload)
      if (!payload.success) {
        throw new AppError(
          502,
          "UPDATE_MANIFEST_INVALID",
          "Le manifeste signé contient des champs invalides.",
        )
      }
      const publishedAt = Date.parse(payload.data.publishedAt)
      const expiresAt = Date.parse(payload.data.expiresAt)
      if (
        publishedAt > Date.now() + 5 * 60_000 ||
        expiresAt <= Date.now() ||
        expiresAt - Date.now() > 90 * 24 * 60 * 60_000 ||
        !safeArtifactUrl(payload.data.downloadUrl)
      ) {
        throw new AppError(
          502,
          "UPDATE_MANIFEST_INVALID",
          "Le manifeste est expiré, daté dans le futur ou référence un artefact non HTTPS.",
        )
      }
      let signatureValid = false
      try {
        signatureValid = verify(
          null,
          Buffer.from(canonicalJson(payload.data)),
          createPublicKey(provider.publicKey),
          Buffer.from(parsedEnvelope.data.signature, "base64"),
        )
      } catch {
        signatureValid = false
      }
      if (!signatureValid) {
        throw new AppError(
          502,
          "UPDATE_SIGNATURE_INVALID",
          "La signature du manifeste de mise à jour n’est pas valide.",
        )
      }
      const currentVersion = await readProjectVersion()
      const isUpdateAvailable = isNewerVersion(
        payload.data.version,
        currentVersion,
      )
      await audit(request, "check", "update-provider", null, "success", {
        version: payload.data.version,
        isUpdateAvailable,
      })
      const instanceId = requireActiveInstance(request)
      if (isUpdateAvailable) {
        verifiedUpdateCandidates.set(instanceId, payload.data)
      } else {
        verifiedUpdateCandidates.delete(instanceId)
      }
      const installAvailable =
        isUpdateAvailable && supportsManagedUpdate(app.config, payload.data)
      return {
        configured: true,
        signatureVerified: true,
        currentVersion,
        isUpdateAvailable,
        candidate: {
          ...payload.data,
          releaseNotes: sanitizeHtml(payload.data.releaseNotes, {
            allowedTags: [
              "h1",
              "h2",
              "h3",
              "h4",
              "p",
              "ul",
              "ol",
              "li",
              "strong",
              "em",
              "code",
              "pre",
              "blockquote",
              "br",
              "hr",
              "a",
            ],
            allowedAttributes: { a: ["href", "title"] },
            allowedSchemes: ["https", "mailto"],
          }),
        },
        installAvailable,
        message: installAvailable
          ? "Le manifeste signé correspond à cette plateforme. L’installation sera préparée puis le serveur redémarré par le superviseur CLI."
          : !isUpdateAvailable
            ? "Le manifeste signé est valide, mais la version publiée n’est pas plus récente que celle installée."
            : app.config.db.driver !== "sqlite"
              ? "L’installation gérée exige actuellement SQLite afin de créer une sauvegarde vérifiée de la base de données; utilisez une sauvegarde native et une mise à jour manuelle pour cet autre moteur."
              : app.config.updateInstallEnabled
                ? `L’installation gérée nécessite un artefact serveur .tar.gz pour ${currentUpdatePlatform()}.`
                : "Le manifeste est vérifié, mais l’installation n’est activée que pour un serveur démarré par la CLI Digital Kiosk. Ce déploiement reste manuel.",
      }
    },
  )

  app.get(
    "/api/system/update/status",
    { preHandler: requireAnyPermission(["update:read", "update:write"]) },
    async () => {
      const stored = await readManagedUpdateState(app.config)
      const managed = supportsManagedUpdate(app.config)
      return {
        configured: Boolean(app.config.updates),
        state:
          stored?.state ||
          (managed
            ? "ready"
            : app.config.updates
              ? "manifest-verified-manual-install"
              : "manual-install"),
        installAvailable: managed,
        rollbackAvailable:
          stored?.state === "installed" && stored.rollbackAvailable === true,
        message: managed
          ? "Le serveur est géré par la CLI. Les mises à jour vérifiées peuvent être installées et annulées pour les fichiers de l’application."
          : app.config.updates
            ? app.config.db.driver !== "sqlite"
              ? "L’installation gérée exige actuellement SQLite pour créer une sauvegarde vérifiée; les autres moteurs nécessitent une sauvegarde native et une mise à jour manuelle."
              : "Le manifeste signé peut être vérifié. Pour installer depuis le Web, démarrez le serveur avec `digital-kiosk server start`; les autres déploiements restent manuels."
            : "Aucun manifeste signé n’est configuré. Les releases publiques restent consultables; l’installation Web est indisponible.",
      }
    },
  )
  app.get(
    "/api/system/update/state",
    { preHandler: requireAnyPermission(["update:read", "update:write"]) },
    async (request) => {
      const stored = await readManagedUpdateState(app.config)
      const candidate = verifiedUpdateCandidates.get(
        requireActiveInstance(request),
      )
      const currentVersion = await readProjectVersion()
      const isUpdateAvailable =
        candidate !== undefined &&
        isNewerVersion(candidate.version, currentVersion)
      const installable =
        isUpdateAvailable && supportsManagedUpdate(app.config, candidate)
      if (stored) {
        return {
          state: stored.state,
          progress: stored.progress,
          version: stored.version,
          availableVersion: candidate?.version,
          currentVersion,
          isUpdateAvailable,
          installable,
          startedAt: stored.startedAt,
          completedAt: stored.completedAt,
          rollbackAvailable:
            stored.state === "installed" && stored.rollbackAvailable === true,
          message: stored.message,
          error: stored.error,
        }
      }
      return {
        state: supportsManagedUpdate(app.config)
          ? "ready"
          : app.config.updates
            ? "manifest-verified-manual-install"
            : "manual-install",
        progress: 0,
        installable,
        currentVersion,
        isUpdateAvailable,
        availableVersion: candidate?.version,
      }
    },
  )
  for (const action of ["apply", "execute", "rollback"]) {
    app.post(
      `/api/system/update/${action}`,
      { preHandler: requirePermission("update:write") },
      async (request, reply) => {
        if (!supportsManagedUpdate(app.config)) {
          throw new AppError(
            503,
            app.config.updates
              ? "UPDATE_INSTALLER_UNAVAILABLE"
              : "UPDATE_PROVIDER_UNCONFIGURED",
            app.config.updates
              ? app.config.db.driver !== "sqlite"
                ? "L’installation gérée exige actuellement SQLite pour créer une sauvegarde vérifiée; utilisez une sauvegarde native et une mise à jour manuelle pour cet autre moteur."
                : "L’installation nécessite un serveur lancé et supervisé par la CLI Digital Kiosk."
              : "Aucun fournisseur de mises à jour signé n’est configuré.",
          )
        }
        const currentState = await readManagedUpdateState(app.config)
        if (managedUpdateInProgress || currentState?.state === "installing") {
          throw new AppError(
            409,
            "UPDATE_OPERATION_IN_PROGRESS",
            "Une opération de mise à jour serveur est déjà en cours.",
          )
        }
        const instanceId = requireActiveInstance(request)
        managedUpdateInProgress = true
        try {
          if (action === "rollback") {
            await audit(
              request,
              "rollback-request",
              "server-update",
              null,
              "success",
            )
            await startManagedRollback(app)
            scheduleManagedRestart(reply)
            reply.code(202)
            return {
              state: "rolling-back",
              message: "Le retour arrière est en cours.",
            }
          }

          const candidate = verifiedUpdateCandidates.get(instanceId)
          if (!candidate) {
            throw new AppError(
              409,
              "UPDATE_MANIFEST_NOT_CHECKED",
              "Vérifiez le manifeste signé avant de demander l’installation.",
            )
          }
          if (!isNewerVersion(candidate.version, await readProjectVersion())) {
            verifiedUpdateCandidates.delete(instanceId)
            throw new AppError(
              409,
              "UPDATE_NOT_NEWER",
              "La version vérifiée n’est pas plus récente que la version installée.",
            )
          }
          if (!supportsManagedUpdate(app.config, candidate)) {
            throw new AppError(
              409,
              "UPDATE_PLATFORM_UNSUPPORTED",
              `Aucun artefact serveur .tar.gz compatible avec ${currentUpdatePlatform()} n’est disponible.`,
            )
          }
          await audit(
            request,
            "install-request",
            "server-update",
            null,
            "success",
            {
              version: candidate.version,
            },
          )
          const worker = await startManagedInstall(app, candidate)
          verifiedUpdateCandidates.delete(instanceId)
          scheduleManagedRestart(reply)
          reply.code(202)
          return {
            state: "installing",
            version: candidate.version,
            message:
              "L’archive signée est téléchargée et vérifiée. Le serveur va s’arrêter, installer la version puis redémarrer.",
            workerPid: worker.workerPid,
          }
        } catch (error) {
          managedUpdateInProgress = false
          throw error
        }
      },
    )
  }
}
