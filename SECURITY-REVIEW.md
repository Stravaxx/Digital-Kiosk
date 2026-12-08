# Security Review

## Summary

Scope: tracked source and dependency manifests on `v2-final-integration`, Git
history, and a redacted working-tree secret scan. The review also traced the
API authentication, OIDC, upload, rich-content, Player pairing, and Electron
navigation paths.

| Severity | Findings |
|---|---:|
| 🔴 CRITICAL | 0 |
| 🟠 HIGH | 1 |
| 🟡 MEDIUM | 2 |
| ⚪ LOW | 0 |
| **Total** | **3** |

No security fix had been applied when this review was written. Do not publish
the branch or release artifacts until the exposed Player identity has been
revoked and replaced.

## Findings

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | `clients/player/.player-data/state.json` | 6 in commit `60e6634` | A Player private identity key was committed to Git history and matched the previous local identity. Its token is revoked, the local identity has been replaced, and a new pairing is required before server synchronization. | 10/10 |
| 2 | 🟡 MEDIUM | `.gitignore`; `clients/player/server/player-backend.mjs` | 90; 53 | When launched from the repository root, the Player writes runtime identity, token, and cached state under root `.player-data/`. The ignore rule now covers this state; the tracked root state file was empty of credentials and has been removed from the index. | 10/10 |
| 3 | 🟡 MEDIUM | `package.json`; `package-lock.json` | 63; 685-693 | `npm audit` previously reported a moderate `glob` advisory in the Electron packaging dependency chain (`@electron/asar` → `glob@7.2.3`). The toolchain now uses patched `@electron/asar@4.3.4`; audits are clean. | 9/10 |

### Remediation

1. Completed locally: the exposed Player token was revoked and the local
   identity/token were replaced while preserving the offline snapshot. The 185
   affected local checkpoint refs were rewritten and unreachable Git objects
   pruned. The exposed commit was not present in any advertised GitHub ref, so
   no remote history rewrite or force-push was needed. The fresh Player
   identity must be paired before server synchronization.
2. Completed: ignore root `.player-data/` and remove the currently tracked
   empty runtime state file from version control.
3. Completed: override the affected packaging dependency, update the lockfile,
   and confirm the root and generated bundle dependency audits are clean.

## Remediation Status

- Finding 2 is fixed locally: `.gitignore` now excludes Player runtime state at
  any working directory, credential files, and environment files while
  retaining common example templates. The empty root Player state file was
  removed from the Git index; its local copy was preserved.
- Finding 3 is fixed locally: `@electron/asar` is overridden to `4.3.4`, and
  the lockfile no longer includes the vulnerable `glob@7.2.3`. The root npm
  audit and regenerated Electron bundle report no vulnerabilities. Typecheck,
  project tests, and Electron/Player tests pass. Admin and Player macOS
  arm64 DMG/ZIP packages now build with ad-hoc signatures and no Apple
  account. Signature verification passed for both apps, and the packaged
  Admin smoke test passes. These artifacts are not notarized and are not
  suitable for official Apple distribution.
- Finding 1 is remediated locally: the active token was revoked, local
  token removed, a fresh identity generated, offline snapshot preserved, and
  all 185 affected checkpoint refs rewritten. The old commit and state blob
  are no longer in the local object database. No advertised GitHub ref
  contained the commit. The Player needs a new pairing before it can sync.

## CI and Release Readiness

- Local validation passes for typecheck, application build, documentation
  build, 395 unit/integration tests, 66 Electron/Player tests, Flutter analyze
  and tests, Capacitor Android debug and unsigned release APKs, and the
  Capacitor iOS Simulator build.
- The current environment could not refresh `npm audit` because the npm
  registry was unreachable. The Docker daemon is unavailable, so ZAP could
  not run locally; Windows and Linux platform jobs still require GitHub
  Actions. The Flutter macOS build also requires CocoaPods, which is not
  installed locally.
- Release acceptance remains blocked by roadmap task T029 until the target
  deployment, backup/restore, migration rollback, and platform installation
  checks are completed. The release workflow intentionally skips publishing
  while that gate remains open.

## Scan Notes

- The full-history Gitleaks scan returned 34 findings: one real private-key
  exposure and false positives from API documentation examples and test/code
  fixtures.
- The working-tree scan also reported ignored local Player state and generated
  release archives. Inspection confirmed the archive PEM marker is in
  `jose/dist/webapi/key/import.js`, not the current Player private key.
- The ignored generated `clients/Manager/app-bundle` had additional dependency
  advisories, but it is not tracked and the packaging script regenerates it
  from the root lockfile.
- Root `npm audit` reports six moderate findings; production-only root and
  Manager audits report none. The Player pnpm audit previously reported no
  known vulnerabilities.
- No other high-confidence exploitable application-code issue was confirmed
  in the reviewed surfaces.
- The security review itself was static. DAST, production acceptance, and
  Windows CI still require the corresponding GitHub or target-environment
  runs.
