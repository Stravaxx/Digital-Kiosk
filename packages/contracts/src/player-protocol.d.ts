export const PLAYER_PROTOCOL_VERSION: number
export const MINIMUM_PLAYER_VERSION: string
export const SUPPORTED_LAYOUT_SCHEMA_VERSIONS: readonly number[]
export const DEFAULT_OFFLINE_RETENTION_DAYS: number
export const MAX_OFFLINE_RETENTION_DAYS: number

export function isPlayerVersionSupported(
  version: unknown,
  minimumVersion?: string,
): boolean
export function isSupportedLayoutSchemaVersion(version: unknown): boolean
