import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto"
import { cpus, loadavg } from "node:os"
import PDFDocument from "pdfkit"
import nodemailer from "nodemailer"
import type { FastifyInstance } from "fastify"
import { z } from "zod"
import { Asset, Audit, Instance, ResourceRecord } from "../../db/entities.js"
import { instanceResourceId } from "../../db/instances.js"
import { audit } from "../../security/audit.js"
import {
  requireActiveInstance,
  requirePermission,
} from "../../security/auth.js"
import { AppError } from "../../security/errors.js"
import {
  effectiveHeartbeatIntervalSeconds,
  withEffectiveScreenStatus,
} from "../player/presence.js"

const smtpConfigSchema = z.object({
  host: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[a-zA-Z0-9.-]+$/),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  username: z.string().trim().max(255).default(""),
  from: z.string().trim().email().max(254),
  password: z.string().max(1024).optional(),
  clearPassword: z.boolean().default(false),
})

const reportSubscriptionSchema = z
  .object({
    enabled: z.boolean(),
    frequency: z.enum(["daily", "weekly"]),
    dayOfWeek: z.number().int().min(0).max(6).default(1),
    timeUtc: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
    recipients: z.array(z.string().trim().email().max(254)).max(20),
    format: z.enum(["csv", "pdf"]),
  })
  .superRefine((subscription, context) => {
    if (subscription.enabled && subscription.recipients.length === 0) {
      context.addIssue({
        code: "custom",
        path: ["recipients"],
        message:
          "Au moins un destinataire est requis pour activer les rapports.",
      })
    }
  })

type SmtpConfig = z.infer<typeof smtpConfigSchema>
type ReportSubscription = z.infer<typeof reportSubscriptionSchema> & {
  nextRunAt: string | null
}
type EncryptedPassword = {
  ciphertext: string
  iv: string
  tag: string
}

const smtpId = "ops.smtp"
const reportSubscriptionId = "ops.reports.subscription"
const maximumJournalEntries = 250

function encryptedPassword(password: string, secret: string) {
  const key = scryptSync(secret, "digital-kiosk-smtp-password-v1", 32)
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  const ciphertext = Buffer.concat([
    cipher.update(password, "utf8"),
    cipher.final(),
  ])
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  }
}

