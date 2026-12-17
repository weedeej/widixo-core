import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as Pointer,
  type DragEvent,
} from 'react'
import {
  AudioLines,
  Check,
  CircleAlert,
  Clapperboard,
  ChevronRight,
  Diamond,
  Ellipsis,
  Expand,
  History,
  Layers,
  LoaderCircle,
  Magnet,
  Minus,
  MousePointer2,
  Music2,
  Plus,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Video,
} from 'lucide-react'
import { asset, type TimelineTab } from '../shared/bridge'
import { durationOf, type Clip, type Track } from '../shared/model'
import { beatTimes, sourceTime } from '../shared/edit'
import { clock, IconButton, mobile, stamp, useEditor, Waveform } from './editor'
import { keyframeLane, type Drag, type KeyframePoint } from './keyframe-lane'
import { activityLabel, groupMessages } from './chatActivity'

const tracks: Track[] = ['title', 'video', 'audio']
const gutter = mobile ? 16 : 12

function TimelineTabs() {
  const { timelineTab, switchTimeline, story, agent } = useEditor()
  const available = !!(story || agent)
  const tabs = [
    ['timeline', 'Timeline', Clapperboard],
    ['agent', 'Agent', agent ? LoaderCircle : Sparkles],
  ] as const
  return (
    <div
      className="tabs timeline-tabs"
      role="tablist"
      aria-label="Timelines"
      onKeyDown={(event) => {
        if (event.key === ' ') event.stopPropagation()
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        event.stopPropagation()
        if (!available) return
        const next: TimelineTab =
          event.key === 'Home'
            ? 'timeline'
            : event.key === 'End'
              ? 'agent'
              : timelineTab === 'agent'
                ? 'timeline'
                : 'agent'
        switchTimeline(next)
        document.getElementById(next + '-tab')?.focus()
      }}
    >
      {tabs.map(([tab, label, Icon]) => (
        <button
          type="button"
          key={tab}
          id={tab + '-tab'}
          role="tab"
          className={timelineTab === tab ? 'chosen' : ''}
          aria-selected={timelineTab === tab}
          aria-controls="timeline-tracks"
          tabIndex={timelineTab === tab ? 0 : -1}
          disabled={tab === 'agent' && !available}
          onClick={() => switchTimeline(tab)}
        >
          <Icon size={14} aria-hidden className={tab === 'agent' && agent ? 'spin' : undefined} />
          {label}
        </button>
      ))}
    </div>
  )
}

function AgentSteps() {
  const { messages, agent } = useEditor()
  const strip = useRef<HTMLDivElement>(null)
  const steps = useMemo(() => {
    return groupMessages(messages.slice(agent?.activityStart)).flatMap((row, index) => {
      if (!('calls' in row)) return []
      const failed = row.calls.some((m) => m.role === 'error')
      return (
        <span key={index}>
          {failed ? (
            <CircleAlert aria-label="Failed" />
          ) : (
            <Check className="done" aria-label="Completed" />
          )}
          {activityLabel(row.tool)}
          {row.calls.length > 1 && ' ×' + row.calls.length}
        </span>
      )
    })
  }, [messages, agent?.activityStart])
  useLayoutEffect(() => {
    if (strip.current) strip.current.scrollLeft = strip.current.scrollWidth
  }, [steps])
  if (!steps.length) return null
  return (
    <div ref={strip} className="agent-steps">
      {steps}
    </div>
  )
}

function PreviewTools() {
  const { agent, story, progress, open, run } = useEditor()
  if (!agent)
    return (
      <button className="btn" onClick={() => open('story')}>
        <Clapperboard /> {story?.review && !mobile ? 'Review rough cut' : 'Storyboard'}
      </button>
    )
  const label = progress && activityLabel(progress.label)
  return (
    <div className="timeline-progress">
      <div className="assistant-progress" role="status" title={label || undefined}>
        <span>{label}</span>
        {progress?.fraction != null && Math.round(progress.fraction * 100) + '%'}
      </div>
      <button className="tooltext" onClick={() => run('cancel')}>
        Stop
      </button>
    </div>
  )
}

