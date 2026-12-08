type ParsedVersion = {
  core: [bigint, bigint, bigint]
  prerelease: string[]
}

function parseVersion(value: string): ParsedVersion | null {
  const match =
    /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/.exec(
      value,
    )
  if (!match) return null

  const prerelease = match[4] ? match[4].split(".") : []
  if (
    prerelease.some(
      (identifier) =>
        !identifier ||
        !/^[0-9A-Za-z-]+$/.test(identifier) ||
        (/^\d+$/.test(identifier) &&
          identifier.length > 1 &&
          identifier.startsWith("0")),
    )
  ) {
    return null
  }

  return {
    core: [BigInt(match[1]), BigInt(match[2]), BigInt(match[3])],
    prerelease,
  }
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseVersion(candidate)
  const installed = parseVersion(current)
  if (!next || !installed) return false

  for (let index = 0; index < next.core.length; index += 1) {
    if (next.core[index] !== installed.core[index]) {
      return next.core[index] > installed.core[index]
    }
  }

  if (!next.prerelease.length || !installed.prerelease.length) {
    return !next.prerelease.length && Boolean(installed.prerelease.length)
  }

  const count = Math.max(next.prerelease.length, installed.prerelease.length)
  for (let index = 0; index < count; index += 1) {
    const nextIdentifier = next.prerelease[index]
    const currentIdentifier = installed.prerelease[index]
    if (nextIdentifier === undefined) return false
    if (currentIdentifier === undefined) return true
    if (nextIdentifier === currentIdentifier) continue

    const nextIsNumeric = /^\d+$/.test(nextIdentifier)
    const currentIsNumeric = /^\d+$/.test(currentIdentifier)
    if (nextIsNumeric && currentIsNumeric) {
      return BigInt(nextIdentifier) > BigInt(currentIdentifier)
    }
    if (nextIsNumeric !== currentIsNumeric) return !nextIsNumeric
    return nextIdentifier > currentIdentifier
  }

  return false
}
