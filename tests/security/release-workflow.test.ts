import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const releaseWorkflow = readFileSync(
  new URL("../../.github/workflows/release.yml", import.meta.url),
  "utf8",
)
const androidManifest = readFileSync(
  new URL(
    "../../clients/flutter-manager/android/app/src/main/AndroidManifest.xml",
    import.meta.url,
  ),
  "utf8",
)

describe("release security gates", () => {
  it("fails release publication when the update signing key is missing", () => {
    const signingStep = releaseWorkflow.match(
      /- name: Create signed server update manifests[\s\S]*?(?=\n      - name: Publish GitHub Release)/,
    )?.[0]

    expect(signingStep).toContain("UPDATE_SIGNING_PRIVATE_KEY is required")
    expect(signingStep).toMatch(/if \[ -z "\$UPDATE_SIGNING_PRIVATE_KEY" \][\s\S]*?exit 1/)
    expect(signingStep).not.toContain("exit 0")
  })

  it("does not publish unsigned Flutter packages", () => {
    expect(releaseWorkflow).not.toMatch(
      /name:\s*flutter-(?:android|linux|windows|apple)\b/,
    )
  })

  it("disables Android cleartext traffic in the native manifest", () => {
    expect(androidManifest).toContain('android:usesCleartextTraffic="false"')
  })
})
