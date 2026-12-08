import { z } from "zod"

const extensionIdSchema = z
  .string()
  .min(3)
  .max(80)
  .regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/)

const extensionVersionSchema = z
  .string()
  .regex(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/,
  )

const settingSchema = z.discriminatedUnion("type", [
  z
    .object({
      key: z
        .string()
        .regex(/^[a-z][a-zA-Z0-9_]*$/)
        .max(64),
      label: z.string().trim().min(1).max(120),
      type: z.literal("text"),
      default: z.string().max(2000).optional(),
    })
    .strict(),
  z
    .object({
      key: z
        .string()
        .regex(/^[a-z][a-zA-Z0-9_]*$/)
        .max(64),
      label: z.string().trim().min(1).max(120),
      type: z.literal("boolean"),
      default: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      key: z
        .string()
        .regex(/^[a-z][a-zA-Z0-9_]*$/)
        .max(64),
      label: z.string().trim().min(1).max(120),
      type: z.literal("select"),
      options: z.array(z.string().trim().min(1).max(120)).min(1).max(50),
      default: z.string().optional(),
    })
    .strict()
    .superRefine((setting, context) => {
      if (
        setting.default !== undefined &&
        !setting.options.includes(setting.default)
      ) {
        context.addIssue({
          code: "custom",
          message: "La valeur par défaut doit correspondre à une option.",
          path: ["default"],
        })
      }
    }),
])

export const extensionManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: extensionIdSchema,
    name: z.string().trim().min(1).max(120),
    version: extensionVersionSchema,
    description: z.string().trim().min(1).max(1000),
    publisher: z.string().trim().min(1).max(120),
    kind: z.enum(["widget", "integration", "theme", "data-source"]),
    configuration: z.array(settingSchema).max(50).default([]),
  })
  .strict()
  .superRefine((manifest, context) => {
    const keys = new Set<string>()
    for (const [index, setting] of manifest.configuration.entries()) {
      if (keys.has(setting.key)) {
        context.addIssue({
          code: "custom",
          message: `Clé de configuration dupliquée : ${setting.key}`,
          path: ["configuration", index, "key"],
        })
      }
      keys.add(setting.key)
    }
  })

export const extensionCatalogSchema = z
  .object({
    schemaVersion: z.literal(1),
    extensions: z.array(extensionManifestSchema).max(500),
  })
  .strict()
  .superRefine((catalog, context) => {
    const ids = new Set<string>()
    for (const [index, extension] of catalog.extensions.entries()) {
      if (ids.has(extension.id)) {
        context.addIssue({
          code: "custom",
          message: `Extension dupliquée : ${extension.id}`,
          path: ["extensions", index, "id"],
        })
      }
      ids.add(extension.id)
    }
  })

export type ExtensionManifest = z.infer<typeof extensionManifestSchema>
export type ExtensionCatalog = z.infer<typeof extensionCatalogSchema>

export class ExtensionCatalogError extends Error {
  constructor(
    message: string,
    readonly code: "invalid_json" | "invalid_manifest" | "invalid_source" | "fetch_failed" | "too_large" | "unsupported_runtime",
  ) {
    super(message)
    this.name = "ExtensionCatalogError"
  }
}

const MAX_CATALOG_BYTES = 1_048_576

function isPrivateCatalogHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (
    !normalized.includes(".") ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized.endsWith(".internal") ||
    normalized.endsWith(".lan") ||
    normalized.includes(":")
  ) {
    return true
  }

  const octets = normalized.split(".").map(Number)
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false
  }

  const [first, second] = octets
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 100 && second >= 64 && second <= 127) ||
    first >= 224
  )
}

export function parseExtensionCatalog(json: string): ExtensionCatalog {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new ExtensionCatalogError(
        "Le fichier du catalogue contient un JSON invalide.",
        "invalid_json",
      )
    }
    throw error
  }

  const result = extensionCatalogSchema.safeParse(value)
  if (!result.success) {
    throw new ExtensionCatalogError(
      `Le catalogue ne respecte pas le schéma attendu : ${result.error.issues.map((issue) => issue.message).join("; ")}`,
      "invalid_manifest",
    )
  }
  return result.data
}

export function createExtensionConfiguration(
  manifest: ExtensionManifest,
): Record<string, string | boolean> {
  const result: Record<string, string | boolean> = {}
  for (const setting of manifest.configuration) {
    if (setting.default !== undefined) result[setting.key] = setting.default
  }
  return result
}

export async function loadExtensionCatalogFromUrl(
  source: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ExtensionCatalog> {
  let url: URL
  try {
    url = new URL(source)
  } catch {
    throw new ExtensionCatalogError(
      "L’adresse du catalogue est invalide.",
      "invalid_source",
    )
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    isPrivateCatalogHostname(url.hostname)
  ) {
    throw new ExtensionCatalogError(
      "Le catalogue doit être une adresse HTTP(S) publique sans identifiants intégrés.",
      "invalid_source",
    )
  }

  if (!("window" in globalThis)) {
    throw new ExtensionCatalogError(
      "Le chargement HTTP(S) du catalogue est réservé au navigateur.",
      "unsupported_runtime",
    )
  }

  const response = await fetchImpl(url, {
    method: "GET",
    credentials: "omit",
    mode: "cors",
    redirect: "error",
    referrerPolicy: "no-referrer",
    headers: { Accept: "application/json" },
  })
  if (!response.ok) {
    throw new ExtensionCatalogError(
      `Le serveur du catalogue a répondu avec le statut HTTP ${response.status}.`,
      "fetch_failed",
    )
  }

  const length = Number(response.headers.get("content-length"))
  if (Number.isFinite(length) && length > MAX_CATALOG_BYTES) {
    throw new ExtensionCatalogError(
      "Le catalogue dépasse la taille maximale de 1 Mio.",
      "too_large",
    )
  }

  if (!response.body) {
    throw new ExtensionCatalogError(
      "La réponse du catalogue est vide.",
      "fetch_failed",
    )
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ""
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > MAX_CATALOG_BYTES) {
      await reader.cancel()
      throw new ExtensionCatalogError(
        "Le catalogue dépasse la taille maximale de 1 Mio.",
        "too_large",
      )
    }
    text += decoder.decode(value, { stream: true })
  }
  text += decoder.decode()
  return parseExtensionCatalog(text)
}
