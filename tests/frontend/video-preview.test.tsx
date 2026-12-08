import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { LocaleProvider } from "../../localization/react"
import {
  formatVideoTime,
  initialVideoPreviewState,
  videoPreviewReducer,
} from "../../src/components/VideoPreview"
import { VideoPreview } from "../../src/components/VideoPreview"

describe("video preview", () => {
  it("formats measured elapsed and total time", () => {
    expect(formatVideoTime(65.8)).toBe("1:05")
    expect(formatVideoTime(3661)).toBe("1:01:01")
    expect(formatVideoTime(Number.POSITIVE_INFINITY)).toBe("0:00")
  })

  it("uses browser metadata only after the video metadata loads", () => {
    const loading = videoPreviewReducer(initialVideoPreviewState, {
      type: "loaded-metadata",
      duration: 125.4,
      width: 1920,
      height: 1080,
    })

    expect(loading).toMatchObject({
      duration: 125.4,
      width: 1920,
      height: 1080,
      loading: false,
      error: null,
    })
    expect(
      videoPreviewReducer(initialVideoPreviewState, {
        type: "loaded-metadata",
        duration: Number.POSITIVE_INFINITY,
        width: 0,
        height: 0,
      }),
    ).toMatchObject({ duration: null, width: null, height: null })
  })

  it("tracks playback, clamps seeks, and clears errors when playback resumes", () => {
    const loaded = videoPreviewReducer(initialVideoPreviewState, {
      type: "loaded-metadata",
      duration: 60,
      width: 1280,
      height: 720,
    })
    const playing = videoPreviewReducer(loaded, {
      type: "playing",
      playing: true,
    })
    expect(playing.playing).toBe(true)

    const sought = videoPreviewReducer(playing, {
      type: "seek",
      currentTime: 90,
    })
    expect(sought.currentTime).toBe(60)

    const failed = videoPreviewReducer(sought, {
      type: "error",
      message: "Unable to decode video.",
    })
    expect(failed).toMatchObject({
      playing: false,
      loading: false,
      error: "Unable to decode video.",
    })
    expect(
      videoPreviewReducer(failed, { type: "playing", playing: true }),
    ).toMatchObject({ playing: true, error: null })
  })

  it("resets load and error state when switching the uploaded media source", () => {
    const failed = videoPreviewReducer(initialVideoPreviewState, {
      type: "error",
      message: "Unable to decode video.",
    })
    const reset = videoPreviewReducer(failed, { type: "source-changed" })
    expect(reset).toMatchObject({
      currentTime: 0,
      duration: null,
      loading: true,
      error: null,
      volume: 1,
    })
  })

  it("renders a keyboard-operable native video preview with custom labeled controls", () => {
    const markup = renderToStaticMarkup(
      <LocaleProvider app="admin">
        <VideoPreview src="/api/assets/asset-1/blob" name="Uploaded clip" />
      </LocaleProvider>,
    )

    expect(markup).toContain('<video')
    expect(markup).toContain('src="/api/assets/asset-1/blob"')
    expect(markup).toContain('aria-label="Uploaded clip"')
    expect(markup).toContain("aria-label=")
    expect(markup.match(/aria-label=/g)).toHaveLength(4)
    expect(markup).toContain('type="range"')
    expect(markup).not.toContain(" controls")
  })
})
