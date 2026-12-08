const directImageOrigins = new Set(["images.pexels.com", "images.unsplash.com"])
const directVideoOrigins = new Set(["videos.pexels.com"])

function getUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null
  try {
    const url = new URL(value)
    if (
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password ||
      url.hash
    ) {
      return null
    }
    return url
  } catch {
    return null
  }
}

export function classifyExternalMediaUrl(value) {
  const url = getUrl(value)
  if (!url) return null

  if (url.hostname === "youtu.be") {
    const videoId = url.pathname.split("/").filter(Boolean)[0]
    return videoId && /^[\w-]{11}$/.test(videoId)
      ? {
          kind: "embed",
          provider: "youtube",
          url: `https://www.youtube-nocookie.com/embed/${videoId}`,
        }
      : null
  }

  if (
    url.hostname === "youtube.com" ||
    url.hostname === "www.youtube.com" ||
    url.hostname === "m.youtube.com" ||
    url.hostname === "www.youtube-nocookie.com"
  ) {
    const videoId =
      url.pathname === "/watch"
        ? url.searchParams.get("v")
        : url.pathname.match(/^\/embed\/([\w-]{11})$/)?.[1]
    return videoId && /^[\w-]{11}$/.test(videoId)
      ? {
          kind: "embed",
          provider: "youtube",
          url: `https://www.youtube-nocookie.com/embed/${videoId}`,
        }
      : null
  }

  if (url.hostname === "vimeo.com" || url.hostname === "www.vimeo.com") {
    const videoId = url.pathname.match(/^\/(\d+)\/?$/)?.[1]
    return videoId
      ? {
          kind: "embed",
          provider: "vimeo",
          url: `https://player.vimeo.com/video/${videoId}`,
        }
      : null
  }

  if (url.hostname === "player.vimeo.com") {
    const videoId = url.pathname.match(/^\/video\/(\d+)\/?$/)?.[1]
    return videoId
      ? {
          kind: "embed",
          provider: "vimeo",
          url: `https://player.vimeo.com/video/${videoId}`,
        }
      : null
  }

  if (directImageOrigins.has(url.hostname)) {
    return {
      kind: "image",
      provider: "direct",
      url: url.toString(),
    }
  }

  if (directVideoOrigins.has(url.hostname)) {
    return {
      kind: "video",
      provider: "direct",
      url: url.toString(),
    }
  }

  return null
}

export function isSupportedExternalMediaUrl(value) {
  return classifyExternalMediaUrl(value) !== null
}