function decryptedPassword(encrypted: EncryptedPassword, secret: string) {
  const key = scryptSync(secret, "digital-kiosk-smtp-password-v1", 32)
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

export function nextReportRunAt(
  schedule: Pick<ReportSubscription, "frequency" | "dayOfWeek" | "timeUtc">,
  from = new Date(),
) {
  const [hours, minutes] = schedule.timeUtc.split(":").map(Number)
  const candidate = new Date(from)
  candidate.setUTCHours(hours, minutes, 0, 0)
  if (schedule.frequency === "weekly") {
    const daysUntil = (schedule.dayOfWeek - candidate.getUTCDay() + 7) % 7
    candidate.setUTCDate(
      candidate.getUTCDate() +
        (daysUntil === 0 && candidate <= from ? 7 : daysUntil),
    )
  } else if (candidate <= from) {
    candidate.setUTCDate(candidate.getUTCDate() + 1)
  }
  return candidate.toISOString()
}

export function reportCsvCell(value: unknown) {
  const text = String(value ?? "")
  const safe = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}

export function buildReportCsv(rows: Array<[string, unknown]>) {
  return [
    "Indicateur,Valeur",
    ...rows.map(
      ([key, value]) => `${reportCsvCell(key)},${reportCsvCell(value)}`,
    ),
  ].join("\r\n")
}

export async function buildReportPdf(rows: Array<[string, unknown]>) {
  const document = new PDFDocument({ size: "A4", margin: 48, compress: true })
  const chunks: Buffer[] = []
  document.on("data", (chunk: Buffer) => chunks.push(chunk))
  const complete = new Promise<Buffer>((resolve, reject) => {
    document.once("end", () => resolve(Buffer.concat(chunks)))
    document.once("error", reject)
  })
  document.fontSize(20).text("Digital Kiosk — Rapport d’exploitation")
  document.moveDown().fontSize(10).text(`Généré le ${new Date().toISOString()}`)
  document.moveDown()
  for (const [label, value] of rows) {
    document.fontSize(11).text(label, { continued: true, width: 320 })
    document.fontSize(11).text(String(value ?? "—"))
    document.moveDown(0.4)
  }
  document.end()
  return complete
}

export async function registerReportRoutes(app: FastifyInstance) {
  const resources = app.db.getRepository(ResourceRecord)
  const assets = app.db.getRepository(Asset)
  const audits = app.db.getRepository(Audit)
  let schedulerRunning = false

  async function readSmtpConfig(instanceId: string) {
    const record = await resources.findOneBy({
      id: instanceResourceId(instanceId, smtpId),
      kind: "setting",
      instanceId,
    })
    return record?.data || null
  }

  async function createTransport(instanceId: string) {
    const stored = await readSmtpConfig(instanceId)
    if (!stored) {
      throw new AppError(
        503,
        "SMTP_NOT_CONFIGURED",
        "Le serveur SMTP n’est pas configuré.",
      )
    }
    const passwordRecord = stored.password
    let password = ""
    if (passwordRecord && typeof passwordRecord === "object") {
      try {
        password = decryptedPassword(
          passwordRecord as EncryptedPassword,
          app.config.sessionSecret,
        )
      } catch {
        throw new AppError(
          503,
          "SMTP_SECRET_UNAVAILABLE",
          "Le secret SMTP ne peut pas être déchiffré. Reconfigurez le mot de passe SMTP.",
        )
      }
    }
    return {
      stored,
      transport: nodemailer.createTransport({
        host: String(stored.host),
        port: Number(stored.port),
        secure: stored.secure === true,
        requireTLS: stored.secure !== true,
        auth:
          stored.username && password
            ? { user: String(stored.username), pass: password }
            : undefined,
        tls: { rejectUnauthorized: true },
        connectionTimeout: 8_000,
        greetingTimeout: 8_000,
        socketTimeout: 15_000,
      }),
    }
  }

  async function createReportRows(instanceId: string) {
    const [storedScreens, rooms, meetings, assetList, auditCount, broadcast] = await Promise.all(
      [
        resources.findBy({ kind: "screen", instanceId }),
        resources.countBy({ kind: "room", instanceId }),
        resources.countBy({ kind: "meeting", instanceId }),
        assets.findBy({ instanceId }),
        audits.countBy({ instanceId }),
        resources.findOneBy({
          id: instanceResourceId(instanceId, "instance.broadcast"),
          kind: "setting",
          instanceId,
        }),
      ],
    )
    const interval = effectiveHeartbeatIntervalSeconds(broadcast?.data)
    const screens = storedScreens.map((screen) =>
      withEffectiveScreenStatus(screen, interval),
    )
    const online = screens.filter(
      (screen) => screen.data.status === "online",
    ).length
    return [
      ["Écrans", screens.length],
      ["Écrans en ligne", online],
      ["Écrans hors ligne", screens.length - online],
      ["Salles", rooms],
      ["Événements", meetings],
      ["Médias", assetList.length],
      [
        "Stockage média (octets)",
        assetList.reduce((sum, asset) => sum + Number(asset.size || 0), 0),
      ],
      ["Entrées d’audit", auditCount],
      [
        "Charge CPU hôte (%)",
        Math.round(
          (cpus().length ? loadavg()[0] / cpus().length : 0) * 100 * 10,
        ) / 10,
      ],
    ] satisfies Array<[string, unknown]>
  }

  async function appendDelivery(
    instanceId: string,
    data: Record<string, unknown>,
  ) {
    const record = await resources.save({
      id: crypto.randomUUID(),
      instanceId,
      kind: "report-delivery",
      name: "Rapport automatisé",
      data,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    const history = await resources.find({
      where: { kind: "report-delivery", instanceId },
      order: { createdAt: "DESC" },
      skip: maximumJournalEntries,
    })
    if (history.length) await resources.remove(history)
    return record
  }

  async function sendReport(
    instanceId: string,
    recipients: string[],
    format: "csv" | "pdf",
    subject: string,
  ) {
    const { stored, transport } = await createTransport(instanceId)
    const rows = await createReportRows(instanceId)
    const content =
      format === "csv"
        ? Buffer.from(buildReportCsv(rows))
        : await buildReportPdf(rows)
    try {
      await transport.sendMail({
        from: String(stored.from),
        to: recipients.join(","),
        subject,
        text: "Votre rapport Digital Kiosk est en pièce jointe.",
        attachments: [
          {
            filename: `digital-kiosk-report-${new Date().toISOString().slice(0, 10)}.${format}`,
            content,
            contentType:
              format === "csv" ? "text/csv; charset=utf-8" : "application/pdf",
          },
        ],
      })
    } finally {
      transport.close()
    }
  }

  async function runScheduledReport(instanceId: string) {
    if (schedulerRunning) return
    schedulerRunning = true
    try {
      const subscription = await resources.findOneBy({
        id: instanceResourceId(instanceId, reportSubscriptionId),
        kind: "setting",
        instanceId,
      })
      const data = subscription?.data as Partial<ReportSubscription> | undefined
      if (
        !subscription ||
        data?.enabled !== true ||
        !data.nextRunAt ||
        Date.parse(data.nextRunAt) > Date.now()
      )
        return

      const runAt = new Date(data.nextRunAt)
      const next = nextReportRunAt({
        frequency: data.frequency === "weekly" ? "weekly" : "daily",
        dayOfWeek: Number(data.dayOfWeek) || 1,
        timeUtc: typeof data.timeUtc === "string" ? data.timeUtc : "08:00",
      })
      subscription.data = { ...subscription.data, nextRunAt: next }
      subscription.version += 1
      subscription.updatedAt = new Date()
      await resources.save(subscription)
      try {
        await sendReport(
          instanceId,
          Array.isArray(data.recipients) ? data.recipients : [],
          data.format === "pdf" ? "pdf" : "csv",
          `Rapport Digital Kiosk · ${runAt.toISOString()}`,
        )
        await appendDelivery(instanceId, {
          status: "sent",
          recipients: data.recipients,
          format: data.format,
          scheduledAt: runAt.toISOString(),
          sentAt: new Date().toISOString(),
          attempts: 1,
        })
      } catch (error) {
        app.log.error(
          {
            errorCode:
              error instanceof AppError ? error.code : "SMTP_SEND_FAILED",
          },
          "Scheduled operations report failed",
        )
        await appendDelivery(instanceId, {
          status: "failed",
          recipients: data.recipients,
          format: data.format,
          scheduledAt: runAt.toISOString(),
          errorCode:
            error instanceof AppError ? error.code : "SMTP_SEND_FAILED",
          attempts: 1,
        })
      }
    } finally {
      schedulerRunning = false
    }
  }

  const scheduler = setInterval(() => {
    void app.db
      .getRepository(Instance)
      .find()
      .then(async (instances) => {
        for (const instance of instances) {
          await runScheduledReport(instance.id)
        }
      })
      .catch((error: unknown) => {
        app.log.error(
          {
            errorCode:
              error instanceof AppError
                ? error.code
                : "SCHEDULED_REPORT_FAILED",
          },
          "Scheduled operations report failed",
        )
      })
  }, 60_000)
  scheduler.unref()
  app.addHook("onClose", async () => clearInterval(scheduler))

  app.get(
    "/api/ops/reports/smtp",
    { preHandler: requirePermission("maintenance:read") },
    async (request) => {
      const stored = await readSmtpConfig(requireActiveInstance(request))
      return {
        configured: Boolean(stored),
        config: stored
          ? {
              host: stored.host,
              port: stored.port,
              secure: stored.secure,
              username: stored.username,
              from: stored.from,
              hasPassword: Boolean(stored.password),
            }
          : null,
      }
    },
  )

  app.put(
    "/api/ops/reports/smtp",
    { preHandler: requirePermission("maintenance:write") },
    async (request) => {
      const instanceId = requireActiveInstance(request)
      const input = smtpConfigSchema.parse(request.body)
      const previous = await readSmtpConfig(instanceId)
      const password = input.clearPassword
        ? undefined
        : input.password
          ? encryptedPassword(input.password, app.config.sessionSecret)
          : previous?.password
      if (input.username && !password) {
        throw new AppError(
          400,
          "SMTP_PASSWORD_REQUIRED",
          "Un mot de passe est requis pour une configuration SMTP authentifiée.",
        )
      }
      const {
        password: _submittedPassword,
        clearPassword: _clear,
        ...publicConfig
      } = input
      await resources.save({
        id: instanceResourceId(instanceId, smtpId),
        instanceId,
        kind: "setting",
        name: "Configuration SMTP",
        data: { ...publicConfig, ...(password ? { password } : {}) },
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      await audit(request, "update", "smtp-config", smtpId, "success")
      return {
        configured: true,
        config: { ...publicConfig, hasPassword: Boolean(password) },
      }
    },
  )

  app.post(
    "/api/ops/reports/smtp/test",
    { preHandler: requirePermission("maintenance:write") },
    async (request) => {
      const input = z
        .object({ recipient: z.string().trim().email().max(254) })
        .parse(request.body)
      const instanceId = requireActiveInstance(request)
      const { stored, transport } = await createTransport(instanceId)
      try {
        await transport.verify()
        await transport.sendMail({
          from: String(stored.from),
          to: input.recipient,
          subject: "Test SMTP — Digital Kiosk",
          text: "Le serveur SMTP Digital Kiosk est correctement configuré.",
        })
      } catch (error) {
        app.log.warn(
          {
            errorCode:
              error instanceof AppError ? error.code : "SMTP_SEND_FAILED",
          },
          "SMTP test delivery failed",
        )
        throw new AppError(
          502,
          "SMTP_TEST_FAILED",
          "Le test SMTP a échoué. Vérifiez la configuration et la disponibilité du serveur.",
        )
      } finally {
        transport.close()
      }
      await audit(request, "test", "smtp-config", smtpId, "success")
      return { sent: true }
    },
  )

  app.get(
    "/api/ops/reports/subscription",
    { preHandler: requirePermission("maintenance:read") },
    async (request) => {
      const instanceId = requireActiveInstance(request)
      const record = await resources.findOneBy({
        id: instanceResourceId(instanceId, reportSubscriptionId),
        kind: "setting",
        instanceId,
      })
      return { subscription: record?.data || null }
    },
  )

  app.put(
    "/api/ops/reports/subscription",
    { preHandler: requirePermission("maintenance:write") },
    async (request) => {
      const instanceId = requireActiveInstance(request)
      const input = reportSubscriptionSchema.parse(request.body)
      const recipients = [
        ...new Set(input.recipients.map((email) => email.toLowerCase())),
      ]
      if (recipients.length !== input.recipients.length) {
        throw new AppError(
          400,
          "DUPLICATE_REPORT_RECIPIENT",
          "Les destinataires ne doivent pas être en double.",
        )
      }
      if (input.enabled && !(await readSmtpConfig(instanceId))) {
        throw new AppError(
          409,
          "SMTP_NOT_CONFIGURED",
          "Configurez SMTP avant d’activer les rapports.",
        )
      }
      const existing = await resources.findOneBy({
        id: instanceResourceId(instanceId, reportSubscriptionId),
        kind: "setting",
        instanceId,
      })
      const subscription: ReportSubscription = {
        ...input,
        recipients,
        nextRunAt: input.enabled
          ? existing?.data.enabled === true &&
            typeof existing.data.nextRunAt === "string"
            ? existing.data.nextRunAt
            : nextReportRunAt(input)
          : null,
      }
      await resources.save({
        id: instanceResourceId(instanceId, reportSubscriptionId),
        instanceId,
        kind: "setting",
        name: "Abonnement aux rapports",
        data: subscription,
        version: (existing?.version || 0) + 1,
        createdAt: existing?.createdAt || new Date(),
        updatedAt: new Date(),
      })
      await audit(
        request,
        "update",
        "report-subscription",
        reportSubscriptionId,
        "success",
        {
          enabled: input.enabled,
          recipientCount: recipients.length,
          frequency: input.frequency,
          format: input.format,
        },
      )
      return { subscription }
    },
  )

  app.get(
    "/api/ops/reports/history",
    { preHandler: requirePermission("maintenance:read") },
    async (request) => {
      const query = z
        .object({
          limit: z.coerce.number().int().min(1).max(100).default(20),
          offset: z.coerce.number().int().min(0).default(0),
        })
        .parse(request.query || {})
      const [records, total] = await resources.findAndCount({
        where: {
          kind: "report-delivery",
          instanceId: requireActiveInstance(request),
        },
        order: { createdAt: "DESC" },
        take: query.limit,
        skip: query.offset,
      })
      return { records, meta: { ...query, total } }
    },
  )

  app.post<{ Params: { id: string } }>(
    "/api/ops/reports/:id/retry",
    { preHandler: requirePermission("maintenance:write") },
    async (request) => {
      const instanceId = requireActiveInstance(request)
      const previous = await resources.findOneBy({
        id: request.params.id,
        kind: "report-delivery",
        instanceId,
      })
      if (!previous || previous.data.status !== "failed") {
        throw new AppError(
          404,
          "FAILED_REPORT_NOT_FOUND",
          "Aucun envoi échoué correspondant n’a été trouvé.",
        )
      }
      const attemptedAt = Date.parse(
        String(
          previous.data.lastRetryAt ||
            previous.data.scheduledAt ||
            previous.createdAt.toISOString(),
        ),
      )
      if (
        Number(previous.data.attempts || 1) >= 2 ||
        Date.now() - attemptedAt < 5 * 60_000
      ) {
        throw new AppError(
          429,
          "REPORT_RETRY_LIMIT",
          "Une seule relance est autorisée et un délai de cinq minutes doit être respecté.",
        )
      }
      try {
        await sendReport(
          instanceId,
          Array.isArray(previous.data.recipients)
            ? previous.data.recipients.map(String)
            : [],
          previous.data.format === "pdf" ? "pdf" : "csv",
          "Rapport Digital Kiosk · relance",
        )
        previous.data = {
          ...previous.data,
          status: "sent",
          attempts: 2,
          lastRetryAt: new Date().toISOString(),
          sentAt: new Date().toISOString(),
        }
        previous.updatedAt = new Date()
        await resources.save(previous)
      } catch (error) {
        previous.data = {
          ...previous.data,
          attempts: 2,
          lastRetryAt: new Date().toISOString(),
          errorCode:
            error instanceof AppError ? error.code : "SMTP_SEND_FAILED",
        }
        previous.updatedAt = new Date()
        await resources.save(previous)
        throw new AppError(
          502,
          "REPORT_RETRY_FAILED",
          "La relance du rapport a échoué. Vérifiez SMTP avant une nouvelle tentative.",
        )
      }
      await audit(request, "retry", "report-delivery", previous.id, "success")
      return { record: previous }
    },
  )
}
