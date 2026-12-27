import { z } from 'zod'
import { timelineDirectionSchema, requiredLibrariesSchema } from '../direction'
import { trackIdOf, tracksOf, type Clip, type Project, type Timeline } from '../model'
import { epsilon, sourceTime } from './timing'

export const speed = z.number().min(0.25).max(4)
export const volume = z.number().min(0).max(4)
export const track = z.enum(['video', 'title', 'audio'])
export const trackId = z.string().trim().min(1)
export const timelineTrack = z.strictObject({
  id: trackId,
  type: track,
  name: z.string().trim().min(1),
  muted: z.boolean().optional(),
  hidden: z.boolean().optional(),
  locked: z.boolean().optional(),
})
export const time = z.number().nonnegative()
export const duration = z.number().positive()
export const effect = z.enum(['mono', 'blur', 'sharpen', 'vignette'])
export const transition = z.enum(['fade', 'white'])
export const ratePoint = z.strictObject({ time, speed })
export const zoomPoint = z.strictObject({ time, zoom: z.number().min(1).max(4) })
export const neutralGrade = { brightness: 0, contrast: 1, saturation: 1 }
export const grade = z.strictObject({
  brightness: z.number().min(-1).max(1),
  contrast: z.number().min(0).max(3),
  saturation: z.number().min(0).max(3),
})
export const color = z.string().regex(/^#[\da-fA-F]{6}$/)
export const title = z.strictObject({
  text: z.string().trim().min(1).max(2000),
  fontSize: z.int().min(8).max(512).optional(),
  color: color.optional(),
  position: z.enum(['top', 'center', 'bottom']).optional(),
})

export const decisionSchema = z.strictObject({
  role: z.string().trim().min(1).max(80),
  reason: z.string().trim().min(1).max(500),
  locked: z.boolean().optional(),
})
export const envelopeSchema = z.array(z.strictObject({ time, gain: volume })).max(128)
const coordinate = z.number().min(0).max(1)
const size = z.number().positive().max(2)
export const layerSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.enum(['media', 'text', 'graphic']),
  mediaId: z.string().min(1).optional(),
  sourceIn: time.optional(),
  text: title.shape.text.optional(),
  graphic: z.enum(['heart', 'star', 'tape', 'circle', 'line']).optional(),
  color: color.optional(),
  fontSize: title.shape.fontSize,
  start: time,
  duration,
  x: coordinate,
  y: coordinate,
  width: size,
  height: size,
  rotation: z.number().min(-360).max(360).optional(),
  opacity: coordinate.optional(),
  fit: z.enum(['cover', 'contain']).optional(),
  motion: z.enum(['none', 'fade', 'rise', 'pop', 'slide', 'zoom', 'write']).optional(),
  frame: z.enum(['none', 'paper', 'instant']).optional(),
  offset: time.optional(),
  panel: z.int().min(1).max(5).optional(),
})
export const sceneSchema = z.strictObject({
  layout: z.enum(['full', 'split', 'triptych', 'prints', 'canvas']),
  background: color.optional(),
  layers: z.array(layerSchema).max(32),
  panels: z.int().min(2).max(6).optional(),
})
const dimension = z.int().min(64).max(8192).multipleOf(2)
export const canvas = z.strictObject({
  width: dimension,
  height: dimension,
  fps: z.number().min(1).max(120),
})

const clip = z.strictObject({
  id: z.string().min(1),
  track,
  trackId: trackId.optional(),
  mediaId: z.string().min(1).optional(),
  start: time,
  duration,
  sourceIn: time,
  speed,
  volume,
  ramp: z.array(ratePoint).optional(),
  transition: z.strictObject({ type: transition, duration }).optional(),
  effect: effect.optional(),
  grade: grade.optional(),
  keyframes: z.array(zoomPoint).optional(),
  decision: decisionSchema.optional(),
  envelope: envelopeSchema.optional(),
  scene: sceneSchema.optional(),
  autoTitle: z.number().optional(),
  ...title.partial().shape,
})

export const timelineSchema = canvas.extend({
  tracks: z.array(timelineTrack).optional(),
  beatTrackId: trackId.optional(),
  clips: z.array(clip),
  renderer: z.enum(['quick', 'production']).optional(),
  direction: timelineDirectionSchema.optional(),
  requiredLibraries: requiredLibrariesSchema.optional(),
})

function checkScene(clip: Clip): string[] {
  const scene = clip.scene
  if (!scene) return []
  if (clip.track !== 'video') return ['Choose a video clip for a scene']
  const errors: string[] = []
  const seen = new Set<string>()
  let visuals = 0
  for (const layer of scene.layers) {
    if (seen.has(layer.id)) errors.push('Layer IDs must be unique within a scene')
    seen.add(layer.id)
    if (layer.start + layer.duration > clip.duration + epsilon)
      errors.push('Layer extends past scene end')
    if (layer.kind === 'media') visuals++
    if (
      (layer.kind === 'media') !== !!layer.mediaId ||
      (layer.kind === 'text') !== !!layer.text ||
      (layer.kind === 'graphic') !== !!layer.graphic ||
      (layer.kind !== 'media' && layer.sourceIn !== undefined)
    )
      errors.push('Use a media source, text or a graphic matching the layer kind')
  }
  const maxVisuals = { split: 1, triptych: 2, prints: 5, canvas: 32, full: 32 }
  if (visuals > maxVisuals[scene.layout])
    errors.push('Too many media layers for this layout. Choose a larger layout or use Canvas.')
  if (scene.panels) {
    const slots = scene.layers.filter((layer) => layer.kind === 'media').map((layer) => layer.panel)
    if (new Set(slots).size !== slots.length || slots.some((i) => !i || i >= scene.panels!))
      errors.push('Trimmed panel positions must fit the layout')
  }
  return errors
}

