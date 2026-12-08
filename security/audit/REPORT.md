# Digital Kiosk — Security Review Report

**Review date:** 2026-11-25  
**Scope:** Repository review and local validation for Stravaxx/Digital-Kiosk  
**Languages/frameworks:** TypeScript/JavaScript (Fastify, React, Electron,
Capacitor), Dart/Flutter, Android manifest configuration, SQL/TypeORM,
GitHub Actions

## Findings summary

| Severity | Findings identified in this review | Current status |
|---|---:|---|
| 🔴 CRITICAL | 0 | — |
| 🟠 HIGH | 0 | — |
| 🟡 MEDIUM | 2 | Both corrected and covered by regression tests |
| ⚪ LOW | 0 | — |

**Confirmed unresolved vulnerabilities:** none identified in the reviewed
changes. This is not a security certification; see the coverage limits below.
The three older HIGH findings and historical dependency observations remain
documented in [`../../docs/security-audit/security-findings.md`](../../docs/security-audit/security-findings.md)
and were not re-audited line by line in this follow-up.

## Confirmed findings

### F-001 — Android allowed cleartext traffic globally

**Severity:** MEDIUM  
**Confidence:** High  
**Status:** Fixed

- **Location:** `clients/flutter-manager/android/app/src/main/AndroidManifest.xml:9`
- **Cause:** The Android application manifest allowed cleartext traffic
  application-wide. The Flutter session code already requires HTTPS on
  Android, but a permissive native default could allow a future HTTP code path
  or plugin to bypass that application-level guard.
- **Risk:** Sensitive mobile requests could be exposed over an unencrypted
  network if any code path issued cleartext traffic.
- **Correction:** Set `android:usesCleartextTraffic="false"`. The
  `tests/security/release-workflow.test.ts` regression test checks this
  manifest policy; Flutter widget and session tests cover the HTTPS-required
  Android behavior.

See [`findings/F-001-android-cleartext.md`](./findings/F-001-android-cleartext.md).

### F-002 — Release could publish without signed update manifests

**Severity:** MEDIUM  
**Confidence:** High  
**Status:** Fixed

- **Location:** `.github/workflows/release.yml:456-464`
- **Cause:** The release path did not fail closed when the update-signing
  private key was absent, and unsigned Flutter packages were included among
  release artifacts.
- **Risk:** A release could be published without verifiable update metadata or
  could present unsigned platform packages as release deliverables.
- **Correction:** The workflow now fails if `UPDATE_SIGNING_PRIVATE_KEY` is
  missing and excludes unsigned Flutter packages from release uploads.
  `tests/security/release-workflow.test.ts` contains regression assertions for
  both requirements.

See [`findings/F-002-release-signing.md`](./findings/F-002-release-signing.md).

## Dependency audit

The following audits completed on 2026-11-25 with **no known vulnerabilities
reported**:

- Root dependencies: `npm audit --audit-level=moderate`
- Root production dependencies: `npm audit --omit=dev --audit-level=moderate`
- Electron Manager: `npm audit --prefix clients/Manager --audit-level=moderate`
- Player: `pnpm --dir clients/player audit --audit-level moderate` using the
  package's pinned pnpm version

These are registry advisories for the resolved dependency graphs at the time
of the scan; they do not prove dependency code is safe or detect
configuration/runtime vulnerabilities.

### Dependency revalidation — 2026-12-07

The release dependency checks were rerun after registry advisories changed:

- Root `npm audit --audit-level=high` passes with no high or critical findings.
  One moderate Glob advisory remains through `@electron/asar@3.4.1` in the
  Electron packaging toolchain (six affected packages in the dependency
  chain). The available automatic npm fix downgrades `electron-builder` across
  a major version, so that change was not applied without compatibility
  validation.
- Root production dependencies pass `npm audit --omit=dev
  --audit-level=moderate` with zero findings.
- Electron Manager passes `npm audit --prefix clients/Manager
  --audit-level=moderate` after updating React Router and its tar override.
- Player passes its pinned pnpm audit with no known vulnerabilities after
  updating the vulnerable transitive package overrides.

## Secrets and local history

- No private key value is included in this report.
- `clients/player/.player-data/state.json` is ignored and not tracked by Git.
  Local Git history contains commits that changed this runtime state and
  therefore contains a private PEM key.
- The affected commits are not ancestors of `origin/main`; the current `HEAD`
  matches `origin/main`. No evidence of publication to the remote repository
  was found during this check. Exposure outside this local repository is
  unknown.
- Do not publish or push the local-only commits containing that state. If the
  key was used outside this local development instance, rotate/revoke it and
  follow the operator's approved local-history cleanup process. The ignored
  runtime state was not deleted or rewritten.
- Gitleaks was not run locally. The repository's security workflow defines a
  full-history Gitleaks scan; that GitHub-hosted workflow was not executed in
  this review.

## Validation evidence

- Latest root npm audit has no high or critical findings; one moderate,
  development-only Electron ASAR/Glob advisory remains. Root production,
  Electron Manager and Player audits report no known vulnerabilities.
- `npm test`: 393 tests passed; `npm run test:electron`: 66 tests passed;
  typecheck and Admin/API, Manager, Player and website builds passed on
  2026-12-07.
- `npm exec -- vitest run tests/security/release-workflow.test.ts`: 3 tests
  passed.
- Flutter `flutter analyze`: no issues.
- Flutter `flutter test`: all 61 tests passed.
- Existing local validation also includes the root test suite, Electron test
  suite, Player build, API/type checks and docs build as recorded in the
  roadmap and earlier audit notes; not all were rerun as part of this
  follow-up.

## Coverage limits and residual risk

The audit coverage and exact execution status are recorded in
[`coverage.md`](./coverage.md). In particular, no physical-device acceptance,
complete endpoint-by-role authorization matrix, GitHub-hosted workflow run,
production deployment/restore, or full penetration test was performed.
Automated tests and static configuration checks do not replace those
validations.

**Conclusion:** the two confirmed code findings from the follow-up are
corrected and regression-tested. High and critical dependency advisories
discovered in the release revalidation were remediated; the remaining
moderate Electron packaging advisory is documented above. The audit
deliverable is complete; production readiness and external runtime
acceptance remain open.
