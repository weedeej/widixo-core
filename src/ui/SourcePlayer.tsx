import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { LoaderCircle } from 'lucide-react'
import { asset } from '../shared/bridge'
import type { Media } from '../shared/model'
import { invoke, Waveform } from './editor'

// Start with the original for instant playback. Devices with unsupported
// codecs can ask the host for an independent, seekable preview of this source.
export function SourcePlayer({
  media,
  autoPlay = false,
  start = 0,
  player,
  unavailable,
}: {
  media: Media
  autoPlay?: boolean
  start?: number
  player?: RefObject<HTMLMediaElement | null>
  unavailable?: (failed: boolean) => void
}) {
  const [mode, setMode] = useState<'original' | 'preparing' | 'preview' | 'failed'>('original')
  const [preview, setPreview] = useState<string>()
  const position = useRef(start)
  const element = useRef<HTMLMediaElement | null>(null)
  const ref = useCallback(
    (node: HTMLMediaElement | null) => {
      element.current?.pause()
      element.current = node
      if (player) player.current = node
    },
    [player],
  )
  useEffect(() => {
    unavailable?.(mode === 'preparing' || mode === 'failed')
    if (mode !== 'preparing') return
    const requestId = crypto.randomUUID()
    let live = true
    let pending = true
    void invoke('source_preview', { mediaId: media.id, requestId })
      .then((result) => {
        if (!live) return
        setPreview(result?.file)
        setMode(result?.file ? 'preview' : 'failed')
      })
      .catch(() => {
        if (live) setMode('failed')
      })
      .finally(() => {
        pending = false
      })
    return () => {
      live = false
      if (pending) void invoke('stop_source_preview', { requestId }).catch(() => {})
    }
  }, [mode, media.id, unavailable])
  if (mode === 'preparing')
    return (
      <div className="source-status" role="status">
        <LoaderCircle className="spin" />
        Preparing a compatible preview…
      </div>
    )
  if (mode === 'failed')
    return (
      <>
        {media.poster && <img alt="" src={asset(media.poster)} />}
        <div className="source-status" role="alert">
          Could not play this source.
          <button className="btn" onClick={() => setMode('original')}>
            Retry
          </button>
        </div>
      </>
    )
  const src = asset(mode === 'original' ? media.path : preview)
  function onError() {
    if (element.current?.currentTime) position.current = element.current.currentTime
    setMode(mode === 'original' ? 'preparing' : 'failed')
  }
  if (media.kind === 'image') return <img src={src} alt={media.name} onError={onError} />
  const props = {
    controls: true,
    autoPlay,
    preload: autoPlay ? 'auto' : 'metadata',
    'aria-label': media.name,
    ref,
    src,
    onError,
    onLoadedMetadata: () => {
      if (element.current && position.current > 0) element.current.currentTime = position.current
    },
  }
  if (media.kind === 'audio')
    return (
      <>
        <Waveform samples={media.waveform} />
        <audio {...props} />
      </>
    )
  return (
    <video
      {...props}
      playsInline
      poster={asset(media.poster)}
      onLoadedData={(e) => {
        // Chromium can play just the audio of a video with an unsupported
        // picture codec. In that case it never fires a media error.
        if (!e.currentTarget.videoWidth) onError()
      }}
    />
  )
}
