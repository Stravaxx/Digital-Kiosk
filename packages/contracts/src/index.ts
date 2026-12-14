import { z } from "zod"
import { isSupportedExternalMediaUrl } from "./media-source.js"
export * from "./extensions.js"

export const idSchema = z.string().uuid()
export const timestampSchema = z.string().datetime()

export const roleSchema = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[a-z][a-z0-9-]*$/)
export type Role = z.infer<typeof roleSchema>

export const permissionSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/)

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(80),
  password: z.string().min(1).max(1024),
})

export const bootstrapSchema = loginSchema.extend({
  displayName: z.string().trim().min(1).max(120),
  instanceName: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .default("Instance Digital Kiosk"),
  locale: z.enum(["fr", "en"]).default("fr"),
  timeZone: z
    .string()
    .trim()
    .max(100)
    .default("")
    .refine((value) => {
      if (!value) return true
      try {
        new Intl.DateTimeFormat("en", { timeZone: value })
        return true
      } catch {
        return false
      }
    }, "Le fuseau horaire IANA est invalide"),
})

export const userCreateSchema = bootstrapSchema
  .omit({ instanceName: true, locale: true, timeZone: true })
  .extend({
    role: roleSchema,
    permissions: z.array(permissionSchema).default([]),
    groupIds: z.array(idSchema).default([]),
  })

export const userUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    password: z.string().min(12).max(1024).optional(),
    role: roleSchema.optional(),
    permissions: z.array(permissionSchema).optional(),
    groupIds: z.array(idSchema).optional(),
    disabled: z.boolean().optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "Aucune modification fournie",
  )

export const userProfileUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    locale: z.enum(["fr", "en"]).optional(),
    currentPassword: z.string().min(1).max(1024).optional(),
    password: z.string().min(12).max(1024).optional(),
  })
  .refine(
    (value) =>
      Object.keys(value).length > 0 &&
      Boolean(value.password) === Boolean(value.currentPassword),
    "Un mot de passe actuel est requis pour modifier le mot de passe.",
  )

export const passwordResetCompleteSchema = z.object({
  token: z.string().min(32).max(200),
  password: z.string().min(12).max(1024),
})

export const resourceRecordSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(180),
  data: z.record(z.string(), z.unknown()).default({}),
  version: z.number().int().positive().optional(),
})

export const announcementDataSchema = z
  .object({
    title: z.string().trim().min(1).max(180),
    message: z.string().trim().min(1).max(2000),
    priority: z.enum(["normal", "high", "urgent"]).default("normal"),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    screenIds: z.array(idSchema).max(500).default([]),
    groupIds: z.array(idSchema).max(200).default([]),
    enabled: z.boolean().default(true),
  })
  .superRefine((value, context) => {
    if (!value.screenIds.length && !value.groupIds.length) {
      context.addIssue({
        code: "custom",
        message: "Sélectionnez au moins un écran ou un groupe.",
        path: ["screenIds"],
      })
    }
    if (Date.parse(value.endsAt) <= Date.parse(value.startsAt)) {
      context.addIssue({
        code: "custom",
        message: "La fin de validité doit être postérieure au début.",
        path: ["endsAt"],
      })
    }
    if (new Set(value.screenIds).size !== value.screenIds.length) {
      context.addIssue({
        code: "custom",
        message: "Un écran ne peut être sélectionné qu’une seule fois.",
        path: ["screenIds"],
      })
    }
    if (new Set(value.groupIds).size !== value.groupIds.length) {
      context.addIssue({
        code: "custom",
        message: "Un groupe ne peut être sélectionné qu’une seule fois.",
        path: ["groupIds"],
      })
    }
  })

