# F-001 — Android global cleartext traffic

**Severity:** MEDIUM  
**Confidence:** High  
**Status:** Fixed  
**Affected surface:** Flutter Manager Android application

## Evidence

`clients/flutter-manager/android/app/src/main/AndroidManifest.xml` previously
enabled `android:usesCleartextTraffic`. This application-wide policy allowed
HTTP traffic even though the mobile session code requires HTTPS on Android.

## Risk

A future HTTP call or plugin path could transmit credentials or other data in
cleartext, exposing it to network observers or an active intermediary.

## Remediation and verification

The application manifest now sets `android:usesCleartextTraffic="false"`.
`tests/security/release-workflow.test.ts` asserts the native policy, and
Flutter session/widget tests verify the Android HTTPS requirement and that an
HTTP endpoint is not contacted.

## Residual limitation

No physical-device packet capture or complete review of traffic emitted by
every installed native plugin was performed.
