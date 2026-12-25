import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  CloudUpload,
  Expand,
  LoaderCircle,
  Maximize,
  Minimize,
  Pause,
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { asset } from '../shared/bridge'
import { activeVideoAt, clipMediaIds, durationOf } from '../shared/model'
import { visualSegments } from '../shared/edit'
import { epsilon } from '../shared/edit/timing'
import { format, IconButton, invoke, mobile, stamp, useEditor } from './editor'
import { cloud } from './cloud-mode'
import { covers, previewBuffer, type Preview } from './preview-buffer'
import { BrowserPreview as LocalPreview } from './preview-port'
export function Monitor() {
  const {
    previewProject: project,
    timelineTab,
    playable,
    agent,
    time,
    seek,
    seekRevision,
    reportTime,
    playing,
    play,
    setPlaying,
    open,
    missing,
    run,
  } = useEditor()
  const { timeline, media } = project
  const { width, height, fps } = timeline
  const total = durationOf(timeline)
  const video = useRef<HTMLVideoElement>(null)
  const standby = useRef<HTMLVideoElement>(null)
  const warming = useRef<{ next: HTMLVideoElement; limit: number } | null>(null)
  const stage = useRef<HTMLElement>(null)
  const [muted, mute] = useState(false)
  const [expanded, expand] = useState(false)
  const [buffer, setBuffer] = useState<{ key: string; files: Preview[] }>()
  const [failed, setFailed] = useState<{ key: string; time: number; reason: string }>()
  const [playerError, setError] = useState('')
  const [attempt, retry] = useState(0)
  const key = useMemo(() => {
    // Generating a new score or importing unused media doesn't change this preview.
    const used = new Set(timeline.clips.flatMap(clipMediaIds))
    const sources = media.filter((m) => used.has(m.id)).map((m) => [m.id, m.path, m.poster])
    return JSON.stringify([
      project.id,
      timeline,
      timelineTab,
      missing.filter((id) => used.has(id)),
      sources,
      attempt,
    ])
  }, [project.id, timeline, timelineTab, missing, media, attempt])
  const files = buffer?.key === key ? buffer.files : []
  const { current: proxy, request } = previewBuffer(files, cloud ? 0 : time, total)
  const error =
    playerError || (!proxy && failed?.key === key && failed.time === request ? failed.reason : '')
  const frame = 1 / fps
  // WebKit on mobile can pause the active video when another starts.
  const canWarm = !mobile || /Chrome|Chromium/.test(navigator.userAgent)
  const standbyFile =
    canWarm && proxy
      ? files.find(
          (file) => file !== proxy && Math.abs(file.start - (proxy.start + proxy.length)) < epsilon,
        )
      : undefined
  const clip = activeVideoAt(timeline, time)
  const poster = media.find((m) => m.id === clip?.mediaId)?.poster
  function fullscreen() {
    if (mobile) expand(!expanded)
    else if (document.fullscreenElement) void document.exitFullscreen()
    else void stage.current?.requestFullscreen()
  }
  useEffect(() => {
    if (!expanded) return
    function exit(e: KeyboardEvent) {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        e.stopImmediatePropagation()
        expand(false)
      }
    }
    window.addEventListener('keydown', exit, true)
    return () => window.removeEventListener('keydown', exit, true)
  }, [expanded])
  useEffect(() => {
    if (!cloud && error) setPlaying(false)
  }, [error])
  useEffect(() => {
    if (cloud) {
      if (!total) setError('')
      return
    }
    let live = true
    if (!proxy) setError('')
    if (!total || request === undefined) return
    setFailed(undefined)
    const requestId = crypto.randomUUID()
    let pending = false
    const timer = setTimeout(
      () => {
        pending = true
        invoke('preview', { time: request, requestId, tab: timelineTab, progressive: true })
          .then((result) => {
            if (!live) return
            if (!result || !covers(result, request, total))
              throw new Error('Preview interrupted. Please retry.')
            setBuffer({ key, files: proxy ? [proxy, result] : [result] })
          })
          .finally(() => {
            pending = false
          })
          .catch((e) => {
            if (live) {
              // A failed background request need not interrupt the playing file.
              setFailed({
                key,
                time: request,
                reason: String(e)
                  .replace(/^.*?'command': Error: /, '')
                  .slice(0, 270),
              })
            }
          })
      },
      proxy ? 0 : 180,
    )
    return () => {
      live = false
      clearTimeout(timer)
      if (pending) void invoke('stop_preview', { requestId })
    }
  }, [key, request])

  function align() {
    const v = video.current
    if (!v || !proxy || !v.readyState) return
    // Android needs a tiny seek to clear the source poster. Let WebKit load
    // the first frame without an initial seek while it has metadata only.
    const first = mobile && 'CutlineAndroid' in window ? 0.001 : 0
    const target = Math.max(first, Math.min(proxy.length - frame / 2, time - proxy.start))
    if (Math.abs(v.currentTime - target) > (playing ? 0.12 : 0.0005)) v.currentTime = target
  }
  useLayoutEffect(() => {
    const warm = warming.current
    warming.current = null
    if (!warm) return
    const { next, limit } = warm
    if (next !== video.current || !playing || next.currentTime >= limit) {
      next.pause()
      next.currentTime = 0
    }
  }, [playing, proxy, seekRevision])
  useLayoutEffect(() => {
    // Seeking back can turn a previously active element into the standby.
    const next = standby.current
    if (next && next.currentTime > 0) next.currentTime = 0
  }, [standbyFile])
  // A delayed playback sample must never seek the decoder back to an old frame.
  useLayoutEffect(align, [seekRevision, proxy])
  useLayoutEffect(() => {
    const v = video.current
    if (!v || !proxy) return
    if (v.error) {
      setError('Could not open this preview. Retry to reload it.')
      return
    }
    if (!playing) {
      v.pause()
      align()
      return
    }
    align()
    let live = true
    void v.play().catch((e) => {
      if (live && e.name !== 'AbortError') {
        setPlaying(false)
        setError(e.message)
      }
    })
    let handle = 0
    let previous = performance.now()
    function tick(now: number) {
      const interval = Math.max(0, (now - previous) / 1000)
      previous = now
      if (v && !v.paused && !v.seeking) {
        const end = proxy!.start + proxy!.length
        const remaining = proxy!.length - v.currentTime
        const next = standby.current
        // Start within the final frame so the standby stays on frame zero.
        // Cap the lead on low frame rate timelines.
        const warmup = Math.min(frame, 0.04)
        if (next && remaining <= warmup && next.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
          if (!warming.current) {
            // Allow one display interval for the clock sample and React commit.
            // Bound it so a stalled animation loop cannot hide a late handoff.
            warming.current = { next, limit: frame + Math.min(interval, frame) }
            // The normal foreground play path handles any autoplay failure.
            void next.play().catch(() => {})
          } else if (!next.paused && next.currentTime >= warming.current.limit) {
            next.pause()
            next.currentTime = 0
          }
          if (remaining <= 0.001) {
            seek(end)
            return
          }
        }
        reportTime(Math.min(proxy!.start + v.currentTime, end - 0.001))
      }
      handle = requestAnimationFrame(tick)
    }
    handle = requestAnimationFrame(tick)
    return () => {
      live = false
      cancelAnimationFrame(handle)
      v.pause()
    }
  }, [playing, proxy])
  const cuts = useMemo(
    () => [...new Set([0, ...visualSegments(timeline, 0, total).map((span) => span.start), total])],
    [timeline, total],
  )
  return (
    <section id="monitor" className={expanded ? 'monitor phone-expanded' : 'monitor'} ref={stage}>
      <div className="monitor-top">
        <button
          disabled={timelineTab === 'agent' || !!agent}
          onClick={() => open('canvas')}
          title="Canvas settings"
        >
          <Maximize /> {format(width, height)} <ChevronDown size={13} />
        </button>
        <span>
          {width} × {height} <b>·</b> {fps} fps
        </span>
      </div>
      <div className="screen" onDoubleClick={mobile ? undefined : fullscreen}>
        {!total && (agent || timelineTab === 'agent') ? (
          agent && <LoaderCircle className="spin" />
        ) : cloud && !total && !media.length ? (
          <button
            className="empty-screen cloud-upload"
            onClick={() => run('import')}
            aria-label="Import media"
            aria-describedby="upload-policy"
          >
            <span>
              <CloudUpload size={18} /> Import media
            </span>
            <small id="upload-policy">This browser stores media. Your account syncs edits.</small>
          </button>
        ) : !total ? (
          <button className="empty-screen" onClick={() => run('import')}>
            <div className="film-icon">
              <Play fill="currentColor" />
            </div>
            Import media
          </button>
        ) : cloud && LocalPreview ? (
          <Suspense fallback={<LoaderCircle className="spin" />}>
            <LocalPreview key={attempt} muted={muted} onError={setError} />
          </Suspense>
        ) : proxy ? (
          files.map((file) => (
            <video
              key={file.file}
              ref={file === proxy ? video : file === standbyFile ? standby : undefined}
              src={asset(file.file)}
              hidden={file !== proxy}
              poster={mobile && file === proxy ? asset(poster) : undefined}
              muted={muted || file !== proxy}
              playsInline
              preload="auto"
              onClick={play}
              onLoadedMetadata={file === proxy ? align : undefined}
              onError={(event) => {
                if (file !== proxy) return
                const code = event.currentTarget.error?.code
                setError(
                  code === 2
                    ? 'Preview transfer interrupted. Check the connection and retry.'
                    : code === 3
                      ? 'The player could not decode this preview. Retry to reload it.'
                      : 'Could not open this preview. Retry to reload it.',
                )
                setPlaying(false)
              }}
              onEnded={() => {
                if (file !== proxy) return
                const end = proxy.start + proxy.length
                if (end >= total - 0.001) setPlaying(false)
                seek(end)
              }}
            />
          ))
        ) : (
          poster && <img src={asset(poster)} alt="" className="placeholder" />
        )}
        {!!total && !cloud && !proxy && !error && (
          <div className="rendering">
            <LoaderCircle className="spin" /> Preparing preview
          </div>
        )}
        {error && (
          <div className="monitor-error">
            <p>{error}</p>
            <button className="btn" onClick={() => retry(attempt + 1)}>
              <RefreshCw /> Retry
            </button>
          </div>
        )}
      </div>
      {mobile && (
        <input
          className="phone-seek"
          type="range"
          aria-label="Scrub preview"
          min={0}
          max={total || 1}
          step="any"
          value={time}
          disabled={!total}
          onChange={(e) => {
            setPlaying(false)
            seek(Math.min(total, Math.round(e.currentTarget.valueAsNumber * fps) / fps))
          }}
          style={{
            background: `linear-gradient(to right, var(--accent) ${(time / (total || 1)) * 100}%, var(--slider-track, #3a3944) 0)`,
          }}
        />
      )}
      <div className="transport">
        <div className="timecode">
          {stamp(time, fps)} <span>/ {stamp(total, fps)}</span>
        </div>
        <div className="playback">
          <IconButton
            label="Previous cut"
            onClick={() => seek(cuts.filter((t) => t < time - frame).at(-1) ?? 0)}
          >
            <SkipBack fill="currentColor" />
          </IconButton>
          <IconButton
            label={(playing ? 'Pause' : 'Play') + (mobile ? '' : ' (Space)')}
            disabled={!playable}
            onClick={play}
          >
            {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </IconButton>
          <IconButton label="Next cut" onClick={() => seek(cuts.find((t) => t > time + frame) ?? total)}>
            <SkipForward fill="currentColor" />
          </IconButton>
        </div>
        <div>
          <IconButton label={muted ? 'Unmute' : 'Mute preview'} onClick={() => mute(!muted)}>
            {muted ? <VolumeX /> : <Volume2 />}
          </IconButton>
          <IconButton label={expanded ? 'Exit fullscreen' : 'Fullscreen'} onClick={fullscreen}>
            {expanded ? <Minimize /> : <Expand />}
          </IconButton>
        </div>
      </div>
    </section>
  )
}
