# F-002 — Release signing gate

**Severity:** MEDIUM  
**Confidence:** High  
**Status:** Fixed  
**Affected surface:** GitHub Actions release workflow

## Evidence

The release workflow previously did not fail closed when its update-signing
private key was absent and could upload unsigned Flutter platform packages.

## Risk

Publishing without signed update manifests weakens the integrity guarantee
used by the in-app updater. Publishing unsigned packages can also misrepresent
the packages as ready for distribution.

## Remediation and verification

`.github/workflows/release.yml` now fails when
`UPDATE_SIGNING_PRIVATE_KEY` is missing and does not upload unsigned Flutter
packages as release assets. `tests/security/release-workflow.test.ts` checks
both properties.

## Residual limitation

The workflow was not run on GitHub and no release was published as part of
this review. Native code signing and notarization remain platform-specific
release gates.
