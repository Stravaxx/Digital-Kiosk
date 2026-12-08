import { describe, expect, it } from "vitest"
import {
  formatHumanBytes,
  parseHumanBytes,
} from "../../src/components/settingsUtils"

describe("storage size settings", () => {
  it.each([
    ["500 Mo", 500 * 1024 ** 2],
    ["500M", 500 * 1024 ** 2],
    ["2 Go", 2 * 1024 ** 3],
    ["2G", 2 * 1024 ** 3],
    ["1 To", 1024 ** 4],
    ["1T", 1024 ** 4],
    ["1,5 MiB", Math.round(1.5 * 1024 ** 2)],
    ["1048576", 1024 ** 2],
  ])("parses %s into bytes", (input, expected) => {
    expect(parseHumanBytes(input)).toBe(expected)
  })

  it.each(["", "0 Mo", "-1 Go", "2 MB/s", "1,2,3 Go", "9007199254740992 o"])(
    "rejects invalid size %s",
    (input) => {
      expect(parseHumanBytes(input)).toBeNull()
    },
  )

  it("formats byte counts with readable units", () => {
    expect(formatHumanBytes(500 * 1024 ** 2)).toBe("500 Mo")
    expect(formatHumanBytes(2 * 1024 ** 3)).toBe("2 Go")
    expect(formatHumanBytes(0)).toBe("0 o")
  })
})
