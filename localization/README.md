# Localization

`locales.json` is the allowlisted BCP 47 registry. It names the default and
fallback locale, native/display names, direction, catalog version and consuming
applications. The shipped text catalogs are static JSON resources in
`translations/`; clients import those known resources at build time. No locale
value is used to construct a filesystem path or remote URL, and downloaded
catalogs are not supported.

## Selecting a locale

The deterministic priority is:

1. A valid explicit local preference (`digital-kiosk-locale`).
2. A valid server profile preference, when loaded by the administration app.
3. A trusted administrator preference, if a client supplies one.
4. The browser/operating-system language list.
5. `Accept-Language`, if passed to the resolver by a server integration.
6. The registry fallback (`fr-FR`).

Legacy server values `fr` and `en` normalize to `fr-FR` and `en-US`. An
unsupported regional variant falls back to the matching supported language
(for example, `en-CA` to `en-US`). An invalid locale never selects a path or
grants access. Changing language updates the UI without a reload and persists
only the selected locale; clearing the selection returns to system detection.

## Catalog conventions

- Use stable, dotted identifiers grouped by product/domain (`common.*`,
  `admin.*`, `player.*`), not translated text as keys.
- Text values are Unicode plain text. Curly-brace placeholders such as
  `{displayName}` are literal named variables; they are replaced as text and
  are never parsed as code, HTML or a template language.
- Render values through normal React text nodes. Never pass a translation to
  `dangerouslySetInnerHTML`, a URL, a filesystem path, a command or an import.
- Use `Intl.NumberFormat`, `Intl.DateTimeFormat`, and `Intl.PluralRules` for
  regional formatting and grammatical plural selection.
- Missing keys fall back to the default catalog, then to the stable key. CI
  rejects differences between the catalogs currently marked enabled.
- Keep API error codes and logs language-neutral/diagnostic; clients localize
  user-facing messages. Locales do not affect permissions, security settings,
  routes, time zones or business data.

To add a language, add its canonical metadata entry and an explicitly named
JSON catalog, add that filename to the static allowlist in
`scripts/validate-locales.ts`, then run `npm run i18n:validate` and the relevant
application builds. Never load arbitrary locale filenames. Catalogs are
versioned with `catalogVersion`; version 1 is bundled, offline, and contains no
executable or rich-text content. There is no remote catalog update or cache to
roll back.

Run catalog validation locally with:

```sh
npm run i18n:validate
```

The validator rejects invalid/duplicate JSON keys, prototype-sensitive keys,
oversized/deep input, invalid metadata, missing/unexpected message keys and
placeholder mismatches. It reads only the two filenames on its fixed allowlist
and never rewrites files. It runs in both CI and release workflows.

## Current application coverage

The shared runtime and catalogs are integrated into the administration
navigation, login, profile, setup/profile language preference, the About page,
interactive tutorial, release notes, dashboard, application shell and its
information/alert drawer, password recovery, instance management and switching,
system access states, room usage report and PDF export, the layout canvas
editor and layout availability state, screen pairing and diagnostics, quick
content replacement, screen and room management pages, calendar views and
event/recurrence workflows, general/broadcast/storage/alert settings, the
update center and its signed-update announcement, SMTP/report subscriptions and
send history, OIDC federation controls, account/group/custom-role
administration, monitoring and readiness diagnostics, the first-run setup
flow, authentication states, and media/playlist/template/alert/log generic
pages, plus the Electron launcher
and Player pairing/status flows. Player calendar dates use the active locale,
and built-in empty, unavailable and loading states are translated. Several
other Admin routes and some account/setup surfaces still contain untranslated
interface text. The English catalog does not yet provide complete
administration coverage, so English is intentionally not advertised as an
administration locale. Existing profile values of `en` fall back to French in
Admin until the complete interface is translated. Flutter Manager supports
French and English in its native Dart message catalog, plus automatic
system-language selection. Its catalog is typed by stable message identifiers,
tested for complete locale coverage, and renders interpolated values as text.
Dates and times use Flutter's locale-aware `MaterialLocalizations` formatters.
Server logs and business content remain independent of UI locale.

Keep the application list in metadata aligned with catalogs and tested UI
coverage; do not add a language to an application merely because its catalog
exists.