function TrackLabel({ track }: { track: Track }) {
  const { open, timelineTab, agent } = useEditor()
  const Icon = { title: Type, video: Video, audio: Music2 }[track]
  const name = { title: 'Title', video: 'Video', audio: 'Audio' }[track]
  const label = name + ' track actions'
  if (timelineTab === 'agent' || agent)
    return (
      <div>
        <Icon /> {track === 'title' ? 'Titles' : name}
      </div>
    )
  return (
    <button title={label} aria-label={label} aria-haspopup="dialog" onClick={() => open({ track })}>
      <Icon /> {track === 'title' ? 'Titles' : name} <Ellipsis />
    </button>
  )
}

function KeyframeLane({ scale, drag }: { scale: number; drag?: Drag }) {
  const {
    previewProject: project,
    clip,
    time,
    select,
    seek,
    setPlaying,
    timelineTab,
    agent,
  } = useEditor()
  const readOnly = timelineTab === 'agent' || !!agent
  const { clips, fps } = project.timeline
  const { spans, groups } = useMemo(
    () => keyframeLane(clips, scale, gutter * 2, drag),
    [clips, scale, drag],
  )
  const names = useMemo(() => new Map(project.media.map((m) => [m.id, m.name])), [project.media])
  function jump(point: KeyframePoint) {
    setPlaying(false)
    seek(point.time)
    if (readOnly) return
    select(point.clip)
    requestAnimationFrame(() =>
      document.querySelector('[data-zoom-point="active"]')?.scrollIntoView({ block: 'center' }),
    )
  }
  function describe(point: KeyframePoint) {
    const name = names.get(point.clip.mediaId || '') || 'Video'
    const edge =
      point.time === point.clip.start
        ? 'Start · '
        : point.time === point.clip.start + point.clip.duration
          ? 'End · '
          : ''
    return edge + name + ' · ' + stamp(point.time, fps) + ' · ' + Number(point.zoom.toFixed(2)) + '×'
  }
  return (
    <div className="lane keyframes" role="group" aria-label="Zoom keyframes">
      {spans.map((span) => (
        <div
          key={span.id}
          className={'keyframe-span' + (span.id === clip?.id ? ' selected' : '')}
          style={{ left: span.left, width: span.width }}
        />
      ))}
      {groups.map((points, i) => {
        const first = points[0]
        const active = points.some((p) => p.clip.id === clip?.id && Math.abs(p.time - time) < 1e-6)
        const next = groups[i + 1]?.[0].left ?? Infinity
        const showValue = Math.min(next, first.right) - first.left >= 64
        const label =
          points.length === 1
            ? (readOnly ? 'Go to keyframe · ' : 'Edit keyframe · ') + describe(first)
            : 'Choose from ' + points.length + ' keyframes'
        return (
          <div
            key={first.clip.id + '-' + first.time}
            className={'keypoint' + (active ? ' active' : '')}
            style={{ left: first.left, width: gutter * 2 }}
            title={label}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {points.length === 1 ? (
              <button
                aria-label={label}
                aria-current={active || undefined}
                onClick={() => jump(first)}
                onKeyDown={(e) => {
                  // Space activates this button. Delete must never remove its whole clip.
                  if ([' ', 'Delete', 'Backspace'].includes(e.key)) e.stopPropagation()
                }}
              >
                <Diamond size={14} fill="currentColor" />
                {showValue && <span>{Number(first.zoom.toFixed(2))}×</span>}
              </button>
            ) : (
              <>
                <b aria-hidden>{points.length > 99 ? '99+' : points.length}</b>
                <select
                  aria-label={label}
                  value=""
                  onChange={(e) => jump(points[Number(e.target.value)])}
                >
                  <option disabled value="">
                    {label}
                  </option>
                  {points.map((point, j) => (
                    <option key={j} value={j}>
                      {describe(point)}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
        )
      })}
    </div>
  )
}

// A cancelled touch (including an Android system gesture) must never commit
// an unfinished trim or leave a listener active for the next finger.
function gesture(
  start: Pointer,
  update: (p: PointerEvent) => void,
  finish?: () => void,
  abort?: () => void,
) {
  const id = start.pointerId
  const node = start.currentTarget as HTMLElement
  const move = (p: PointerEvent) => {
    if (p.pointerId === id) update(p)
  }
  function stop(p: PointerEvent) {
    if (p.pointerId !== id) return
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
    node.removeEventListener('lostpointercapture', stop)
    if (p.type === 'pointerup') finish?.()
    else abort?.()
  }
  if (mobile) {
    node.setPointerCapture(id)
    node.addEventListener('lostpointercapture', stop)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

export function TimelineEditor() {
  const {
    previewProject: project,
    clip,
    select,
    run,
    time,
    seek,
    open,
    playing,
    setPlaying,
    setPanel,
    panel,
    timelineTab,
    agent,
  } = useEditor()
  const readOnly = timelineTab === 'agent' || !!agent
  const showSteps = timelineTab === 'agent' && !!agent
  const { timeline, media } = project
  const total = durationOf(timeline)
  const rail = useRef<HTMLDivElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(700)
  const [zoom, setZoom] = useState(1)
  const [snapping, snap] = useState(true)
  const [drag, setDrag] = useState<Drag>()
  const [target, setTarget] = useState<{ track: Track; time: number }>()
  const [tool, setTool] = useState<'select' | 'split'>('select')
  const beats = useMemo(() => beatTimes(project), [project])
  // Leave the full first and last keyframe targets reachable at fit zoom.
  const scale = Math.min(
    500,
    Math.max(0.02, ((width - gutter * 2 - 4) / Math.max(6, total || 15)) * zoom),
  )
  const span = Math.max(width - gutter, total * scale + gutter + 4)
  const step =
    [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600].find((s) => s * scale > 60) ??
    3600
  const ruler = Array.from({ length: Math.ceil(span / scale / step) }, (_, i) => i * step)
  const clips = timeline.clips
  const current =
    clip ?? clips.find((c) => c.track === 'video' && c.start <= time && c.start + c.duration > time)
  const inClip = current && current.start < time && time < current.start + current.duration
  useEffect(() => {
    if (!mobile) return
    // The rail handles movement in pointer events. Suppress WebView's native
    // fling so it doesn't consume the first toolbar tap after a swipe.
    const node = rail.current!
    const preventFling = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault()
    }
    node.addEventListener('touchmove', preventFling, { passive: false })
    return () => node.removeEventListener('touchmove', preventFling)
  }, [])
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width)
    })
    observer.observe(scroll.current!)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!mobile || panel === 'timeline')
      scroll.current!.scrollLeft = Math.max(0, time * scale + gutter - width / 2)
  }, [mobile && zoom, mobile && width, mobile && panel, timelineTab])
  useEffect(() => {
    const el = scroll.current!
    const x = time * scale + gutter
    if (playing && (x < el.scrollLeft || x > el.scrollLeft + width - 3))
      el.scrollLeft = Math.max(0, x - 25)
  }, [playing, time, scale, width])
  function at(x: number) {
    return Math.max(0, (x - rail.current!.getBoundingClientRect().left) / scale)
  }
  function quantize(t: number, except?: string, edges = true) {
    const rate = timeline.fps
    t = Math.max(0, t)
    if (snapping) {
      const nearby = [
        ...beats,
        ...(edges
          ? clips.filter((c) => c.id !== except).flatMap((c) => [c.start, c.start + c.duration])
          : []),
      ]
      const closest = nearby.reduce(
        (best, b) => (Math.abs(b - t) < Math.abs(best - t) ? b : best),
        Infinity,
      )
      if (Math.abs(t - closest) * scale <= 6) return closest
    }
    return Math.round(t * rate) / rate
  }
  function scrub(e: Pointer) {
    if (!e.isPrimary) return
    e.preventDefault()
    setPlaying(false)
    const update = (x: number) => seek(quantize(at(x)))
    update(e.clientX)
    gesture(e, (p) => update(p.clientX))
  }
  function panOrSelect(e: Pointer, c?: Clip) {
    e.stopPropagation()
    if (!e.isPrimary || e.button !== 0) return
    setPlaying(false)
    const x = e.clientX
    const left = scroll.current!.scrollLeft
    const pos = at(x)
    let swiped = false
    gesture(
      e,
      (p) => {
        if (Math.abs(p.clientX - x) > 6) swiped = true
        if (swiped) scroll.current!.scrollLeft = left + x - p.clientX
      },
      () => {
        if (swiped) return
        if (!readOnly) select(c, false)
        seek(quantize(pos, c?.id))
      },
    )
  }
  function grab(e: Pointer, c: Clip, edge?: 'left' | 'right') {
    if (readOnly) {
      e.stopPropagation()
      return mobile ? panOrSelect(e, c) : scrub(e)
    }
    if (mobile && clip?.id !== c.id) return panOrSelect(e, c)
    e.stopPropagation()
    e.preventDefault()
    if (e.button !== 0 || !e.isPrimary) return
    setPlaying(false)
    const pos = at(e.clientX)
    if (tool === 'split' && !edge) {
      void run('split_clip', { clipId: c.id, time: quantize(pos, c.id) })
      return
    }
    select(c, !mobile)
    const x = e.clientX
    const end = c.start + c.duration,
      frame = 1 / timeline.fps
    let moved: Drag | undefined
    function move(p: PointerEvent) {
      if (!moved && Math.abs(x - p.clientX) < (mobile ? 6 : 3)) return
      const delta = (p.clientX - x) / scale
      const start =
        edge === 'right'
          ? c.start
          : Math.min(edge === 'left' ? end - frame : Infinity, quantize(c.start + delta, c.id))
      const duration =
        edge === 'left'
          ? end - start
          : edge === 'right'
            ? Math.max(frame, quantize(end + delta, c.id) - start)
            : c.duration
      moved = { start, duration, id: c.id }
      setDrag(moved)
    }
    function endDrag() {
      setDrag(undefined)
      if (!moved) {
        if (!edge) seek(quantize(pos, c.id))
        return
      }
      const { start, duration } = moved
      const clipId = c.id
      if (edge === 'left' && start > c.start) void run('trim_clip', { clipId, from: start - c.start })
      else if (edge) {
        const source = media.find((m) => m.id === c.mediaId)
        const sourceIn =
          edge === 'left' && source && source.kind !== 'image'
            ? sourceTime(c, start - c.start)
            : c.sourceIn
        void run('trim_clip', { clipId, start, duration, sourceIn })
      } else {
        const target = clips.find(
          (other) =>
            other.track === c.track &&
            other.id !== c.id &&
            start + duration / 2 >= other.start &&
            start + duration / 2 < other.start + other.duration,
        )
        if (target) void run('reorder_clip', { clipId, targetId: target.id })
        else void run('move_clip', { clipId, start })
      }
    }
    gesture(e, move, endDrag, () => setDrag(undefined))
  }
  function drop(e: DragEvent, track: Track) {
    e.preventDefault()
    setTarget(undefined)
    if (readOnly) return
    const mediaId = e.dataTransfer.getData('cutline/media')
    if (mediaId && track !== 'title') {
      const end = Math.max(0, ...clips.filter((c) => c.track === track).map((c) => c.start + c.duration))
      let start = quantize(at(e.clientX))
      const occupied = clips.find(
        (c) => c.track === track && c.start < start && c.start + c.duration > start,
      )
      if (occupied)
        start = occupied.start + (start - occupied.start > occupied.duration / 2 ? occupied.duration : 0)
      if (start > end && start - end < 10 / scale) start = end
      void run('insert_clip', { mediaId, track, start, ripple: true })
    }
  }
  function resize(e: Pointer) {
    e.preventDefault()
    const workspace = e.currentTarget.closest('.workspace') as HTMLElement
    const move = (p: PointerEvent) =>
      workspace.style.setProperty(
        '--timeline-height',
        Math.min(workspace.clientHeight - 265, innerHeight - p.clientY) + 'px',
      )
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), {
      once: true,
    })
  }
  return (
    <section id="timeline" className="timeline">
      {mobile ? (
        <div className="phone-track-tools">
          {readOnly ? (
            <PreviewTools />
          ) : clip ? (
            <button
              className="edit-clip"
              aria-label="Edit selected clip"
              onClick={() => setPanel('inspector')}
            >
              <SlidersHorizontal />
              <span>{clip.text || media.find((m) => m.id === clip.mediaId)?.name || 'Edit clip'}</span>
              <ChevronRight />
            </button>
          ) : (
            <span>{clips.length ? 'Tap a clip to edit' : 'Empty timeline'}</span>
          )}
          <IconButton active={snapping} label="Snap to cuts and beats" onClick={() => snap(!snapping)}>
            <Magnet />
          </IconButton>
          <IconButton
            label="Zoom out"
            disabled={zoom <= 1}
            onClick={() => setZoom(Math.max(1, zoom / 1.6))}
          >
            <Minus />
          </IconButton>
          <IconButton
            label="Zoom in"
            disabled={zoom >= 64}
            onClick={() => setZoom(Math.min(64, zoom * 1.6))}
          >
            <Plus />
          </IconButton>
          <IconButton label="Fit timeline" onClick={() => setZoom(1)}>
            <Expand />
          </IconButton>
        </div>
      ) : (
        <>
          <div className="resize" onPointerDown={resize} />
          <div className="tools">
            {readOnly ? (
              <>
                {showSteps && <AgentSteps />}
                <PreviewTools />
              </>
            ) : (
              <>
                <IconButton label="Select" active={tool === 'select'} onClick={() => setTool('select')}>
                  <MousePointer2 fill="currentColor" />
                </IconButton>
                <IconButton
                  label="Cut at cursor"
                  active={tool === 'split'}
                  onClick={() => setTool('split')}
                >
                  <Scissors />
                </IconButton>
                <i className="divider" />
                <button
                  className="tooltext"
                  disabled={!inClip}
                  title="Split at playhead (S)"
                  onClick={() => run('split_clip', { clipId: current!.id, time })}
                >
                  Split
                </button>
                <IconButton label="Add title" onClick={() => open('title')}>
                  <Type />
                </IconButton>
                <IconButton
                  label="Delete clip (Del)"
                  disabled={!clip}
                  onClick={() => run('remove_clip', { clipId: clip!.id })}
                >
                  <Trash2 />
                </IconButton>
                <i className="divider" />
                <IconButton
                  active={snapping}
                  label="Snap to cuts and beats"
                  onClick={() => snap(!snapping)}
                >
                  <Magnet />
                </IconButton>
                <button className="beats" onClick={() => open('sync')} title="Beat analysis and sync">
                  <AudioLines />
                  {beats.length ? beats.length + ' beats' : 'Beats'}
                </button>
              </>
            )}
            <div className="spacer" />
            <IconButton label="Zoom out" onClick={() => setZoom(Math.max(0.5, zoom / 1.5))}>
              <Minus />
            </IconButton>
            <input
              aria-label="Timeline zoom"
              type="range"
              min="-1"
              max="6"
              step=".01"
              value={Math.log2(zoom)}
              onChange={(e) => setZoom(2 ** Number(e.target.value))}
            />
            <IconButton label="Zoom in" onClick={() => setZoom(Math.min(64, zoom * 1.5))}>
              <Plus />
            </IconButton>
            <IconButton
              label="Fit timeline"
              onClick={() => {
                setZoom(1)
                scroll.current!.scrollLeft = 0
              }}
            >
              <Expand />
            </IconButton>
          </div>
        </>
      )}
      <div
        className="track-area"
        id="timeline-tracks"
        role="tabpanel"
        aria-labelledby={timelineTab + '-tab'}
      >
        <div className="track-labels lanes">
          <div>
            <Clapperboard size={14} /> {Math.round(timeline.fps)} fps
          </div>
          <TrackLabel track="title" />
          <TrackLabel track="video" />
          <div className="keyframe-label" title="Zoom keyframes">
            <Diamond size={14} fill="currentColor" /> Keyframes
          </div>
          <TrackLabel track="audio" />
        </div>
        <div className="track-scroll" ref={scroll}>
          <div
            className={'lanes rail ' + (readOnly ? 'read-only' : tool)}
            ref={rail}
            style={{ width: span, marginLeft: gutter }}
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('.lane')) {
                if (mobile) return panOrSelect(e)
                if (!readOnly) select()
              }
              scrub(e)
            }}
          >
            <div className="ruler" style={{ backgroundSize: (step * scale) / 5 + 'px 5px' }}>
              {ruler.map((t) => (
                <span key={t} style={{ left: t * scale }}>
                  {clock(t)}
                  {t % 1 ? '.' + String(Math.round((t % 1) * 100)).padStart(2, '0') : ''}
                </span>
              ))}
              {beats
                .filter((_, i) => !(i % Math.max(1, Math.ceil(beats.length / 2000))))
                .map((t, i) => (
                  <i className="beat" key={i} style={{ left: t * scale }} />
                ))}
            </div>
            {tracks.map((track) => (
              <div
                key={track}
                className={'lane ' + track}
                onDragOver={(e) => {
                  if (!readOnly && track !== 'title' && e.dataTransfer.types.includes('cutline/media')) {
                    e.preventDefault()
                    setTarget({ track, time: quantize(at(e.clientX)) })
                  }
                }}
                onDragLeave={() => setTarget(undefined)}
                onDrop={(e) => drop(e, track)}
              >
                {target?.track === track && (
                  <i className="drop-target" style={{ left: target.time * scale }} />
                )}
                {clips
                  .filter((c) => c.track === track)
                  .map((c) => {
                    const source = media.find((m) => m.id === c.mediaId)
                    const view = c.id === drag?.id ? drag : c
                    const name = c.text ?? source?.name
                    return (
                      <div
                        key={c.id}
                        className={'block' + (c.id === clip?.id ? ' selected' : '')}
                        title={name + ' · ' + c.duration.toFixed(2) + ' s'}
                        style={{
                          left: view.start * scale,
                          width: Math.max(2, view.duration * scale - 1),
                        }}
                        onPointerDown={(e) => grab(e, c)}
                        onDoubleClick={readOnly ? undefined : () => select(c)}
                      >
                        {track === 'video' && (
                          <div
                            className="frames"
                            style={{ backgroundImage: 'url("' + asset(source?.poster) + '")' }}
                          />
                        )}
                        {track === 'audio' && source && (
                          <Waveform
                            samples={source.waveform}
                            from={c.sourceIn / source.duration}
                            to={sourceTime(c, c.duration) / source.duration}
                          />
                        )}
                        <span>
                          {track === 'title' ? (
                            <Type />
                          ) : track === 'audio' ? (
                            <Music2 />
                          ) : c.scene?.layers.length ? (
                            <Layers />
                          ) : (
                            <Video />
                          )}
                          {!!c.scene?.layers.length && `${c.scene.layers.length + 1} · `}
                          {name}
                          {c.speed !== 1 ? ' · ' + c.speed + '×' : ''}
                        </span>
                        {!readOnly && (
                          <>
                            <i className="handle left" onPointerDown={(e) => grab(e, c, 'left')} />
                            <i className="handle right" onPointerDown={(e) => grab(e, c, 'right')} />
                          </>
                        )}
                      </div>
                    )
                  })}
              </div>
            ))}
            <KeyframeLane scale={scale} drag={drag} />
            <div className="playhead" style={{ left: Math.min(span - 1, time * scale) }}>
              <i />
            </div>
          </div>
        </div>
      </div>
      {mobile && showSteps && <AgentSteps />}
      {mobile && !readOnly && (
        <div className="phone-edit-tools">
          <button disabled={!inClip} onClick={() => run('split_clip', { clipId: current!.id, time })}>
            <Scissors /> Split
          </button>
          <button onClick={() => open('title')}>
            <Type />
            Title
          </button>
          <button onClick={() => open('sync')}>
            <AudioLines />
            {beats.length ? beats.length + ' beats' : 'Beats'}
          </button>
          <button onClick={() => open('history')}>
            <History />
            History
          </button>
          <button disabled={!clip} onClick={() => open('remove')}>
            <Trash2 />
            Delete
          </button>
        </div>
      )}
      <TimelineTabs />
    </section>
  )
}
