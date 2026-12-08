import { describe, expect, it } from "vitest"
import {
  formatDate,
  formatNumber,
  getLocaleMetadata,
  normalizeLocale,
  parseSafeJson,
  plural,
  resolveLocale,
  translate,
  validateTranslationCatalogs,
} from "../../localization/runtime"

describe("localization runtime", () => {
  it("uses explicit, profile, administrator, system, HTTP and default priorities", () => {
    expect(
      resolveLocale({
        explicit: "en-US",
        profile: "fr-FR",
        system: ["fr-FR"],
      }),
    ).toBe("en-US")
    expect(resolveLocale({ profile: "en", administrator: "fr-FR" })).toBe("en-US")
    expect(resolveLocale({ administrator: "fr" })).toBe("fr-FR")
    expect(resolveLocale({ system: ["en-CA", "fr-FR"] })).toBe("en-US")
    expect(resolveLocale({ acceptLanguage: "de-DE;q=0.9, en-GB;q=0.8" })).toBe("en-US")
    expect(resolveLocale({ acceptLanguage: "en-US;q=2, fr-FR;q=0.7" })).toBe(
      "fr-FR",
    )
    expect(resolveLocale({ acceptLanguage: "*, de-DE;q=0.9" })).toBe("fr-FR")
    expect(resolveLocale({})).toBe("fr-FR")
  })

  it("normalizes aliases and variants without constructing resource paths", () => {
    expect(normalizeLocale("en")).toBe("en-US")
    expect(normalizeLocale("en-CA")).toBe("en-US")
    expect(normalizeLocale("fr-CA")).toBe("fr-FR")
    expect(normalizeLocale("../../secret")).toBeNull()
    expect(normalizeLocale("/etc/passwd")).toBeNull()
    expect(normalizeLocale("..\\fr-FR")).toBeNull()
    expect(normalizeLocale("%2e%2e%2fsecret")).toBeNull()
    expect(normalizeLocale("e\u043en-US")).toBeNull()
    expect(normalizeLocale("en-US.extra")).toBeNull()
    expect(normalizeLocale("ar", "flutter")).toBeNull()
  })

  it("keeps placeholders inert and performs plain text interpolation", () => {
    const hostileText = "<script>globalThis.i18nExecuted = true</script>"
    expect(translate("en-US", "player.connectScreen")).toBe("Connect this display")
    expect(translate("en-US", "admin.nav.calendar")).toBe("Calendar")
    expect(translate("fr-FR", "admin.login.title")).toBe("Se connecter")
    expect(
      translate("en-US", "admin.login.stories.12.title"),
    ).toBe("One place for all your signage.")
    expect(translate("en-US", "common.unknownError")).toBe(
      "An unexpected error occurred.",
    )
    expect(
      translate("en-US", "player.pairingExpiration", {
        seconds: hostileText,
      }),
    ).toBe(`Expires in ${hostileText} seconds`)
    expect(translate("en-US", "player.pairingExpiration")).toBe(
      "Expires in {seconds} seconds",
    )
    expect(translate("en-US", "__proto__.polluted")).toBe("__proto__.polluted")
    expect(translate("fr-FR", "untranslated.key")).toBe("untranslated.key")
    expect(globalThis).not.toHaveProperty("i18nExecuted")
  })

  it("parses bounded JSON as prototype-free data and rejects duplicate or unsafe keys", () => {
    const data = parseSafeJson('{"safe":{"value":"ok"}}') as Record<string, unknown>
    expect(Object.getPrototypeOf(data)).toBeNull()
    expect(() => parseSafeJson('{"x":1,"x":2}')).toThrow(/Duplicate/)
    expect(() => parseSafeJson('{"__proto__":{"polluted":true}}')).toThrow(/Unsafe/)
    expect(() => parseSafeJson('{"constructor":{}}')).toThrow(/Unsafe/)
    expect(() => parseSafeJson('{"prototype":{}}')).toThrow(/Unsafe/)
    expect(() => parseSafeJson('{"x":')).toThrow()
    expect(() => parseSafeJson(`[${"[".repeat(30)}0${"]".repeat(30)}]`)).toThrow(/depth/)
    expect(() => parseSafeJson(JSON.stringify({ value: "x".repeat(10_001) }))).toThrow(/length/)
    expect(() => parseSafeJson(`"${"x".repeat(1024 * 1024)}"`)).toThrow(/size/)
  })

  it("rejects missing keys, invalid values and placeholder mismatches", () => {
    expect(
      validateTranslationCatalogs({
        "fr-FR": { one: "Bonjour {name}", nested: { two: "Deux" } },
        "en-US": { one: "Hello {user}", nested: { extra: "Other" } },
      }, ["fr-FR", "en-US"]),
    ).toEqual(
      expect.arrayContaining([
        'en-US: missing key "nested.two".',
        'en-US: unexpected key "nested.extra".',
        'en-US: placeholder mismatch at "one".',
      ]),
    )
    expect(validateTranslationCatalogs()).toEqual([])
  })

  it("formats localized numbers, dates, and plural categories with Intl", () => {
    expect(formatNumber("fr-FR", 1234.5)).toContain(",")
    expect(formatNumber("en-US", 1234.5)).toContain(".")
    expect(formatDate("en-US", new Date("2025-02-03T00:00:00Z"), {
      year: "numeric",
    })).toContain("2025")
    expect(plural("en-US", 1, { one: "item", other: "items" })).toBe("item")
    expect(plural("en-US", 3, { one: "item", other: "items" })).toBe("items")
    expect(getLocaleMetadata("player").map((item) => item.nativeName)).toEqual([
      "Français",
      "English",
    ])
    expect(getLocaleMetadata("admin").map((item) => item.nativeName)).toEqual([
      "Français",
      "English",
    ])
    expect(resolveLocale({ system: ["en-US"] }, "admin")).toBe("en-US")
  })

  it("provides localized room usage labels and duration units", () => {
    expect(translate("fr-FR", "admin.roomUsage.title")).toBe(
      "Utilisation des salles",
    )
    expect(translate("en-US", "admin.roomUsage.title")).toBe("Room usage")
    expect(
      plural("en-US", 2, {
        one: translate("en-US", "admin.roomUsage.duration.dayOne"),
        other: translate("en-US", "admin.roomUsage.duration.dayOther"),
      }).replace("{count}", formatNumber("en-US", 2)),
    ).toBe("2 days")
    expect(validateTranslationCatalogs()).toEqual([])
  })

  it("provides localized labels for the core Admin screens and layout editor", () => {
    expect(translate("en-US", "admin.screens.title")).toBe("Displays")
    expect(translate("en-US", "admin.screens.statusValues.degraded")).toBe(
      "Degraded",
    )
    expect(
      translate("en-US", "admin.rooms.confirmDelete", { name: "A-204" }),
    ).toBe("Permanently delete room “A-204”? This action cannot be undone.")
    expect(
      translate("en-US", "admin.canvas.weatherPrivacyNotice"),
    ).toContain("Open-Meteo")
    expect(
      translate("en-US", "admin.generic.transitions.fade"),
    ).toBe("Fade")
    expect(
      translate("en-US", "admin.generic.pages.playlists.description"),
    ).toBe("Create a playback order from available media.")
    expect(translate("fr-FR", "admin.canvas.saved")).toBe(
      "Layout enregistré.",
    )
    expect(translate("en-US", "admin.canvas.saved")).toBe("Layout saved.")
    expect(translate("fr-FR", "admin.nav.announcements")).toBe("Annonces")
    expect(
      translate("en-US", "admin.contentReplacement.announcement.title"),
    ).toBe("Current announcement")
    expect(validateTranslationCatalogs()).toEqual([])
  })

  it("provides localized calendar controls, recurrence, confirmations, and statuses", () => {
    expect(translate("fr-FR", "admin.calendar.views.month")).toBe("Mois")
    expect(translate("en-US", "admin.calendar.views.month")).toBe("Month")
    expect(
      translate("en-US", "admin.calendar.confirmDeleteSeries", {
        name: "Planning",
      }),
    ).toBe("Delete the “Planning” series and all its occurrences?")
    expect(translate("fr-FR", "admin.calendar.statusValues.cancelled")).toBe(
      "Annulé",
    )
    expect(translate("en-US", "admin.calendar.errors.endAfterStart")).toBe(
      "The end time must be after the start time.",
    )
    expect(validateTranslationCatalogs()).toEqual([])
  })

  it("provides localized instance settings and update-center messages", () => {
    expect(translate("fr-FR", "admin.settings.tabs.general")).toBe("Général")
    expect(translate("en-US", "admin.settings.tabs.storage")).toBe("Storage")
    expect(
      translate("en-US", "admin.settings.updates.versionAvailable", {
        version: "2.1.0",
      }),
    ).toBe("Version 2.1.0 available")
    expect(
      translate("fr-FR", "admin.settings.updates.installProgressPercent", {
        percent: 75,
      }),
    ).toBe("Progression de l’installation : 75 %")
    expect(validateTranslationCatalogs()).toEqual([])
  })

  it("provides localized SMTP and scheduled-report settings", () => {
    expect(
      translate("fr-FR", "admin.settings.reports.smtpHost"),
    ).toBe("Hôte SMTP")
    expect(
      translate("en-US", "admin.settings.reports.testEmailSent", {
        recipient: "admin@example.test",
      }),
    ).toBe("Test email sent to admin@example.test.")
    expect(
      translate("en-US", "admin.settings.reports.statusValues.failed"),
    ).toBe("Failed")
    expect(validateTranslationCatalogs()).toEqual([])
  })

  it("provides localized OIDC security guidance and monitoring diagnostics", () => {
    expect(translate("fr-FR", "admin.settings.oidc.title")).toBe(
      "Fédération OIDC",
    )
    expect(
      translate("en-US", "admin.settings.oidc.mappingDuplicateError", {
        line: 3,
        key: "admin",
      }),
    ).toBe("Line 3: “admin” appears more than once.")
    expect(
      translate("en-US", "admin.monitoring.pages.operations.title"),
    ).toBe("Operations")
    expect(
      translate("fr-FR", "admin.monitoring.mediaCount.other", {
        count: 4,
      }),
    ).toBe("4 médias")
    expect(
      translate("en-US", "admin.settings.securityManagement.grantPermission", {
        permission: "users:write",
      }),
    ).toBe("Grant users:write")
    expect(validateTranslationCatalogs()).toEqual([])
  })

  it("provides localized setup and verified-update announcements", () => {
    expect(translate("fr-FR", "admin.setup.title")).toBe(
      "Initialiser votre instance.",
    )
    expect(
      translate("en-US", "admin.setup.passwordTooShort"),
    ).toBe("The password must contain at least 12 characters.")
    expect(
      translate("en-US", "admin.updateAnnouncement.version", {
        version: "2.4.0",
      }),
    ).toBe("VERSION 2.4.0")
    expect(validateTranslationCatalogs()).toEqual([])
  })

  it("provides localized authentication and instance-switching states", () => {
    expect(
      translate("fr-FR", "admin.authStates.invalidCredentialsHelp"),
    ).toBe("Le compte ou le mot de passe est incorrect.")
    expect(
      translate("en-US", "admin.instanceChange.activeInstance", {
        name: "North campus",
      }),
    ).toBe("Active instance: North campus")
    expect(validateTranslationCatalogs()).toEqual([])
  })

  it("provides localized Player pairing and display states", () => {
    expect(translate("en-US", "admin.pairing.newPlayer")).toBe("New Player")
    expect(
      translate("en-US", "admin.screenDetail.description", {
        status: "Online",
      }),
    ).toBe("Online")
    expect(
      translate("fr-FR", "admin.screenDetail.commandSent"),
    ).toContain("prochain accusé de réception")
    expect(
      translate("en-US", "admin.systemState.backToOverview"),
    ).toBe("Back to overview")
    expect(
      translate("fr-FR", "admin.setup.instanceNameLoadFailed"),
    ).toBe("Le nom de l’instance n’a pas pu être chargé.")
    expect(validateTranslationCatalogs()).toEqual([])
  })

  it("provides localized dashboard, layout, and quick-content labels", () => {
    expect(translate("fr-FR", "admin.dashboard.noEventsToday")).toBe(
      "Aucun événement aujourd’hui",
    )
    expect(translate("en-US", "admin.dashboard.noEventsToday")).toBe(
      "No events today",
    )
    expect(
      translate("en-US", "admin.contentReplacement.lastPublished", {
        date: "Jan 4, 2025",
      }),
    ).toBe("Last publication confirmed on Jan 4, 2025.")
    expect(
      translate("fr-FR", "admin.contentReplacement.sourceUnavailable", {
        source: "Playlist",
      }),
    ).toBe("Playlist indisponible")
    expect(
      translate("en-US", "admin.layouts.unavailable"),
    ).toBe("In progress — unavailable")
    expect(
      translate("en-US", "admin.routeHeaders.settingsDescription"),
    ).toContain("delivery")
    expect(validateTranslationCatalogs()).toEqual([])
  })

  it("provides localized password recovery messages", () => {
    expect(translate("fr-FR", "admin.passwordReset.invalidLink")).toBe(
      "Lien de récupération invalide",
    )
    expect(
      translate("en-US", "admin.passwordReset.confirmPassword"),
    ).toBe("Confirm password")
    expect(validateTranslationCatalogs()).toEqual([])
  })

  it("provides localized shell, filter, and instance-management labels", () => {
    expect(translate("fr-FR", "admin.shell.signOut")).toBe("Déconnexion")
    expect(translate("en-US", "admin.shell.checkingAccess")).toBe(
      "Checking access",
    )
    expect(translate("fr-FR", "admin.filters.allStatuses")).toBe(
      "Tous les états",
    )
    expect(
      translate("en-US", "admin.instances.created", {
        name: "Main office",
      }),
    ).toBe("Instance “Main office” created.")
    expect(translate("fr-FR", "admin.authStates.retry")).toBe("Réessayer")
    expect(validateTranslationCatalogs()).toEqual([])
  })
})
