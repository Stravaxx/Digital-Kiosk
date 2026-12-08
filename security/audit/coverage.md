# Security Audit Coverage

**Review date:** 2026-11-25; dependency revalidation: 2026-12-07  
**Repository:** Stravaxx/Digital-Kiosk  
**Interpretation:** “Pass” means the named local check completed successfully;
it is not proof of vulnerability absence. Unavailable or external checks are
explicitly marked as not run.

| Surface | Evidence/check | Result | Not covered |
|---|---|---|---|
| Root Node.js/Fastify dependencies | `npm audit --audit-level=high`; production audit at moderate threshold | High threshold passes; one moderate Glob advisory remains in development-only Electron ASAR chain; production graph has 0 findings | Dependency behavior, zero-days, external registry availability |
| Electron Manager dependencies | `npm audit --prefix clients/Manager --audit-level=moderate` | Pass; 0 known vulnerabilities reported after lockfile refresh | Packaged runtime on all operating systems |
| Player dependencies | Pinned pnpm audit at high threshold | Pass; no known vulnerabilities reported after lockfile refresh | Runtime behavior and native app store distribution |
| Admin/API code | Existing API/authentication, migration, typecheck and root test evidence in the roadmap | Local suites previously passed | Full endpoint × role × instance authorization matrix |
| Electron | `npm run test:electron` and production renderer/build evidence from the roadmap | Local checks previously passed | Native Windows/Linux/macOS install, signing, notarization and packaged hostile-content testing |
| Player | Player build, backend/cache tests recorded in the roadmap | Local checks previously passed | Offline acceptance on every delivered runtime and physical Android/iOS/iPadOS acceptance |
| Flutter Manager | `flutter analyze`; `flutter test` | Pass; 61 tests | Physical-device verification, platform signing/provisioning and release distribution |
| Android transport policy | Manifest `usesCleartextTraffic=false`; regression assertion in release-workflow test; Android HTTPS widget/session tests | Pass | Device-level network capture and validation of all installed plugin traffic |
| Release workflow | `tests/security/release-workflow.test.ts` | Pass; 3 tests | Execution on GitHub runners and publication/verification of an actual release |
| CI security controls | Workflow definitions include dependency review, OSV, full-history Gitleaks, CodeQL and ZAP baseline | Defined; not executed in this local review | Runner permissions/behavior, SARIF results, DAST findings from GitHub execution |
| Secrets/configuration | Tracked-file check and targeted local history inspection | No tracked runtime state; ignored local Player state contains a private PEM in local-only history | Gitleaks was unavailable locally; remote exposure of local-only commits is unverified |
| Persistence/migrations | Migration and backup/restore suites recorded as passing in the roadmap | Local test evidence available | Production data backup, restore, rollback and target database exercise |
| Production deployment | No production credentials/data used | Not run | TLS, proxy/origin configuration, production health, deployment rollback |
| Dynamic security testing | ZAP baseline workflow is defined | Not run in this review | Authenticated DAST, fuzzing, manual penetration test and full threat-model exercise |

## Reproducible local checks

Dependency checks (the root full audit intentionally uses the release
workflow's high threshold because a moderate Electron packaging advisory
remains):

```sh
npm audit --audit-level=high
npm audit --omit=dev --audit-level=moderate
npm audit --prefix clients/Manager --audit-level=moderate
npm exec --yes --package=pnpm@9.15.9 -- pnpm --dir clients/player audit --audit-level high
```

Focused regressions:

```sh
npm exec -- vitest run tests/security/release-workflow.test.ts
cd clients/flutter-manager
flutter analyze
flutter test
```

The local Player runtime state and its history were not modified or deleted.