function checkAutomation(c: Clip): string[] {
  const errors = []
  if (c.transition && c.transition.duration > c.duration + epsilon)
    errors.push('Fade exceeds clip duration')
  for (const key of ['ramp', 'keyframes', 'envelope'] as const) {
    const points = c[key] ?? []
    if (points.some(({ time }, i) => i > 0 && time <= points[i - 1].time))
      errors.push(`${key} times must be strictly increasing`)
    if (points.some(({ time }) => (key === 'ramp' ? time >= c.duration : time > c.duration + epsilon)))
      errors.push(`${key} point outside clip`)
  }
  if (c.track !== 'video' && (c.effect || c.grade || c.keyframes))
    errors.push('Effects, color and zoom require a video clip')
  if (c.track === 'title') {
    if (c.envelope) errors.push('Audio envelopes require sound')
    if (!c.text || c.mediaId || c.ramp || c.speed !== 1 || c.sourceIn !== 0)
      errors.push('Titles require text and cannot link to media or change speed')
  } else if (c.text || c.color || c.position || c.fontSize || c.autoTitle !== undefined)
    errors.push('Text settings require a title')
  return errors
}

function layoutErrors(timeline: Timeline): string[] {
  const parsed = timelineSchema.safeParse(timeline)
  if (!parsed.success) return parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
  const errors = []
  const rows = tracksOf(timeline)
  const byId = new Map(rows.map((t) => [t.id, t]))
  if (byId.size !== rows.length) errors.push('Duplicate track ID')
  const order = ['title', 'video', 'audio']
  for (const type of order) {
    if (byId.get(type)?.type !== type) errors.push(`Missing original ${type} track`)
  }
  for (const [i, t] of rows.entries()) {
    if (i && order.indexOf(t.type) < order.indexOf(rows[i - 1].type))
      errors.push('Keep title tracks above video and audio tracks below video')
    if (t.type === 'audio' && t.hidden) errors.push('Mute audio tracks to disable sound')
    if (t.type === 'title' && t.muted) errors.push('Hide titles to disable text')
  }
  if (timeline.beatTrackId) {
    const beatTrack = byId.get(timeline.beatTrackId)
    if (!beatTrack || beatTrack.type === 'title') errors.push('Choose a video or audio beat track')
    else if (
      beatTrack.id !== beatTrack.type &&
      !timeline.clips.some((c) => trackIdOf(c) === beatTrack.id)
    )
      errors.push('Choose a visible beat track')
  }
  const seen = new Set<string>()
  const end = new Map<string, number>()
  for (const c of [...timeline.clips].sort((a, b) => a.start - b.start)) {
    const id = trackIdOf(c)
    if (byId.get(id)?.type !== c.track) errors.push(`${c.id}: choose a matching ${c.track} track`)
    if (seen.has(c.id)) errors.push(`Duplicate clip ID ${c.id}`)
    seen.add(c.id)
    if (c.duration * timeline.fps < 1 - epsilon) errors.push(`${c.id} is shorter than one frame`)
    if (c.start < (end.get(id) ?? 0) - epsilon) errors.push(`${c.id} overlaps another ${c.track} clip`)
    end.set(id, c.start + c.duration)
    errors.push(...checkAutomation(c).map((message) => `${c.id}: ${message}`))
    errors.push(...checkScene(c).map((message) => `${c.id}: ${message}`))
  }
  return errors
}

export function validateTimeline({ timeline, media }: Project): string[] {
  const errors = layoutErrors(timeline)
  if (errors.length) return errors
  const sources = new Map(media.map((m) => [m.id, m]))
  for (const c of timeline.clips) {
    if (c.track === 'title') continue
    const asset = sources.get(c.mediaId ?? '')
    if (!asset) errors.push(`${c.id}: missing media`)
    else if (c.track === 'audio' ? !asset.hasAudio : asset.kind === 'audio')
      errors.push(`${asset.name} has no ${c.track} stream`)
    else if (asset.kind !== 'image' && sourceTime(c, c.duration) > asset.duration + epsilon)
      errors.push(`${c.id} extends past the end of ${asset.name} (${asset.duration}s)`)
    if (c.envelope?.length && !asset?.hasAudio) errors.push('Choose a clip with sound')
    for (const layer of c.scene?.layers ?? []) {
      if (layer.kind !== 'media') continue
      const source = sources.get(layer.mediaId!)
      if (!source || source.kind === 'audio') errors.push('A layer needs an image or video source')
      else if (
        source.kind === 'video' &&
        (layer.sourceIn ?? 0) + layer.duration > source.duration + epsilon
      )
        errors.push(`Layer extends past the end of ${source.name}`)
    }
  }
  return errors
}
