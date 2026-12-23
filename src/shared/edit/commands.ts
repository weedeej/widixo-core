import { command, editableTrack, findClip } from './operation'
import { sceneTools } from './scene-tools'
import { destination, placement, trackTools } from './track-tools'
import { z } from 'zod'
import { trackIdOf, tracksOf, type Clip, type Command, type Project, type Timeline } from '../model'
import { beatTimes, nearestBeat } from './sync'
import { epsilon, fitSource, localTimeAt, sourceTime, subclip } from './timing'
import {
  canvas,
  duration,
  effect,
  grade,
  neutralGrade,
  ratePoint,
  speed,
  time,
  title,
  track,
  transition,
  validateTimeline,
  volume,
  zoomPoint,
} from './validation'

function trackEnd(project: Project, id: string): number {
  return project.timeline.clips.reduce(
    (end, c) => (trackIdOf(c) === id ? Math.max(end, c.start + c.duration) : end),
    0,
  )
}

/** Keep simultaneous titles legible without moving any existing text. */
function placeTitle(timeline: Timeline, clip: Clip) {
  if (clip.position || !timeline.tracks) return
  const others = new Set(
    timeline.tracks
      .filter((t) => t.type === 'title' && !t.hidden && t.id !== trackIdOf(clip))
      .map((t) => t.id),
  )
  const occupied = new Set(
    timeline.clips
      .filter(
        (c) =>
          others.has(trackIdOf(c)) &&
          c.start < clip.start + clip.duration - epsilon &&
          clip.start < c.start + c.duration - epsilon,
      )
      .map((c) => c.position ?? 'center'),
  )
  if (!occupied.has('center')) return
  if (!occupied.has('bottom')) clip.position = 'bottom'
  else if (!occupied.has('top')) clip.position = 'top'
}

function rippleAfter(project: Project, clip: Clip, delta: number) {
  for (const c of project.timeline.clips) {
    if (trackIdOf(c) === trackIdOf(clip) && c !== clip && c.start >= clip.start - epsilon)
      c.start = Math.max(0, c.start + delta)
  }
}

const clipId = z.string().min(1)
const ripple = z.boolean().optional().describe('Shift following clips on the same track')
const mediaArgs = {
  ...placement,
  mediaId: z.string().min(1),
  start: time.optional(),
  sourceIn: time.optional(),
  duration: duration.optional(),
  speed: speed.optional(),
  volume: volume.optional(),
  ripple,
}
const mediaTrack = track.exclude(['title'])
const insertArgs = { ...mediaArgs, track: mediaTrack.optional() }

function insert(project: Project, a: z.infer<z.ZodObject<typeof insertArgs>>) {
  const media = project.media.find((m) => m.id === a.mediaId)
  if (!media) throw new Error('Choose an imported media ID')
  const row = destination(project.timeline, a, media.kind === 'audio' ? 'audio' : 'video')
  if (row.type === 'title') throw new Error('Choose a video or audio track')
  const sourceIn = a.sourceIn ?? 0
  const speed = a.speed ?? 1
  const clip: Clip = {
    id: crypto.randomUUID(),
    mediaId: media.id,
    track: row.type,
    ...(row.id !== row.type && { trackId: row.id }),
    sourceIn,
    speed,
    start: a.start ?? trackEnd(project, row.id),
    duration: a.duration ?? (media.kind === 'image' ? 3 : (media.duration - sourceIn) / speed),
    volume: a.volume ?? 1,
  }
  if (a.ripple) rippleAfter(project, clip, clip.duration)
  project.timeline.clips.push(clip)
}

function changeSpeed(project: Project, c: Clip, rate: number, points: Clip['ramp'], ripple = true) {
  if (c.track === 'title') throw new Error('Select a media clip')
  const end = sourceTime(c, c.duration)
  c.speed = rate
  if (points?.length) c.ramp = points
  else delete c.ramp
  const nextDuration = localTimeAt(c, end)
  if (ripple) rippleAfter(project, c, nextDuration - c.duration)
  const scale = nextDuration / c.duration
  if (c.transition) c.transition.duration = Math.min(c.transition.duration, nextDuration)
  for (const point of c.keyframes ?? []) point.time *= scale
  for (const point of c.envelope ?? []) point.time *= scale
  for (const layer of c.scene?.layers ?? []) {
    layer.start *= scale
    const timed = layer.mediaId && project.media.find((m) => m.id === layer.mediaId)?.kind === 'video'
    layer.duration = timed
      ? Math.min(layer.duration, nextDuration - layer.start)
      : layer.duration * scale
  }
  c.duration = nextDuration
}

