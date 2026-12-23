import { NumberBox, Slider, Group, clamp, rounded, type Change } from './InspectorFields'
import { SceneControls, Envelope } from './SceneControls'
import { useMemo, useRef, useState } from 'react'
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  AudioLines,
  Clock3,
  Crosshair,
  Diamond,
  Film,
  Gauge,
  Music2,
  Palette,
  Plus,
  RotateCcw,
  ScanLine,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { asset } from '../shared/bridge'
import { beatTimes, beatTrackOf, localTimeAt, segments, sourceTime, zoomAt } from '../shared/edit'
import { trackIdOf, tracksOf, type Clip, type Project } from '../shared/model'
import { TrackPlacement } from './TrackPlacement'
import { mobile, useEditor } from './editor'
import './inspector.css'

interface InspectorProps {
  project: Project
  clip: Clip
  time: number
  run: (tool: string, args?: Record<string, unknown>) => Promise<unknown>
  seek: (time: number) => void
}
function Title({ clip, change }: { clip: Clip; change: Change }) {
  const [text, setText] = useState<string>()
  const update = (args: Record<string, unknown>) => change('update_title', args)
  return (
    <Group icon={<Type />} label="Title">
      <textarea
        aria-label="Title text"
        rows={3}
        maxLength={2000}
        value={text ?? clip.text ?? ''}
        onChange={(e) => setText(e.currentTarget.value)}
        onBlur={() => {
          if (text !== undefined && text !== clip.text) update({ text })
          setText(undefined)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setText(undefined)
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.blur()
        }}
      />
      <div className="ci-title-style">
        <NumberBox
          label="Font size"
          unit="px"
          min={8}
          max={512}
          step={1}
          value={clip.fontSize ?? 64}
          set={(size) => update({ fontSize: Math.round(size) })}
        />
        <input
          type="color"
          aria-label="Title color"
          value={clip.color ?? '#ffffff'}
          onChange={(e) => update({ color: e.currentTarget.value })}
        />
        <select
          aria-label="Title position"
          value={clip.position ?? 'center'}
          onChange={(e) => update({ position: e.target.value })}
        >
          <option value="top">Top</option>
          <option value="center">Center</option>
          <option value="bottom">Bottom</option>
        </select>
      </div>
    </Group>
  )
}

function Grade({ clip, change }: { clip: Clip; change: Change }) {
  const neutral = { brightness: 0, contrast: 1, saturation: 1 }
  const grade = clip.grade ?? neutral
  return (
    <Group
      label="Color & effects"
      icon={<Palette />}
      action={
        <button
          title="Reset color"
          aria-label="Reset color"
          onClick={() => change('apply_color_grade', neutral)}
        >
          <RotateCcw />
        </button>
      }
    >
      <select
        aria-label="Effect"
        value={clip.effect ?? 'none'}
        onChange={(e) => change('apply_effect', { effect: e.target.value })}
      >
        <option value="none">No effect</option>
        <option value="mono">Monochrome</option>
        <option value="blur">Blur</option>
        <option value="sharpen">Sharpen</option>
        <option value="vignette">Vignette</option>
      </select>
      {(['brightness', 'contrast', 'saturation'] as const).map((key) => (
        <Slider
          key={key}
          label={key[0].toUpperCase() + key.slice(1)}
          value={grade[key] * 100}
          min={key === 'brightness' ? -100 : 0}
          max={key === 'brightness' ? 100 : 300}
          set={(v) => change('apply_color_grade', { [key]: v / 100 })}
        />
      ))}
    </Group>
  )
}

