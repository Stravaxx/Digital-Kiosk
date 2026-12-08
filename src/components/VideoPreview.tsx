import { useEffect, useReducer, useRef, useState } from "react"
import {
  AlertCircle,
  LoaderCircle,
  Maximize,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from "lucide-react"
import { useLocale } from "../../localization/react"

export type VideoPreviewState = {
  currentTime: number
  duration: number | null
  width: number | null
  height: number | null
  volume: number
  playing: boolean
  loading: boolean
  error: string | null
}

export type VideoPreviewAction =
  | { type: "source-changed" }
  | { type: "loaded-metadata"; duration: number; width: number; height: number }
  | { type: "time-update"; currentTime: number }
  | { type: "seek"; currentTime: number }
  | { type: "volume"; volume: number }
  | { type: "playing"; playing: boolean }
  | { type: "loading"; loading: boolean }
  | { type: "error"; message: string }
  | { type: "clear-error" }

export const initialVideoPreviewState: VideoPreviewState = {
  currentTime: 0,
  duration: null,
  width: null,
  height: null,
  volume: 1,
  playing: false,
  loading: true,
  error: null,
}

export function videoPreviewReducer(
  state: VideoPreviewState,
  action: VideoPreviewAction,
): VideoPreviewState {
  switch (action.type) {
    case "source-changed":
      return { ...initialVideoPreviewState, volume: state.volume }
    case "loaded-metadata":
      return {
        ...state,
        duration:
          Number.isFinite(action.duration) && action.duration > 0
            ? action.duration
            : null,
        width: action.width > 0 ? action.width : null,
        height: action.height > 0 ? action.height : null,
        loading: false,
        error: null,
      }
    case "time-update":
    case "seek":
      return {
        ...state,
        currentTime: Math.max(
          0,
          Math.min(action.currentTime, state.duration ?? action.currentTime),
        ),
      }
    case "volume":
      return { ...state, volume: Math.max(0, Math.min(1, action.volume)) }
    case "playing":
      return { ...state, playing: action.playing, error: null }
    case "loading":
      return { ...state, loading: action.loading }
    case "error":
      return { ...state, loading: false, playing: false, error: action.message }
    case "clear-error":
      return { ...state, error: null }
  }
}

export function formatVideoTime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "0:00"
  const totalSeconds = Math.floor(seconds)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const remainder = totalSeconds % 60
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${minutes}:${String(remainder).padStart(2, "0")}`
}

export function VideoPreview({ src, name }: { src: string; name: string }) {
  const { t } = useLocale()
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [state, dispatch] = useReducer(
    videoPreviewReducer,
    initialVideoPreviewState,
  )
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenSupported, setFullscreenSupported] = useState(false)

  useEffect(() => {
    dispatch({ type: "source-changed" })
    const video = videoRef.current
    setFullscreenSupported(typeof video?.requestFullscreen === "function")
    const updateFullscreen = () => {
      setFullscreen(document.fullscreenElement === video)
    }
    document.addEventListener("fullscreenchange", updateFullscreen)
    return () => {
      document.removeEventListener("fullscreenchange", updateFullscreen)
      video?.pause()
    }
  }, [src])

  const togglePlayback = async () => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      dispatch({ type: "clear-error" })
      try {
        await video.play()
      } catch {
        dispatch({
          type: "error",
          message: t("admin.generic.videoPlaybackError"),
        })
      }
    } else {
      video.pause()
    }
  }

  const seek = (value: number) => {
    const video = videoRef.current
    if (!video || state.duration === null) return
    video.currentTime = value
    dispatch({ type: "seek", currentTime: value })
  }

  const setVolume = (value: number) => {
    const video = videoRef.current
    if (!video) return
    video.volume = value
    dispatch({ type: "volume", volume: value })
  }

  const toggleFullscreen = async () => {
    const video = videoRef.current
    if (!video || typeof video.requestFullscreen !== "function") return
    try {
      if (document.fullscreenElement === video) {
        await document.exitFullscreen()
      } else {
        await video.requestFullscreen()
      }
    } catch {
      setFullscreen(false)
      dispatch({
        type: "error",
        message: t("admin.generic.videoFullscreenError"),
      })
    }
  }

  const measuredDimensions =
    state.width !== null && state.height !== null
      ? `${state.width} × ${state.height}`
      : null

  return (
    <div className="video-preview">
      <div className="video-preview__stage">
        <video
          ref={videoRef}
          src={src}
          aria-label={name}
          playsInline
          preload="metadata"
          onLoadStart={() => dispatch({ type: "loading", loading: true })}
          onLoadedMetadata={(event) => {
            const video = event.currentTarget
            dispatch({
              type: "loaded-metadata",
              duration: video.duration,
              width: video.videoWidth,
              height: video.videoHeight,
            })
          }}
          onCanPlay={() => dispatch({ type: "loading", loading: false })}
          onWaiting={() => dispatch({ type: "loading", loading: true })}
          onTimeUpdate={(event) =>
            dispatch({
              type: "time-update",
              currentTime: event.currentTarget.currentTime,
            })
          }
          onPlay={() => dispatch({ type: "playing", playing: true })}
          onPause={() => dispatch({ type: "playing", playing: false })}
          onError={() =>
            dispatch({
              type: "error",
              message: t("admin.generic.videoLoadError"),
            })
          }
        />
        {state.loading && !state.error ? (
          <div className="video-preview__status" role="status">
            <LoaderCircle aria-hidden="true" className="video-preview__spinner" />
            <span>{t("admin.generic.videoLoading")}</span>
          </div>
        ) : null}
        {state.error ? (
          <div className="video-preview__error" role="alert">
            <AlertCircle aria-hidden="true" />
            <span>{state.error}</span>
          </div>
        ) : null}
      </div>
      <div className="video-preview__controls">
        <button
          type="button"
          className="video-preview__button"
          aria-label={
            state.playing
              ? t("admin.generic.videoPause")
              : t("admin.generic.videoPlay")
          }
          onClick={() => void togglePlayback()}
        >
          {state.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
        </button>
        <div className="video-preview__timeline">
          <input
            aria-label={t("admin.generic.videoSeek")}
            aria-valuetext={`${formatVideoTime(state.currentTime)} / ${formatVideoTime(state.duration)}`}
            type="range"
            min={0}
            max={state.duration ?? 0}
            step={0.1}
            value={state.currentTime}
            disabled={state.duration === null}
            onChange={(event) => seek(Number(event.currentTarget.value))}
          />
          <div className="video-preview__time" aria-live="off">
            <span>{formatVideoTime(state.currentTime)}</span>
            <span>{formatVideoTime(state.duration)}</span>
          </div>
        </div>
        <label className="video-preview__volume">
          <span className="video-preview__visually-hidden">
            {t("admin.generic.videoVolume")}
          </span>
          {state.volume === 0 ? (
            <VolumeX aria-hidden="true" />
          ) : (
            <Volume2 aria-hidden="true" />
          )}
          <input
            aria-label={t("admin.generic.videoVolume")}
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={state.volume}
            onChange={(event) => setVolume(Number(event.currentTarget.value))}
          />
        </label>
        {fullscreenSupported ? (
          <button
            type="button"
            className="video-preview__button"
            aria-label={
              fullscreen
                ? t("admin.generic.videoExitFullscreen")
                : t("admin.generic.videoFullscreen")
            }
            onClick={() => void toggleFullscreen()}
          >
            <Maximize aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {measuredDimensions ? (
        <p className="video-preview__dimensions">
          {t("admin.generic.videoDimensions")}: {measuredDimensions}
        </p>
      ) : null}
    </div>
  )
}
