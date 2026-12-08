import { describe, expect, it } from "vitest"
import { buildRoomUsagePdf } from "../../src/components/roomUsagePdf"

describe("room usage PDF generation", () => {
  it("creates a downloadable PDF with selectable report text and valid page references", async () => {
    const pdf = buildRoomUsagePdf([
      { text: "Room usage report", size: 20, bold: true },
      { text: "Salle Étoile · Réunion annulée · 10:00–11:00" },
    ])
    const contents = await pdf.text()
    expect(pdf.type).toBe("application/pdf")
    expect(contents.startsWith("%PDF-1.4")).toBe(true)
    expect(contents).toContain("(Salle Etoile")
    expect(contents).toContain("xref")
    expect(contents.trimEnd().endsWith("%%EOF")).toBe(true)
  })

  it("splits long reports into multiple PDF pages", async () => {
    const pdf = buildRoomUsagePdf(
      Array.from({ length: 60 }, (_, index) => ({
        text: `Room event ${index + 1}`,
      })),
    )
    const contents = await pdf.text()
    expect(contents).toContain("/Count 2")
    expect(contents).toContain("/Type /Page")
  })
})
