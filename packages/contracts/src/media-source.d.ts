export type ExternalMediaSource = {
  kind: "image" | "video" | "embed"
  provider: "direct" | "youtube" | "vimeo"
  url: string
}

export function classifyExternalMediaUrl(
  value: unknown,
): ExternalMediaSource | null

export function isSupportedExternalMediaUrl(value: unknown): boolean
