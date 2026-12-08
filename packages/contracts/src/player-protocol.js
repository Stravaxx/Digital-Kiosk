export const PLAYER_PROTOCOL_VERSION = 1
export const MINIMUM_PLAYER_VERSION = "2.0.0"
export const SUPPORTED_LAYOUT_SCHEMA_VERSIONS = [1]
export const DEFAULT_OFFLINE_RETENTION_DAYS = 7
export const MAX_OFFLINE_RETENTION_DAYS = 90

export function isPlayerVersionSupported(
  version,
  minimumVersion = MINIMUM_PLAYER_VERSION,
) {
  if (
    typeof version !== "string" ||
    !/^\d+\.\d+\.\d+$/.test(version) ||
    typeof minimumVersion !== "string" ||
    !/^\d+\.\d+\.\d+$/.test(minimumVersion)
  ) {
    return false
  }
  const current = version.split(".").map(Number)
  const minimum = minimumVersion.split(".").map(Number)
  for (let index = 0; index < minimum.length; index += 1) {
    if (current[index] !== minimum[index]) {
      return current[index] > minimum[index]
    }
  }
  return true
}

export function isSupportedLayoutSchemaVersion(version) {
  return SUPPORTED_LAYOUT_SCHEMA_VERSIONS.includes(version)
}
