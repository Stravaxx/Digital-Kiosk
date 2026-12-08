export type PdfLine = {
  text: string
  size?: number
  bold?: boolean
}

function pdfText(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[·•]/g, " - ")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/[\\()]/g, "\\$&")
}

function wrapLine(text: string, limit = 92) {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ""
  for (const word of words) {
    if (line && `${line} ${word}`.length > limit) {
      lines.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  if (line) lines.push(line)
  return lines
}

function splitPages(lines: PdfLine[]) {
  const pages: PdfLine[][] = [[]]
  let lineCount = 0
  for (const line of lines) {
    const wrapped = wrapLine(line.text)
    for (const text of wrapped) {
      if (lineCount >= 49) {
        pages.push([])
        lineCount = 0
      }
      pages[pages.length - 1].push({ ...line, text })
      lineCount += 1
    }
  }
  return pages
}

function pageContent(lines: PdfLine[]) {
  let y = 790
  const commands = ["BT"]
  for (const line of lines) {
    const size = line.size || 10
    y -= line.size ? size + 8 : 15
    if (y < 42) break
    commands.push(
      `/${line.bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 50 ${y} Tm (${pdfText(line.text)}) Tj`,
    )
  }
  commands.push("ET")
  return commands.join("\n")
}

export function buildRoomUsagePdf(lines: PdfLine[]) {
  const pages = splitPages(lines)
  const pageObjectIds = pages.map((_, index) => 5 + index * 2)
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ]

  pages.forEach((linesForPage, index) => {
    const pageId = pageObjectIds[index]
    const contentId = pageId + 1
    const content = pageContent(linesForPage)
    objects[pageId - 1] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`
    objects[contentId - 1] =
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
  })

  let output = "%PDF-1.4\n"
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(output.length)
    output += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xrefOffset = output.length
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets.slice(1)) {
    output += `${String(offset).padStart(10, "0")} 00000 n \n`
  }
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  return new Blob([output], { type: "application/pdf" })
}
