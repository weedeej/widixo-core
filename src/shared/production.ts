import { z } from 'zod'
import { directionSchema, type CreativeTemplate } from './direction'
import type { LibraryItem, LibraryRequirement } from './extensions'
import { clipMediaIds, trackIdOf, tracksOf, type Project, type Clip, type Timeline } from './model'
import { nearestBeat } from './edit/sync'
import { sourceTime, epsilon } from './edit/timing'
import { validateTimeline, speed, volume, time, duration, canvas, title } from './edit/validation'

const id = z.string().min(1)
const note = z.string().trim().min(1).max(500)
export const selectionSchema = z.strictObject({
  templateId: id,
  version: z.int().positive(),
  mediaIds: z.array(id).min(1),
})
// The Desktop host can start a production from the prompt alone. An empty
// selection is an explicit empty pool, never permission to read all media.
export const desktopSelectionSchema = selectionSchema.extend({ mediaIds: z.array(id) })
export type Selection = z.infer<typeof selectionSchema>

export function unmetLibraries(required: LibraryRequirement[] | undefined, installed: LibraryItem[]) {
  return (required ?? []).filter(
    ({ name, version }) =>
      !installed.some((item) => item.name === name && item.version === version && item.enabled),
  )
}

// These observations belong to one project's sources. They never enter a
// timeline, renderer or reusable template.
export interface ShotEvidence {
  clipId: string
  layerId?: string
  mediaId: string
  key: string
  time: number
  samples: number[]
  event: string
  observation: string
  uncertainty?: string
}
export interface StoryContext {
  story: string
  total: number
  surveyed: number
  unavailable: string[]
  evidence: ShotEvidence[]
}

export interface StoryDraft {
  revision: string
  timeline: Timeline
  workspace?: string
  selection?: Selection
  context?: StoryContext
  review?: { file: string; fingerprint: string; findings: string[] }
}

export const shotSchema = z.strictObject({
  mediaId: id,
  sourceIn: time.optional(),
  duration,
  speed: speed.optional(),
  volume: volume.optional(),
  role: z.string().trim().min(1).max(80),
  reason: note,
  endOn: z.enum(['beat', 'downbeat', 'section']).optional(),
})
export const planSchema = z.strictObject({
  story: z.string().trim().min(1).max(1000).optional(),
  shots: z.array(shotSchema).min(1).max(500),
  music: z
    .strictObject({ mediaId: id, sourceIn: time.optional(), volume: volume.optional() })
    .optional(),
  canvas: canvas.optional(),
  direction: directionSchema.optional(),
  templateId: id.optional(),
})
export type StoryPlan = z.infer<typeof planSchema>

export const graphicsSchema = planSchema.pick({ templateId: true, canvas: true }).extend({
  story: planSchema.shape.story.unwrap(),
  titles: z
    .array(
      title.extend({
        ...shotSchema.pick({ duration: true, role: true, reason: true }).shape,
        fadeIn: duration.optional(),
      }),
    )
    .min(1)
    .max(500),
})
export type GraphicsPlan = z.infer<typeof graphicsSchema>

export function validateDraft(project: Project, draft: StoryDraft) {
  const errors = validateTimeline({ ...project, timeline: draft.timeline })
  if (errors.length) throw new Error(errors.slice(0, 5).join(' '))
  const pool = draft.selection?.mediaIds
  if (pool && draft.timeline.clips.some((c) => clipMediaIds(c).some((id) => !pool.includes(id))))
    throw new Error('Use only the selected sources for this rough cut.')
}