function Automation({
  clip,
  time,
  seek,
  change,
  zoom,
  ripple,
}: {
  clip: Clip
  time: number
  seek: (time: number) => void
  change: Change
  zoom: boolean
  ripple: boolean
}) {
  const points = zoom
    ? (clip.keyframes ?? []).map((k) => ({ time: k.time, value: k.zoom }))
    : (clip.ramp ?? []).map((k) => ({ time: k.time, value: k.speed }))
  const local = clamp(time - clip.start, 0, clip.duration)
  const active = points.find((k) => Math.abs(k.time - local) < 1e-6)
  const current = zoom
    ? zoomAt(clip, local)
    : (segments(clip).findLast((k) => k.time <= local)?.speed ?? clip.speed)
  const label = zoom ? 'Zoom' : 'Speed'
  const min = zoom ? 1 : 0.25
  function adjust(at: number, value?: number) {
    if (zoom) {
      if (value === undefined) change('remove_keyframe', { time: at })
      else change('add_keyframe', { time: at, zoom: value })
      return
    }
    const next = (clip.ramp ?? []).filter((k) => k.time !== at)
    if (value !== undefined) next.push({ time: at, speed: value })
    if (next.length) change('add_speed_ramp', { points: next.sort((a, b) => a.time - b.time), ripple })
    else change('set_playback_speed', { speed: clip.speed, ripple })
  }
  const atEnd = !zoom && local >= clip.duration
  const insert = (
    <button
      className="ci-point-add"
      disabled={!!active || atEnd}
      onClick={() => adjust(local, current)}
      title={atEnd ? 'Move inside the clip to add a rate change' : `Add at ${rounded(local)}s in clip`}
    >
      {active ? <Diamond fill="currentColor" /> : <Plus />}
      {zoom ? 'Keyframe' : 'Ramp'} · {local.toFixed(2)}s
    </button>
  )
  return (
    <Group label={zoom ? 'Motion' : 'Playback'} icon={zoom ? <ScanLine /> : <Gauge />} action={insert}>
      <Slider
        label={label}
        min={min}
        max={4}
        step={0.01}
        unit="×"
        value={current}
        set={(v) => {
          if (!zoom && !points.length) change('set_playback_speed', { speed: v, ripple })
          else adjust(active?.time ?? (atEnd ? points.at(-1)!.time : local), v)
        }}
      />
      {!!points.length && (
        <div className="ci-points">
          {points.map((k) => (
            <div
              className={'ci-point' + (active === k ? ' active' : '')}
              data-zoom-point={zoom && active === k ? 'active' : undefined}
              key={k.time}
            >
              <button title="Go to point" onClick={() => seek(clip.start + k.time)}>
                <Diamond />
                {rounded(k.time)}s
              </button>
              <NumberBox
                label={`${label} at ${rounded(k.time)}s`}
                min={min}
                max={4}
                unit="×"
                value={k.value}
                set={(v) => adjust(k.time, v)}
              />
              <button
                aria-label={`Remove ${label} point at ${rounded(k.time)}s`}
                title="Remove point"
                onClick={() => adjust(k.time)}
              >
                <X />
              </button>
            </div>
          ))}
        </div>
      )}
    </Group>
  )
}

function Sync({
  project,
  clip,
  run,
  change,
}: Pick<InspectorProps, 'project' | 'clip' | 'run'> & { change: Change }) {
  const [downbeats, setDownbeats] = useState(false)
  const beats = useMemo(() => beatTimes(project, downbeats), [project, downbeats])
  const source = useMemo(() => {
    if (clip.track === 'audio') return project.media.find((m) => m.id === clip.mediaId)
    const sources = new Map(project.media.map((m) => [m.id, m]))
    const rows = tracksOf(project.timeline)
    const track = beatTrackOf(project)
    const audibleIds = new Set(
      rows.filter((t) => !t.muted && (!track || track.id === t.id)).map((t) => t.id),
    )
    const audible = project.timeline.clips.filter(
      (c) => audibleIds.has(trackIdOf(c)) && c.volume && c.mediaId && sources.get(c.mediaId)?.hasAudio,
    )
    const bed =
      audible.find((c) => sources.get(c.mediaId!)?.music) ??
      audible.find((c) => c.track === 'audio') ??
      audible[0]
    return bed?.mediaId ? sources.get(bed.mediaId) : undefined
  }, [project, clip])
  if (!source) return null
  const music = source.music
  return (
    <Group
      icon={<Music2 />}
      label="Beat sync"
      action={music && <span>{music.bpm ? rounded(music.bpm) + ' BPM' : 'No pulse detected'}</span>}
    >
      {!music ? (
        <button
          className="ci-action"
          title={source.name}
          onClick={() => run('analyze_music', { mediaId: source.id })}
        >
          <AudioLines />
          Analyze music
        </button>
      ) : clip.track === 'audio' ? (
        <span className="ci-caption">
          {music.beats.length} beats · {music.downbeats.length} downbeats
        </span>
      ) : (
        <div className="ci-sync">
          <select
            aria-label="Snap to"
            value={downbeats ? 'downbeat' : 'beat'}
            onChange={(e) => setDownbeats(e.target.value === 'downbeat')}
          >
            <option value="beat">Beat</option>
            <option value="downbeat">Downbeat</option>
          </select>
          <button
            className="ci-action"
            disabled={!beats.length}
            title="Snap clip start"
            onClick={() => change('snap_to_beat', { edge: 'start', downbeats })}
          >
            <ArrowLeftToLine />
            Start
          </button>
          <button
            className="ci-action"
            disabled={!beats.length}
            title="Snap clip end"
            onClick={() => change('snap_to_beat', { edge: 'end', downbeats })}
          >
            <ArrowRightToLine />
            End
          </button>
        </div>
      )}
    </Group>
  )
}