export const newsDataSchema = z.object({
  title: z.string().trim().min(1).max(180),
  message: z.string().trim().min(1).max(2000),
  startsAt: z.string().datetime({ offset: true }).optional(),
  endsAt: z.string().datetime({ offset: true }).optional(),
  appearance: z.enum(["default", "warning", "alert", "none"]).default("default"),
  durationSeconds: z.number().int().min(3).max(3600).optional(),
}).superRefine((value, context) => {
  const hasStart = value.startsAt !== undefined
  const hasEnd = value.endsAt !== undefined
  if (hasStart !== hasEnd) {
    context.addIssue({
      code: "custom",
      message: "La période doit inclure une date de début et une date de fin.",
      path: [hasStart ? "endsAt" : "startsAt"],
    })
  }
  if (
    value.startsAt !== undefined &&
    value.endsAt !== undefined &&
    Date.parse(value.endsAt) <= Date.parse(value.startsAt)
  ) {
    context.addIssue({
      code: "custom",
      message: "La date de fin doit être postérieure à la date de début.",
      path: ["endsAt"],
    })
  }
  if (!hasStart && !hasEnd && value.durationSeconds === undefined) {
    context.addIssue({
      code: "custom",
      message: "Une période de diffusion est requise.",
      path: ["startsAt"],
    })
  }
})

