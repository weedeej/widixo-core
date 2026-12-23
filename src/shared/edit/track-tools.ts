import { z } from 'zod'
import { trackIdOf, trackNames, tracksOf, type Timeline, type TimelineTrack, type Track } from '../model'
import { command, editableTrack, findClip, findTrack, schemaCommand } from './operation'
import { epsilon } from './timing'
import { timelineTrack, track, trackId, volume } from './validation'

function addTrack(timeline: Timeline, type: Track, name?: string, reuse = false): TimelineTrack {
  const rows = (timeline.tracks ??= tracksOf(timeline))
  // A reused row must cover the previous picture, even after an earlier reorder.
  let row: TimelineTrack | undefined
  if (!name && reuse) {
    const used = new Set(timeline.clips.map(trackIdOf))
    const autoName = new RegExp(`^${trackNames[type]} [0-9]+$`)
    const index = rows.findIndex(
      (t) =>
        t.type === type &&
        t.id !== type &&
        !used.has(t.id) &&
        t.id !== timeline.beatTrackId &&
        !t.muted &&
        !t.hidden &&
        !t.locked &&
        autoName.test(t.name),
    )
    if (index >= 0) [row] = rows.splice(index, 1)
  }
  if (!row) {
    const taken = new Set(rows.map((t) => t.name))
    let index = 2
    while (taken.has(`${trackNames[type]} ${index}`)) index++
    row = { id: crypto.randomUUID(), type, name: name ?? `${trackNames[type]} ${index}` }
  }
  if (type === 'audio') rows.push(row)
  else
    rows.splice(
      rows.findIndex((t) => t.type === type),
      0,
      row,
    )
  return row
}

export const placement = { trackId: trackId.optional(), newTrack: z.boolean().optional() }

export function destination(
  timeline: Timeline,
  { trackId, newTrack, track }: { trackId?: string; newTrack?: boolean; track?: Track },
  fallback: Track,
) {
  if (newTrack) {
    if (trackId) throw new Error('Choose a track ID or a new track')
    const type = track ?? fallback
    return addTrack(timeline, type, undefined, true)
  }
  return editableTrack(timeline, trackId ?? track ?? fallback, track)
}

const target = { trackId: trackId.optional(), track: track.optional() }
const hasTarget = (a: { trackId?: string; track?: Track }) => !!(a.trackId || a.track)
const chooseTrack = 'Choose a trackId or an unambiguous track type'

function bulkTrack(timeline: Timeline, { track, trackId }: { track?: Track; trackId?: string }) {
  if (trackId) return editableTrack(timeline, trackId, track)
  if (!track || tracksOf(timeline).filter((t) => t.type === track).length !== 1)
    throw new Error(chooseTrack)
  return editableTrack(timeline, track)
}

export const trackTools = {
  add_track: command(
    { type: track, name: timelineTrack.shape.name.optional(), clipId: z.string().min(1).optional() },
    'Add a track, optionally moving an existing clip onto it at its current time. Extra tracks appear when populated.',
    (p, { type, name, clipId }) => {
      const clip = clipId && findClip(p, clipId, type)
      const row = addTrack(p.timeline, type, name, !!clip)
      if (clip) clip.trackId = row.id
    },
  ),
  update_track: command(
    { trackId, ...timelineTrack.omit({ id: true, type: true }).partial().shape },
    'Rename, lock, mute sound or hide visuals. Muting preserves individual clip levels.',
    ({ timeline }, { trackId, ...changes }) => {
      timeline.tracks ??= tracksOf(timeline)
      Object.assign(findTrack(timeline, trackId), changes)
    },
  ),
  remove_track: command(
    { trackId },
    'Delete an additional track and its clips. Use clear_track to empty an original track.',
    ({ timeline }, { trackId }) => {
      const t = editableTrack(timeline, trackId)
      if (t.id === t.type) throw new Error('Clear the original track to remove its clips')
      timeline.tracks = tracksOf(timeline).filter((row) => row.id !== trackId)
      timeline.clips = timeline.clips.filter((c) => trackIdOf(c) !== trackId)
      if (timeline.beatTrackId === trackId) delete timeline.beatTrackId
    },
  ),
  reorder_track: command(
    { trackId, targetId: trackId },
    'Move a track to the position of another track of the same type. Higher tracks appear in front.',
    ({ timeline }, { trackId, targetId }) => {
      const rows = (timeline.tracks ??= tracksOf(timeline))
      const from = editableTrack(timeline, trackId)
      const to = findTrack(timeline, targetId, from.type)
      const index = rows.indexOf(to)
      rows.splice(rows.indexOf(from), 1)
      rows.splice(index, 0, from)
    },
  ),
  set_beat_track: command(
    { trackId: trackId.optional() },
    'Use beats from one audio or video track. Omit trackId for automatic selection.',
    ({ timeline }, { trackId }) => {
      if (trackId) timeline.beatTrackId = trackId
      else delete timeline.beatTrackId
    },
  ),
  clear_track: schemaCommand(
    z.strictObject(target).refine(hasTarget, chooseTrack),
    'Remove all clips from one track by trackId. Keep other tracks and imported media.',
    ({ timeline }, a) => {
      const { id } = bulkTrack(timeline, a)
      timeline.clips = timeline.clips.filter((c) => trackIdOf(c) !== id)
    },
  ),
  shift_track: schemaCommand(
    z.strictObject({ ...target, seconds: z.number() }).refine(hasTarget, chooseTrack),
    'Move all clips on trackId by signed seconds, keeping gaps. Negative moves earlier.',
    ({ timeline }, a) => {
      const { id } = bulkTrack(timeline, a)
      for (const c of timeline.clips) {
        if (trackIdOf(c) !== id) continue
        const start = c.start + a.seconds
        if (start < -epsilon) throw new Error('The shift would move a clip before the timeline starts')
        c.start = Math.max(0, start)
      }
    },
  ),
  close_track_gaps: schemaCommand(
    z
      .strictObject({ ...target, preserveLeadingGap: z.boolean().optional() })
      .refine(hasTarget, chooseTrack),
    'Pack clips on trackId in playback order from zero. Set preserveLeadingGap to keep the first start time.',
    ({ timeline }, a) => {
      const { id } = bulkTrack(timeline, a)
      const clips = timeline.clips.filter((c) => trackIdOf(c) === id).sort((a, b) => a.start - b.start)
      let end = a.preserveLeadingGap ? (clips[0]?.start ?? 0) : 0
      for (const c of clips) {
        if (Math.abs(c.start - end) > epsilon) c.start = end
        end = c.start + c.duration
      }
    },
  ),
  set_track_volume: schemaCommand(
    z
      .strictObject({ ...target, track: track.exclude(['title']).optional(), volume })
      .refine(hasTarget, chooseTrack),
    'Set every clip on trackId to the same linear gain (0–4). Video controls camera audio.',
    ({ timeline }, a) => {
      const { id, type } = bulkTrack(timeline, a)
      if (type === 'title') throw new Error('Choose a video or audio track')
      for (const c of timeline.clips) {
        if (trackIdOf(c) === id) c.volume = a.volume
      }
    },
  ),
}