function snap(project: Project, c: Clip, edge: 'start' | 'end', downbeats = false) {
  if (c.track === 'audio') throw new Error('Snap a video or title to the soundtrack')
  const target = edge === 'start' ? c.start : c.start + c.duration
  const delta = nearestBeat(beatTimes(project, downbeats), target) - target
  if (Math.abs(delta) <= epsilon) return
  const before =
    edge === 'end'
      ? c
      : project.timeline.clips.find(
          (other) =>
            trackIdOf(other) === trackIdOf(c) &&
            Math.abs(other.start + other.duration - target) <= epsilon,
        )
  if (before) {
    const length = before.duration + delta
    if (length <= 0) throw new Error('The nearest beat would remove the preceding clip')
    Object.assign(before, subclip(before, 0, length))
    const asset = project.media.find((m) => m.id === before.mediaId)
    if (asset?.kind === 'video') fitSource(before, asset.duration - before.sourceIn)
    rippleAfter(project, before, delta)
  } else {
    rippleAfter(project, c, delta)
    c.start += delta
  }
}

const tools = {
  ...sceneTools,
  ...trackTools,
  insert_clip: command(
    insertArgs,
    'Insert on trackId or set newTrack to create a track. Append by default. Use ripple at a cut to make space.',
    insert,
  ),
  append_clips: command(
    { mediaIds: z.array(mediaArgs.mediaId).min(1), trackId: placement.trackId },
    'Append sources in order on trackId. Omit it for the original audio and video tracks by media type.',
    (p, { mediaIds, trackId }) => {
      for (const mediaId of mediaIds) insert(p, { mediaId, trackId })
    },
  ),
  add_audio_track: command(
    mediaArgs,
    'Place audio from a sound or video file on an audio track. Use trackId or set newTrack.',
    (p, a) => {
      insert(p, { ...a, track: 'audio' })
    },
  ),
  add_title: command(
    { ...title.shape, ...placement, start: time.optional(), duration: duration.optional() },
    'Place an editable text overlay on trackId or set newTrack. Color is #RRGGBB.',
    (p, { trackId, newTrack, ...a }) => {
      const row = destination(p.timeline, { trackId, newTrack, track: 'title' }, 'title')
      const clip: Clip = {
        ...a,
        id: crypto.randomUUID(),
        track: 'title',
        ...(row.id !== 'title' && { trackId: row.id }),
        start: a.start ?? trackEnd(p, row.id),
        duration: a.duration ?? 3,
        sourceIn: 0,
        volume: 1,
        speed: 1,
      }
      placeTitle(p.timeline, clip)
      p.timeline.clips.push(clip)
    },
  ),
  update_title: command(
    { clipId, ...title.partial().shape },
    'Edit text or styling.',
    (p, { clipId, ...a }) => {
      Object.assign(findClip(p, clipId, 'title'), a)
    },
  ),
  remove_clip: command({ clipId, ripple }, 'Remove one clip. Ripple closes the gap.', (p, a) => {
    const c = findClip(p, a.clipId)
    if (a.ripple) rippleAfter(p, c, -c.duration)
    p.timeline.clips.splice(p.timeline.clips.indexOf(c), 1)
  }),
  split_clip: command({ clipId, time }, 'Split at absolute timeline time.', (p, a) => {
    const c = findClip(p, a.clipId)
    const offset = a.time - c.start
    if (offset <= 0 || offset >= c.duration) throw new Error('Split inside the selected clip')
    const right = subclip(c, offset, c.duration - offset)
    right.id = crypto.randomUUID()
    if (c.track === 'title' || p.media.find((m) => m.id === c.mediaId)?.kind === 'image')
      right.sourceIn = 0
    p.timeline.clips.splice(p.timeline.clips.indexOf(c), 1, subclip(c, 0, offset), right)
  }),
  trim_clip: command(
    {
      clipId,
      from: time
        .optional()
        .describe('Trim this many seconds off the start, preserving the source mapping'),
      sourceIn: time.optional(),
      duration: duration.optional(),
      start: time.optional(),
      ripple,
    },
    'Set source in, duration or timeline start. Alternatively use from to trim the left edge.',
    (p, a) => {
      const c = findClip(p, a.clipId)
      if (a.from !== undefined) {
        if (a.start !== undefined || a.sourceIn !== undefined)
          throw new Error('Use from alone or with duration to trim a clip')
        const length = a.duration ?? c.duration - a.from
        if (length <= 0 || a.from + length > c.duration + epsilon)
          throw new Error('Trim inside the selected clip')
        const trimmed = subclip(c, a.from, length)
        if (c.track === 'title' || p.media.find((m) => m.id === c.mediaId)?.kind === 'image')
          trimmed.sourceIn = 0
        if (a.ripple) rippleAfter(p, c, trimmed.start + length - c.start - c.duration)
        p.timeline.clips[p.timeline.clips.indexOf(c)] = trimmed
        return
      }
      const start = a.start ?? c.start
      const length = a.duration ?? c.duration
      if (a.ripple) rippleAfter(p, c, start + length - c.start - c.duration)
      // Extending the left trim handle must keep existing automation aligned
      // to the same timeline frames, including changes later in the shot.
      const head = c.start - start
      if (head > 0 && Math.abs(length - c.duration - head) <= epsilon) {
        for (const k of c.ramp ?? []) k.time += head
        for (const k of c.envelope ?? []) k.time += head
        for (const layer of c.scene?.layers ?? []) layer.start += head
        if (c.keyframes?.length) {
          const first = c.keyframes[0]
          if (first.time > 0) c.keyframes.unshift({ time: 0, zoom: 1 })
          for (const k of c.keyframes) k.time += head
          c.keyframes.unshift({ time: 0, zoom: c.keyframes[0].zoom })
        }
      }
      if (length < c.duration) Object.assign(c, subclip(c, 0, length))
      c.start = start
      c.duration = length
      c.sourceIn = a.sourceIn ?? c.sourceIn
    },
  ),
  move_clip: command(
    { clipId, start: time, trackId: placement.trackId },
    'Move to a free time, optionally on another track of the same type.',
    (p, a) => {
      const clip = findClip(p, a.clipId)
      if (a.trackId) {
        editableTrack(p.timeline, a.trackId, clip.track)
        if (a.trackId === clip.track) delete clip.trackId
        else clip.trackId = a.trackId
      }
      clip.start = a.start
    },
  ),
  reorder_clip: command(
    { clipId, targetId: clipId },
    'Move to the target clip’s position in track order. Keep each gap and the total running time.',
    (p, a) => {
      const clip = findClip(p, a.clipId)
      const target = findClip(p, a.targetId, clip.track)
      if (trackIdOf(target) !== trackIdOf(clip)) throw new Error('Reorder clips on the same track')
      const track = p.timeline.clips
        .filter((c) => trackIdOf(c) === trackIdOf(clip))
        .sort((a, b) => a.start - b.start)
      const gaps = track.map((c, i) =>
        i ? c.start - track[i - 1].start - track[i - 1].duration : c.start,
      )
      const destination = track.indexOf(target)
      track.splice(track.indexOf(clip), 1)
      track.splice(destination, 0, clip)
      let end = 0
      track.forEach((c, i) => {
        c.start = end + Math.max(0, gaps[i])
        end = c.start + c.duration
      })
    },
  ),
  set_playback_speed: command(
    { clipId, speed, ripple },
    'Set constant speed, replacing any ramp and keeping the same source range. Ripple defaults on.',
    (p, a) => changeSpeed(p, findClip(p, a.clipId), a.speed, undefined, a.ripple),
  ),
  add_speed_ramp: command(
    { clipId, points: z.array(ratePoint).min(1), ripple },
    'Replace rate changes at increasing clip-local output seconds. Preserve source range. Ripple defaults on.',
    (p, a) => {
      const c = findClip(p, a.clipId)
      changeSpeed(p, c, c.speed, a.points, a.ripple)
    },
  ),
  set_volume: command({ clipId, volume }, 'Linear gain. 0 mutes, 1 is unchanged.', (p, a) => {
    const c = findClip(p, a.clipId)
    if (c.track === 'title') throw new Error('Select a media clip')
    c.volume = a.volume
  }),
  snap_to_beat: command(
    { clipId, edge: z.enum(['start', 'end']).optional(), downbeats: z.boolean().optional() },
    'Snap start (or end) to the nearest beat. Trim the prior shot, slow if past source end, ripple later clips.',
    (p, a) => snap(p, findClip(p, a.clipId), a.edge ?? 'start', a.downbeats),
  ),
  add_transition: command(
    { clipId, type: transition.or(z.literal('none')), duration: duration.optional() },
    'Fade in from black or white, or remove a fade.',
    (p, a) => {
      const c = findClip(p, a.clipId)
      if (a.type === 'none') delete c.transition
      else c.transition = { type: a.type, duration: a.duration ?? Math.min(0.4, c.duration) }
    },
  ),
  add_keyframe: command(
    { clipId, ...zoomPoint.shape },
    'Set zoom at a clip-local time. Linear interpolation.',
    (p, { clipId, ...point }) => {
      const c = findClip(p, clipId, 'video')
      c.keyframes = [...(c.keyframes ?? []).filter((k) => k.time !== point.time), point].sort(
        (a, b) => a.time - b.time,
      )
    },
  ),
  remove_keyframe: command({ clipId, time }, 'Remove a zoom point at a clip-local time.', (p, a) => {
    const c = findClip(p, a.clipId, 'video')
    if (!c.keyframes?.some((k) => Math.abs(k.time - a.time) <= epsilon))
      throw new Error('No keyframe at this time')
    c.keyframes = c.keyframes.filter((k) => Math.abs(k.time - a.time) > epsilon)
    if (!c.keyframes.length) delete c.keyframes
  }),
  apply_effect: command(
    { clipId, effect: effect.or(z.literal('none')) },
    'Set or clear the visual effect.',
    (p, a) => {
      const c = findClip(p, a.clipId, 'video')
      if (a.effect === 'none') delete c.effect
      else c.effect = a.effect
    },
  ),
  apply_color_grade: command(
    { clipId, ...grade.partial().shape },
    'Adjust color. Neutral values are 0, 1, 1.',
    (p, { clipId, ...a }) => {
      const c = findClip(p, clipId, 'video')
      c.grade = { ...neutralGrade, ...c.grade, ...a }
    },
  ),
  set_canvas: command(canvas.partial().shape, 'Set even output dimensions and frame rate.', (p, a) => {
    Object.assign(p.timeline, a)
  }),
  clear_timeline: command({}, 'Clear the edit and keep all imported media.', (p) => {
    const locked = new Set(
      tracksOf(p.timeline)
        .filter((t) => t.locked)
        .map((t) => t.id),
    )
    if (p.timeline.clips.some((c) => locked.has(trackIdOf(c))))
      throw new Error('Unlock the tracks before clearing their clips')
    p.timeline.clips = []
  }),
}

export const editTools: Record<string, string> = Object.fromEntries(
  Object.entries(tools).map(([name, t]) => [name, t.description]),
)
export const editSchemas: Record<string, z.ZodObject> = Object.fromEntries(
  Object.entries(tools).map(([name, t]) => [name, t.schema]),
)

/** An edit is atomic. Never mutate the previous timeline or the media library. */
export function edit(project: Project, { tool, args }: Command): Timeline {
  if (!Object.hasOwn(tools, tool)) throw new Error(`Unknown edit tool: ${tool}`)
  const next = { ...project, timeline: structuredClone(project.timeline) }
  tools[tool as keyof typeof tools].run(next, args)
  // Never leave the beat picker pinned to a row that just disappeared.
  const pinned = next.timeline.beatTrackId
  if (
    pinned &&
    pinned === project.timeline.beatTrackId &&
    pinned !== 'audio' &&
    pinned !== 'video' &&
    !next.timeline.clips.some((c) => trackIdOf(c) === pinned)
  )
    delete next.timeline.beatTrackId
  const errors = validateTimeline(next)
  if (errors.length) throw new Error(errors.join('\n'))
  return next.timeline
}
