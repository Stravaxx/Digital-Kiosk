const byteUnits: Record<string, number> = {
  b: 1,
  o: 1,
  octet: 1,
  octets: 1,
  k: 1024,
  kb: 1024,
  ko: 1024,
  kib: 1024,
  m: 1024 ** 2,
  mb: 1024 ** 2,
  mo: 1024 ** 2,
  mib: 1024 ** 2,
  g: 1024 ** 3,
  gb: 1024 ** 3,
  go: 1024 ** 3,
  gib: 1024 ** 3,
  t: 1024 ** 4,
  tb: 1024 ** 4,
  to: 1024 ** 4,
  tib: 1024 ** 4,
}

export function parseHumanBytes(value: string): number | null {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*([a-zA-Z]+)?\s*$/.exec(value)
  if (!match) return null

  const amount = Number(match[1].replace(",", "."))
  const unit = (match[2] || "o").toLocaleLowerCase("fr-FR")
  const multiplier = byteUnits[unit]
  const bytes = amount * multiplier
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    multiplier === undefined ||
    !Number.isSafeInteger(Math.round(bytes))
  ) {
    return null
  }
  return Math.round(bytes)
}

export function formatHumanBytes(value: number): string {
  if (!Number.isFinite(value) || value < 0) return ""
  const units = ["o", "Ko", "Mo", "Go", "To"]
  let unitIndex = 0
  let amount = value
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024
    unitIndex += 1
  }
  return `${amount.toLocaleString("fr-FR", {
    maximumFractionDigits: 3,
  })} ${units[unitIndex]}`
}
