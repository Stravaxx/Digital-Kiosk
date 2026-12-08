import { describe, expect, it } from "vitest"
import {
  buildReportCsv,
  buildReportPdf,
  nextReportRunAt,
  reportCsvCell,
} from "../../server/modules/operations/reports.js"

describe("automated operations reports", () => {
  it("schedules daily reports for today when the configured time is still ahead", () => {
    expect(
      nextReportRunAt(
        { frequency: "daily", dayOfWeek: 1, timeUtc: "08:00" },
        new Date("2026-01-12T07:59:00.000Z"),
      ),
    ).toBe("2026-01-12T08:00:00.000Z")
  })

  it("schedules daily reports for the next day after the configured time", () => {
    expect(
      nextReportRunAt(
        { frequency: "daily", dayOfWeek: 1, timeUtc: "08:00" },
        new Date("2026-01-12T08:00:00.000Z"),
      ),
    ).toBe("2026-01-13T08:00:00.000Z")
  })

  it("keeps a weekly report on today when its configured time is still ahead", () => {
    expect(
      nextReportRunAt(
        { frequency: "weekly", dayOfWeek: 1, timeUtc: "08:00" },
        new Date("2026-01-12T07:59:00.000Z"),
      ),
    ).toBe("2026-01-12T08:00:00.000Z")
  })

  it("schedules weekly reports for the following week after their configured time", () => {
    expect(
      nextReportRunAt(
        { frequency: "weekly", dayOfWeek: 1, timeUtc: "08:00" },
        new Date("2026-01-12T08:00:00.000Z"),
      ),
    ).toBe("2026-01-19T08:00:00.000Z")
  })

  it("quotes CSV values and neutralizes spreadsheet formulas", () => {
    expect(reportCsvCell('text,"value"')).toBe('"text,""value"""')
    expect(reportCsvCell("  =SUM(A1:A2)")).toBe('"\'  =SUM(A1:A2)"')
    expect(buildReportCsv([["Label", "+1"]])).toBe(
      'Indicateur,Valeur\r\n"Label","\'+1"',
    )
  })

  it("generates a PDF report", async () => {
    const pdf = await buildReportPdf([["Salles", 3]])

    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-")
    expect(pdf.length).toBeGreaterThan(100)
  })
})
