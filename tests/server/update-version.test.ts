import { describe, expect, it } from "vitest"
import { isNewerVersion } from "../../packages/contracts/src/semver.js"

describe("isNewerVersion", () => {
  it.each([
    ["2.1.0", "2.0.9", true],
    ["3.0.0", "2.99.99", true],
    ["2.0.1", "2.0.0", true],
    ["9007199254740993.0.0", "9007199254740992.999.999", true],
    ["2.0.0", "2.0.0", false],
    ["1.99.99", "2.0.0", false],
    ["v2.0.0", "2.0.0-rc.1", true],
    ["2.0.0-rc.2", "2.0.0-rc.1", true],
    ["2.0.0-rc.1", "2.0.0", false],
    ["2.0.0-1", "2.0.0-alpha", false],
    ["2.0.0-alpha.2", "2.0.0-alpha.10", false],
    ["2.0.0-01", "2.0.0-alpha", false],
    ["not-a-version", "2.0.0", false],
  ])("compares %s against %s", (candidate, current, expected) => {
    expect(isNewerVersion(candidate, current)).toBe(expected)
  })
})