export const roomSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(180),
  number: z.string().trim().min(1).max(80),
  location: z.string().trim().max(240).default(""),
  groupIds: z.array(idSchema).default([]),
})

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`)
    return (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    )
  }, "La date de fin de répétition est invalide")

const timeZoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value })
      return true
    } catch {
      return false
    }
  }, "Le fuseau horaire IANA est invalide")

export const meetingRecurrenceSchema = z
  .object({
    frequency: z.enum(["daily", "weekly", "monthly", "yearly"]),
    interval: z.number().int().min(1).max(999),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
    count: z.number().int().positive().safe().optional(),
    until: dateOnlySchema.optional(),
  })
  .superRefine((value, context) => {
    if (value.count !== undefined && value.until !== undefined) {
      context.addIssue({
        code: "custom",
        message: "La répétition doit se terminer par un nombre ou une date.",
        path: ["until"],
      })
    }
    if (value.frequency !== "weekly" && value.weekdays !== undefined) {
      context.addIssue({
        code: "custom",
        message:
          "Les jours de semaine ne sont disponibles que pour une répétition hebdomadaire.",
        path: ["weekdays"],
      })
    }
    if (
      value.weekdays &&
      new Set(value.weekdays).size !== value.weekdays.length
    ) {
      context.addIssue({
        code: "custom",
        message: "Un jour de semaine ne peut être sélectionné qu’une fois.",
        path: ["weekdays"],
      })
    }
  })

export const meetingOccurrenceOverrideSchema = z
  .object({
    occurrenceStartsAt: timestampSchema,
    startsAt: timestampSchema.optional(),
    endsAt: timestampSchema.optional(),
    status: z
      .enum(["scheduled", "started", "cancelled", "completed"])
      .optional(),
    organizerNoShow: z.boolean().optional(),
  })
  .superRefine((value, context) => {
    if (Boolean(value.startsAt) !== Boolean(value.endsAt)) {
      context.addIssue({
        code: "custom",
        path: ["endsAt"],
        message: "Une exception déplacée doit fournir un début et une fin.",
      })
    } else if (
      value.startsAt &&
      value.endsAt &&
      Date.parse(value.endsAt) <= Date.parse(value.startsAt)
    ) {
      context.addIssue({
        code: "custom",
        path: ["endsAt"],
        message: "La fin doit être postérieure au début.",
      })
    }
    if (
      value.status === undefined &&
      value.organizerNoShow === undefined &&
      value.startsAt === undefined
    ) {
      context.addIssue({
        code: "custom",
        message: "Une exception doit modifier son horaire ou son état.",
      })
    }
  })

export const meetingSchema = z
  .object({
    id: idSchema.optional(),
    expectedVersion: z.number().int().positive().optional(),
    title: z.string().trim().min(1).max(220),
    roomId: idSchema,
    startsAt: timestampSchema,
    endsAt: timestampSchema,
    timeZone: timeZoneSchema,
    status: z
      .enum(["scheduled", "started", "cancelled", "completed"])
      .default("scheduled"),
    organizerNoShow: z.boolean().optional(),
    displayOnScreens: z.boolean().optional(),
    layoutId: idSchema.optional(),
    externalUid: z.string().trim().min(1).max(255).optional(),
    recurrence: meetingRecurrenceSchema.optional(),
    occurrenceOverrides: z.array(meetingOccurrenceOverrideSchema).optional(),
  })
  .refine((value) => Date.parse(value.endsAt) > Date.parse(value.startsAt), {
    path: ["endsAt"],
    message: "La date de fin doit être postérieure à la date de début",
  })
  .superRefine((value, context) => {
    if (value.recurrence && value.organizerNoShow === true) {
      context.addIssue({
        code: "custom",
        path: ["organizerNoShow"],
        message:
          "Pour une récurrence, l’absence doit être enregistrée sur une occurrence.",
      })
    }
    if (value.occurrenceOverrides?.length && !value.recurrence) {
      context.addIssue({
        code: "custom",
        path: ["occurrenceOverrides"],
        message:
          "Les exceptions d’occurrence ne sont disponibles que pour une récurrence.",
      })
    }
    if (
      value.occurrenceOverrides &&
      new Set(
        value.occurrenceOverrides.map(
          (override) => override.occurrenceStartsAt,
        ),
      ).size !== value.occurrenceOverrides.length
    ) {
      context.addIssue({
        code: "custom",
        path: ["occurrenceOverrides"],
        message: "Une occurrence ne peut avoir qu’une seule exception.",
      })
    }
  })

export const screenSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(180),
  roomId: idSchema.optional(),
  format: z.enum(["landscape", "portrait"]).optional(),
  resolution: z
    .object({
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    })
    .optional(),
  layoutId: idSchema.optional(),
  displaySettings: z
    .object({
      lowVision: z.boolean(),
      theme: z.enum(["dark", "light", "institutional"]),
      logoBanner: z.boolean().optional(),
    })
    .optional(),
})

export const widgetConfigSchema = z
  .record(z.string(), z.unknown())
  .default({})
  .superRefine((config, context) => {
    if (
      config.locationMode !== undefined &&
      config.locationMode !== "city" &&
      config.locationMode !== "device"
    ) {
      context.addIssue({
        code: "custom",
        path: ["locationMode"],
        message: "Le mode de localisation météo est invalide.",
      })
    }
    if (
      config.location !== undefined &&
      (typeof config.location !== "string" ||
        !config.location.trim() ||
        config.location.length > 120)
    ) {
      context.addIssue({
        code: "custom",
        path: ["location"],
        message: "Le lieu météo doit contenir au plus 120 caractères.",
      })
    }
    if (
      config.hourCycle !== undefined &&
      config.hourCycle !== "h12" &&
      config.hourCycle !== "h23"
    ) {
      context.addIssue({
        code: "custom",
        path: ["hourCycle"],
        message: "Le cycle horaire doit être h12 ou h23.",
      })
    }
    if (config.locale !== undefined) {
      if (typeof config.locale !== "string" || config.locale.length > 100) {
        context.addIssue({
          code: "custom",
          path: ["locale"],
          message: "La locale doit être un identifiant BCP 47 valide.",
        })
      } else {
        try {
          new Intl.DateTimeFormat(config.locale)
        } catch {
          context.addIssue({
            code: "custom",
            path: ["locale"],
            message: "La locale doit être un identifiant BCP 47 valide.",
          })
        }
      }
    }
    if (config.timeZone !== undefined) {
      if (typeof config.timeZone !== "string" || config.timeZone.length > 100) {
        context.addIssue({
          code: "custom",
          path: ["timeZone"],
          message: "Le fuseau horaire doit être un identifiant IANA valide.",
        })
      } else {
        try {
          new Intl.DateTimeFormat("en", { timeZone: config.timeZone })
        } catch {
          context.addIssue({
            code: "custom",
            path: ["timeZone"],
            message: "Le fuseau horaire doit être un identifiant IANA valide.",
          })
        }
      }
    }
    if (
      config.text !== undefined &&
      (typeof config.text !== "string" || config.text.length > 50_000)
    ) {
      context.addIssue({
        code: "custom",
        path: ["text"],
        message: "Le texte du widget est invalide ou trop long.",
      })
    }
    if (
      config.fontSize !== undefined &&
      (typeof config.fontSize !== "number" ||
        !Number.isInteger(config.fontSize) ||
        config.fontSize < 12 ||
        config.fontSize > 96)
    ) {
      context.addIssue({
        code: "custom",
        path: ["fontSize"],
        message: "La taille de texte doit être comprise entre 12 et 96 px.",
      })
    }
    if (
      config.textAlign !== undefined &&
      config.textAlign !== "left" &&
      config.textAlign !== "center" &&
      config.textAlign !== "right"
    ) {
      context.addIssue({
        code: "custom",
        path: ["textAlign"],
        message: "L’alignement doit être left, center ou right.",
      })
    }
    if (
      config.textColor !== undefined &&
      (typeof config.textColor !== "string" ||
        !/^#[\da-f]{6}$/i.test(config.textColor))
    ) {
      context.addIssue({
        code: "custom",
        path: ["textColor"],
        message: "La couleur doit être un code hexadécimal #RRGGBB.",
      })
    }
    for (const field of ["heading", "bannerText", "logoUrl"] as const) {
      const value = config[field]
      const maximum = field === "logoUrl" ? 2048 : 180
      if (
        value !== undefined &&
        (typeof value !== "string" || value.length > maximum)
      ) {
        context.addIssue({
          code: "custom",
          path: [field],
          message: `La valeur ${field} est invalide.`,
        })
      }
    }
    if (config.logoUrl !== undefined) {
      try {
        const logo = new URL(String(config.logoUrl))
        if (logo.protocol !== "http:" && logo.protocol !== "https:")
          throw new Error()
      } catch {
        context.addIssue({
          code: "custom",
          path: ["logoUrl"],
          message: "Le logo doit utiliser une URL HTTP ou HTTPS.",
        })
      }
    }
    if (
      config.roomIds !== undefined &&
      !z.array(idSchema).max(200).safeParse(config.roomIds).success
    ) {
      context.addIssue({
        code: "custom",
        path: ["roomIds"],
        message: "La sélection de salles est invalide.",
      })
    }
    if (
      config.groupIds !== undefined &&
      !z.array(idSchema).max(200).safeParse(config.groupIds).success
    ) {
      context.addIssue({
        code: "custom",
        path: ["groupIds"],
        message: "La sélection de groupes est invalide.",
      })
    }
    if (
      config.playlistId !== undefined &&
      !idSchema.safeParse(config.playlistId).success
    ) {
      context.addIssue({
        code: "custom",
        path: ["playlistId"],
        message: "La playlist sélectionnée est invalide.",
      })
    }
    if (
      config.roomId !== undefined &&
      !idSchema.safeParse(config.roomId).success
    ) {
      context.addIssue({
        code: "custom",
        path: ["roomId"],
        message: "La salle sélectionnée est invalide.",
      })
    }
    if (
      config.direction !== undefined &&
      !["left", "up", "right", "down"].includes(String(config.direction))
    ) {
      context.addIssue({
        code: "custom",
        path: ["direction"],
        message: "La direction doit être left, up, right ou down.",
      })
    }
    if (
      config.maxEvents !== undefined &&
      (typeof config.maxEvents !== "number" ||
        !Number.isInteger(config.maxEvents) ||
        config.maxEvents < 1 ||
        config.maxEvents > 50)
    ) {
      context.addIssue({
        code: "custom",
        path: ["maxEvents"],
        message:
          "Le nombre maximal d’événements doit être compris entre 1 et 50.",
      })
    }
    if (config.url !== undefined) {
      if (!isSupportedExternalMediaUrl(config.url)) {
        context.addIssue({
          code: "custom",
          path: ["url"],
          message:
            "Source non prise en charge. Utilisez YouTube, Vimeo ou une URL HTTPS de média depuis une origine autorisée.",
        })
      }
    }
  })

const playerWidgetSizeLimits = {
  clock: { minWidth: 12, maxWidth: 50, minHeight: 10, maxHeight: 40 },
  date: { minWidth: 12, maxWidth: 70, minHeight: 10, maxHeight: 40 },
  text: { minWidth: 12, maxWidth: 96, minHeight: 10, maxHeight: 90 },
  calendar: { minWidth: 20, maxWidth: 96, minHeight: 18, maxHeight: 90 },
  media: { minWidth: 20, maxWidth: 100, minHeight: 16, maxHeight: 100 },
  weather: { minWidth: 14, maxWidth: 50, minHeight: 12, maxHeight: 50 },
  "logo-banner": {
    minWidth: 20,
    maxWidth: 96,
    minHeight: 10,
    maxHeight: 35,
  },
  wayfinding: { minWidth: 20, maxWidth: 96, minHeight: 18, maxHeight: 90 },
} as const

export const playerWidgetSchema = z
  .object({
    id: idSchema,
    type: z.enum([
      "clock",
      "date",
      "text",
      "calendar",
      "media",
      "weather",
      "logo-banner",
      "wayfinding",
    ]),
    name: z.string().trim().min(1).max(180),
    x: z.number().min(0).max(100),
    y: z.number().min(0).max(100),
    width: z.number().min(8).max(100),
    height: z.number().min(8).max(100),
    zIndex: z.number().int().min(0).max(10_000).default(0),
    lowVision: z.boolean().default(false),
    locked: z.boolean().optional(),
    hidden: z.boolean().optional(),
    flowOrder: z.number().int().min(0).max(99).optional(),
    columnSpan: z
      .union([z.literal(3), z.literal(4), z.literal(6), z.literal(12)])
      .optional(),
    config: widgetConfigSchema,
  })

  .superRefine((widget, context) => {
    const limits = playerWidgetSizeLimits[widget.type]
    if (widget.width < limits.minWidth || widget.width > limits.maxWidth) {
      context.addIssue({
        code: "custom",
        path: ["width"],
        message: `La largeur du widget doit être comprise entre ${limits.minWidth} et ${limits.maxWidth} %.`,
      })
    }
    if (widget.height < limits.minHeight || widget.height > limits.maxHeight) {
      context.addIssue({
        code: "custom",
        path: ["height"],
        message: `La hauteur du widget doit être comprise entre ${limits.minHeight} et ${limits.maxHeight} %.`,
      })
    }
    if (widget.x + widget.width > 100) {
      context.addIssue({
        code: "custom",
        path: ["width"],
        message: "Le widget doit rester entièrement dans la largeur du canvas.",
      })
    }
    if (widget.y + widget.height > 100) {
      context.addIssue({
        code: "custom",
        path: ["height"],
        message: "Le widget doit rester entièrement dans la hauteur du canvas.",
      })
    }
  })

export const playlistItemSchema = z
  .object({
    id: idSchema,
    assetId: idSchema.optional(),
    url: z.string().trim().min(1).max(2048).optional(),
    durationSeconds: z.number().positive().max(86_400).optional(),
    transition: z.enum(["cut", "fade", "slide", "wipe", "zoom"]).default("cut"),
    transitionDurationSeconds: z.number().min(0).max(10).default(0),
    order: z.number().int().min(0),
  })
  .superRefine((item, context) => {
    if (item.transitionDurationSeconds > (item.durationSeconds ?? 30)) {
      context.addIssue({
        code: "custom",
        path: ["transitionDurationSeconds"],
        message: "La transition ne peut pas dépasser la durée du média.",
      })
    }
    if (Boolean(item.assetId) === Boolean(item.url)) {
      context.addIssue({
        code: "custom",
        message:
          "Un item doit référencer un média local ou une source externe, pas les deux.",
      })
    }
    if (item.url && !isSupportedExternalMediaUrl(item.url)) {
      context.addIssue({
        code: "custom",
        path: ["url"],
        message:
          "Source non prise en charge. Utilisez YouTube, Vimeo ou une URL HTTPS de média depuis une origine autorisée.",
      })
    }
  })

export const playlistDataSchema = z
  .object({
    items: z.array(playlistItemSchema).max(1000),
    screenIds: z.array(idSchema).max(500).default([]),
    groupIds: z.array(idSchema).max(200).default([]),
    state: z.enum(["draft", "published"]).default("published"),
  })
  .superRefine((playlist, context) => {
    for (const field of ["screenIds", "groupIds"] as const) {
      if (new Set(playlist[field]).size !== playlist[field].length) {
        context.addIssue({
          code: "custom",
          path: [field],
          message: "Les cibles de la playlist doivent être uniques.",
        })
      }
    }
  })

export const layoutDataSchema = z
  .object({
    schemaVersion: z.literal(1).default(1),
    format: z.enum(["landscape", "portrait"]),
    layoutMode: z.enum(["freeform", "flow"]).default("freeform"),
    displayTemplate: z.enum(["classic", "low-vision"]).default("classic"),
    screenComposition: z
      .enum(["calendar", "mixed", "media-only"])
      .default("calendar"),
    resolution: z.object({
      width: z.number().int().min(320).max(16_384),
      height: z.number().int().min(240).max(16_384),
    }),
    widgets: z.array(playerWidgetSchema).max(100),
    landscapeWidgets: z.array(playerWidgetSchema).max(100).optional(),
    background: z.string().max(120).optional(),
    state: z.enum(["draft", "active"]).default("draft"),
  })
  .superRefine((layout, context) => {
    if (layout.screenComposition === "media-only") {
      if (layout.layoutMode !== "flow") {
        context.addIssue({
          code: "custom",
          path: ["layoutMode"],
          message: "La composition média plein écran doit être responsive.",
        })
      }

      for (const collectionName of ["widgets", "landscapeWidgets"] as const) {
        const widgets = layout[collectionName]
        if (widgets === undefined) continue
        if (
          widgets.length !== 1 ||
          widgets[0]?.type !== "media" ||
          widgets[0]?.x !== 0 ||
          widgets[0]?.y !== 0 ||
          widgets[0]?.width !== 100 ||
          widgets[0]?.height !== 100 ||
          widgets[0]?.locked !== true ||
          widgets[0]?.columnSpan !== 12
        ) {
          context.addIssue({
            code: "custom",
            path: [collectionName],
            message:
              "La composition média plein écran doit contenir une seule zone média verrouillée sur tout le canvas.",
          })
        }
      }
    } else {
      for (const collectionName of ["widgets", "landscapeWidgets"] as const) {
        layout[collectionName]?.forEach((widget, index) => {
          if (widget.type !== "media") return
          if (widget.width > 80) {
            context.addIssue({
              code: "custom",
              path: [collectionName, index, "width"],
              message:
                "La largeur du widget doit être comprise entre 20 et 80 %.",
            })
          }
          if (widget.height > 80) {
            context.addIssue({
              code: "custom",
              path: [collectionName, index, "height"],
              message:
                "La hauteur du widget doit être comprise entre 16 et 80 %.",
            })
          }
        })
      }
    }

    if (layout.layoutMode === "flow") {
      for (const collectionName of ["widgets", "landscapeWidgets"] as const) {
        const widgets = layout[collectionName] || []
        const orders = new Set<number>()
        widgets.forEach((widget, index) => {
          if (widget.flowOrder === undefined) {
            context.addIssue({
              code: "custom",
              path: [collectionName, index, "flowOrder"],
              message: "L’ordre du widget est requis en mode responsive.",
            })
          } else if (orders.has(widget.flowOrder)) {
            context.addIssue({
              code: "custom",
              path: [collectionName, index, "flowOrder"],
              message: "Chaque widget doit avoir un ordre unique.",
            })
          } else {
            orders.add(widget.flowOrder)
          }
          if (widget.columnSpan === undefined) {
            context.addIssue({
              code: "custom",
              path: [collectionName, index, "columnSpan"],
              message: "La largeur en colonnes est requise en mode responsive.",
            })
          }
        })
      }
    }

    if (layout.layoutMode !== "freeform") return
    for (const collectionName of ["widgets", "landscapeWidgets"] as const) {
      const widgets = layout[collectionName] || []
      for (let leftIndex = 0; leftIndex < widgets.length; leftIndex += 1) {
        const left = widgets[leftIndex]
        for (
          let rightIndex = leftIndex + 1;
          rightIndex < widgets.length;
          rightIndex += 1
        ) {
          const right = widgets[rightIndex]
          const separated =
            left.x + left.width + 1 <= right.x ||
            right.x + right.width + 1 <= left.x ||
            left.y + left.height + 1 <= right.y ||
            right.y + right.height + 1 <= left.y
          if (!separated) {
            context.addIssue({
              code: "custom",
              path: [collectionName, rightIndex],
              message:
                "Les widgets doivent conserver un espace libre entre eux.",
            })
          }
        }
      }
    }
  })

export type PlayerWidget = z.infer<typeof playerWidgetSchema>
export type LayoutData = z.infer<typeof layoutDataSchema>

export const pairingInitSchema = z.object({
  deviceId: z.string().trim().min(16).max(180),
  deviceName: z.string().trim().min(1).max(180),
  platform: z.string().trim().min(1).max(80),
  publicKey: z.string().min(32).max(8192),
  instanceId: z.string().trim().min(1).max(180).optional(),
})

export const pairingApproveSchema = z.object({
  ticketId: idSchema,
  screenName: z.string().trim().min(1).max(180),
  roomId: idSchema.optional(),
  layoutId: idSchema.optional(),
})

export const pairingClaimSchema = z.object({
  ticketId: idSchema,
  pin: z.string().regex(/^\d{8}$/),
  nonce: z.string().min(32).max(512),
  deviceId: z.string().trim().min(16).max(180),
  proof: z.string().min(32).max(8192),
})

export const commandSchema = z.object({
  command: z.enum([
    "reload",
    "restart",
    "clear-cache",
    "refresh-layout",
    "set-language",
  ]),
  payload: z.record(z.string(), z.unknown()).default({}),
  idempotencyKey: z.string().min(16).max(180),
})

export const heartbeatSchema = z.object({
  deviceId: z.string().trim().min(16).max(180),
  status: z.enum(["online", "degraded", "offline"]),
  playerVersion: z.string().trim().max(80).optional(),
  metrics: z.record(z.string(), z.number()).default({}),
  currentLayoutId: idSchema.optional(),
  currentLayoutRevision: z.string().trim().max(512).nullable().optional(),
  currentCalendarRevision: z.string().trim().max(512).nullable().optional(),
})

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  search: z.string().trim().max(180).optional(),
})

export type ResourceRecordInput = z.infer<typeof resourceRecordSchema>
export type RoomInput = z.infer<typeof roomSchema>
export type MeetingInput = z.infer<typeof meetingSchema>
export type ScreenInput = z.infer<typeof screenSchema>

export type ApiErrorBody = {
  error: {
    code: string
    message: string
    requestId: string
    fieldErrors?: Record<string, string>
  }
}

type PageMeta = {
  limit: number
  offset: number
  total: number
}

export type Page<T,> = {
  records: T[]
  meta: PageMeta
}
