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

No security fix was applied during this review. Do not publish the branch or
release artifacts until the exposed Player identity has been revoked and
replaced.

## Findings

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | `clients/player/.player-data/state.json` | 6 in commit `60e6634` | A Player private identity key was committed to Git history. It matches the current local Player identity. The key alone does not satisfy the API's separate device-token authentication, but it compromises proof-of-identity and must be revoked and replaced. | 10/10 |
| 2 | 🟡 MEDIUM | `.gitignore`; `clients/player/server/player-backend.mjs` | 89; 53 | When launched from the repository root, the Player writes runtime identity, token, and cached state under root `.player-data/`. Only `clients/player/.player-data/` is ignored. The tracked root state file is currently empty of credentials, but future runtime secrets could be staged and committed. | 10/10 |
| 3 | 🟡 MEDIUM | `package.json`; `package-lock.json` | 181; 714-718 | `npm audit` reports a moderate `glob` advisory in the Electron packaging dependency chain (`@electron/asar` → `glob@7.2.3`). Production-only dependency audit is clean; this finding is limited to the build/package toolchain. | 9/10 |

### Remediation

1. Revoke the affected Player identity/token on the server and pair the device
   again so it receives a new key. The current key must be treated as
   compromised. Removing the historical blob from Git requires a coordinated
   history rewrite and is intentionally not performed here.
2. Ignore root `.player-data/` and remove the currently tracked empty runtime
   state file from version control.
3. Upgrade or safely override the affected packaging dependency, then validate
   Electron packaging on supported platforms before changing the lockfile.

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
- This was a static review. No DAST, production test, or Windows CI run for
  this commit was performed.