export function Inspector({ project, clip, time, run, seek }: InspectorProps) {
  const [ripple, setRipple] = useState(true)
  const { select, open } = useEditor()
  const previousVolume = useRef(1)
  const source = project.media.find((m) => m.id === clip.mediaId)
  const isTitle = clip.track === 'title'
  const video = clip.track === 'video'
  const timed = !!source && source.kind !== 'image'
  const frame = 1 / project.timeline.fps
  const change: Change = (tool, args) => run(tool, { clipId: clip.id, ...args })
  const track = tracksOf(project.timeline).find((t) => t.id === trackIdOf(clip))
  return (
    <div className="ci-panel">
      <div className="ci-summary">
        {source?.poster && video ? (
          <img src={asset(source.poster)} alt="" />
        ) : (
          <span>{isTitle ? <Type /> : video ? <Film /> : <AudioLines />}</span>
        )}
        <div>
          <strong title={source?.name ?? clip.text}>{source?.name ?? clip.text}</strong>
          <span>
            {video && source
              ? `${source.width} × ${source.height}${source.fps ? '  ·  ' + rounded(source.fps) + ' fps' : ''}`
              : isTitle
                ? 'Title'
                : 'Audio'}
          </span>
        </div>
        <button title="Go to clip start" aria-label="Go to clip start" onClick={() => seek(clip.start)}>
          <Crosshair />
        </button>
        {mobile && (
          <button aria-label="Choose another clip" onClick={() => select(undefined, false)}>
            <X />
          </button>
        )}
      </div>
      {track?.locked ? (
        <button className="ci-action" onClick={() => open({ track: track.id })}>
          {track.name} · Locked
        </button>
      ) : (
        <>
          {isTitle && <Title {...{ clip, change }} />}
          {video && <SceneControls {...{ project, clip, change, seek }} />}
          <Group
            label="Timing"
            icon={<Clock3 />}
            action={
              <label title="Shift later clips on this track when changing speed or duration">
                <input type="checkbox" checked={ripple} onChange={(e) => setRipple(e.target.checked)} />{' '}
                Ripple
              </label>
            }
          >
            <TrackPlacement
              move
              type={clip.track}
              value={trackIdOf(clip)}
              onChange={(trackId) => {
                if (trackId) void change('move_clip', { start: clip.start, trackId })
                else void change('add_track', { type: clip.track })
              }}
            />
            <div className="ci-timing">
              <label>
                Start
                <NumberBox
                  label="Start"
                  min={0}
                  value={clip.start}
                  set={(start) => change('move_clip', { start })}
                />
              </label>
              <label>
                Duration
                <NumberBox
                  label="Duration"
                  min={frame}
                  value={clip.duration}
                  set={(duration) => change('trim_clip', { duration, ripple })}
                />
              </label>
              {timed && (
                <label>
                  Source in
                  <NumberBox
                    label="Source in"
                    min={0}
                    max={Math.max(0, source.duration - (sourceTime(clip, frame) - clip.sourceIn))}
                    value={clip.sourceIn}
                    set={(sourceIn) => {
                      const available = localTimeAt({ ...clip, sourceIn }, source.duration)
                      change('trim_clip', {
                        sourceIn,
                        duration: Math.min(clip.duration, available),
                        ripple,
                      })
                    }}
                  />
                </label>
              )}
            </div>
            <div className="ci-transition">
              <select
                aria-label="Transition"
                value={clip.transition?.type ?? 'none'}
                onChange={(e) => change('add_transition', { type: e.target.value })}
              >
                <option value="none">No fade</option>
                <option value="fade">{video ? 'Fade from black' : 'Fade in'}</option>
                {(video || clip.transition?.type === 'white') && (
                  <option value="white">Fade from white</option>
                )}
              </select>
              {clip.transition && (
                <NumberBox
                  label="Fade duration"
                  min={Math.min(frame, clip.duration)}
                  max={clip.duration}
                  value={clip.transition.duration}
                  set={(duration) => change('add_transition', { type: clip.transition!.type, duration })}
                />
              )}
            </div>
          </Group>
          {timed && <Automation {...{ clip, time, seek, change, ripple }} zoom={false} />}
          {source?.hasAudio && (
            <Group
              icon={<AudioLines />}
              label="Audio"
              action={
                <button
                  title={clip.volume ? 'Mute' : 'Unmute'}
                  aria-label={clip.volume ? 'Mute' : 'Unmute'}
                  onClick={() => {
                    if (clip.volume) previousVolume.current = clip.volume
                    change('set_volume', { volume: clip.volume ? 0 : previousVolume.current })
                  }}
                >
                  {clip.volume ? <Volume2 /> : <VolumeX />}
                </button>
              }
            >
              <Slider
                label="Volume"
                value={clip.volume * 100}
                min={0}
                max={400}
                set={(v) => change('set_volume', { volume: v / 100 })}
              />
              <Envelope {...{ clip, time, change, seek }} />
            </Group>
          )}
          {video && <Grade {...{ clip, change }} />}
          {video && <Automation {...{ clip, time, seek, change, ripple }} zoom />}
          <Sync {...{ project, clip, run, change }} />
        </>
      )}
    </div>
  )
}