export function storyboard(
  project: Project,
  plan: StoryPlan | GraphicsPlan,
  template?: CreativeTemplate,
  selection?: Selection,
  pinned?: Timeline,
): StoryDraft {
  const { width, height, fps } = plan.canvas ?? project.timeline
  const direction =
    pinned?.direction ?? ('direction' in plan ? plan.direction : undefined) ?? template?.direction
  if (!direction) throw new Error('Provide reusable direction or choose a creative template.')
  const timeline: Timeline = { width, height, fps, renderer: 'production', direction, clips: [] }
  const requirements = pinned ? pinned.requiredLibraries : template?.requiredLibraries
  if (requirements?.length) timeline.requiredLibraries = requirements
  const draft = { revision: crypto.randomUUID(), timeline, selection }
  if ('titles' in plan) {
    let start = 0
    let ideal = 0
    for (const { duration, role, reason, fadeIn, ...style } of plan.titles) {
      ideal += duration
      const end = Math.round(ideal * fps) / fps
      if (end <= start) throw new Error('Each title needs at least one output frame.')
      timeline.clips.push({
        ...style,
        id: crypto.randomUUID(),
        track: 'title',
        start,
        duration: end - start,
        sourceIn: 0,
        speed: 1,
        volume: 0,
        decision: { role, reason },
        ...(fadeIn && { transition: { type: 'fade' as const, duration: fadeIn } }),
      })
      start = end
    }
    validateDraft(project, draft)
    return draft
  }
  const bed = plan.music
  const music = bed && project.media.find((m) => m.id === bed.mediaId)
  if (bed && !music?.hasAudio) throw new Error('Choose an available soundtrack with audio.')
  const offset = bed?.sourceIn ?? 0
  let cursor = 0
  let ideal = 0
  for (const [index, shot] of plan.shots.entries()) {
    const asset = project.media.find((m) => m.id === shot.mediaId)
    if (!asset || asset.kind === 'audio')
      throw new Error('Choose a visual source for scene ' + (index + 1))
    const input = asset.kind === 'image' ? 0 : (shot.sourceIn ?? 0)
    const speed = asset.kind === 'image' ? 1 : (shot.speed ?? 1)
    const available = asset.kind === 'image' ? Infinity : (asset.duration - input) / speed
    ideal += shot.duration
    const latest = cursor + Math.floor((available + epsilon) * fps) / fps
    let end = Math.min(latest, Math.round(ideal * fps) / fps)
    if (ideal - latest > 1 / fps + epsilon)
      throw new Error(
        'Scene ' + (index + 1) + ' needs more footage. Shorten it or move its source start.',
      )
    const map = music?.music
    if (shot.endOn && map) {
      const grid =
        shot.endOn === 'section'
          ? map.sections.map((s) => s.start)
          : shot.endOn === 'beat'
            ? map.beats
            : map.downbeats
      if (grid.length) {
        const anchor = Math.round((nearestBeat(grid, ideal + offset) - offset) * fps) / fps
        if (Math.abs(anchor - ideal) <= 0.25 && anchor <= latest + epsilon && anchor > cursor + epsilon)
          end = anchor
      }
    }
    if (end <= cursor + epsilon)
      throw new Error('Scene ' + (index + 1) + ' needs at least one output frame.')
    timeline.clips.push({
      id: crypto.randomUUID(),
      track: 'video',
      mediaId: asset.id,
      start: cursor,
      duration: end - cursor,
      sourceIn: input,
      speed,
      volume: shot.volume ?? (music ? 0 : 1),
      decision: { role: shot.role, reason: shot.reason },
    })
    cursor = end
  }
  if (music && bed) {
    const duration = Math.min(cursor, music.duration - offset)
    if (duration < 1 / fps) throw new Error('Choose a start within the soundtrack.')
    timeline.clips.push({
      id: crypto.randomUUID(),
      track: 'audio',
      mediaId: music.id,
      start: 0,
      duration,
      sourceIn: offset,
      speed: 1,
      volume: bed.volume ?? 0.8,
    })
  }
  validateDraft(project, draft)
  return draft
}

export function scenes(timeline: Timeline) {
  // Title cards are the scenes of a graphics-only draft. Overlays in a
  // footage edit still belong to the underlying shots.
  const track = timeline.clips.some((c) => c.track === 'video') ? 'video' : 'title'
  const order = new Map(tracksOf(timeline).map((row, index) => [row.id, index]))
  return timeline.clips
    .filter((c) => c.track === track)
    .sort((a, b) => a.start - b.start || order.get(trackIdOf(a))! - order.get(trackIdOf(b))!)
}

export function shotNotes(timeline: Timeline) {
  return scenes(timeline).map((c) => ({
    clipId: c.id,
    trackId: trackIdOf(c),
    ...(c.track === 'title'
      ? { text: c.text, color: c.color, fontSize: c.fontSize, position: c.position }
      : { mediaId: c.mediaId, sourceIn: c.sourceIn, sourceOut: sourceTime(c, c.duration) }),
    start: c.start,
    duration: c.duration,
    ...c.decision,
  }))
}

export function assertUnlocked(before: Timeline, after: Timeline) {
  const original = new Map(tracksOf(before).map((row) => [row.id, row]))
  const updated = new Map(tracksOf(after).map((row) => [row.id, row]))
  for (const c of before.clips.filter((c) => c.decision?.locked)) {
    const next = after.clips.find((n) => n.id === c.id)
    const row = original.get(trackIdOf(c))
    const replacement = updated.get(trackIdOf(c))
    if (
      JSON.stringify(c) !== JSON.stringify(next) ||
      !!row?.hidden !== !!replacement?.hidden ||
      !!row?.muted !== !!replacement?.muted
    )
      throw new Error('This change would affect a locked scene. Ask the editor to unlock it first.')
  }
}

// A manual source or trim change can invalidate the reason recorded for a shot.
// Color grading or moving the same shot does not change its evidence.
export function reconcileCuts(before: Timeline, after: Timeline) {
  for (const c of after.clips) {
    if (!c.decision) continue
    const previous = before.clips.find((p) => p.id === c.id)
    if (
      !previous ||
      ['mediaId', 'sourceIn', 'duration', 'speed', 'ramp'].some(
        (k) => JSON.stringify(previous[k as keyof Clip]) !== JSON.stringify(c[k as keyof Clip]),
      )
    ) {
      delete c.decision
    }
  }
}
