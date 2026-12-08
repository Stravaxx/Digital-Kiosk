import { describe, expect, it } from "vitest"
import { formatDashboardCount } from "../../src/dashboardMetrics"

describe("dashboard count formatting", () => {
  it("preserves valid zero and positive integer counts", () => {
    expect(formatDashboardCount(0)).toBe(0)
    expect(formatDashboardCount(14)).toBe(14)
  })

  it("does not turn missing or invalid metrics into zero", () => {
    for (const value of [undefined, null, "unknown", Number.NaN, -1, 1.5]) {
      expect(formatDashboardCount(value)).toBe("—")
    }
  })
})
