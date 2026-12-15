import type { Clip, Media, Project, Timeline } from '../model'
import type { StoryContext, ShotEvidence } from '../production'
import { epsilon, sourceTime } from '../edit/timing'
import { inspectTimes } from './times'

export interface Window {
  clipId: string
  layerId?: string
  mediaId: string
  start: number
  end: number
}

// Rate changes apply to the primary picture. Panels have independent source clocks.
function windows(c: Clip, media: Map<string, Media>): Window[] {
  if (c.track !== 'video' || !c.mediaId) return []
  const span = (mediaId: string, start: number, end: number, layerId?: string) => {
    const photo = media.get(mediaId)?.kind === 'image'
    return { clipId: c.id, layerId, mediaId, start: photo ? 0 : start, end: photo ? 0 : end }
  }
  const result = [span(c.mediaId, c.sourceIn, sourceTime(c, c.duration))]
  for (const layer of c.scene?.layers ?? []) {
    if (layer.kind !== 'media' || !layer.mediaId) continue
    const start = layer.sourceIn ?? 0
    result.push(span(layer.mediaId, start, start + layer.duration, layer.id))
  }
  return result
}

export const sameSlot = (a: Pick<Window, 'clipId' | 'layerId' | 'mediaId'>, b: Window) =>
  a.clipId === b.clipId && a.layerId === b.layerId && a.mediaId === b.mediaId

export function visualChanges(media: Map<string, Media>, timeline: Timeline, before?: Timeline) {
  const previous = new Map(before?.clips.map((c) => [c.id, windows(c, media)]))
  return timeline.clips.flatMap((c) =>
    windows(c, media).map((range) => ({
      range,
      changed: !previous
        .get(c.id)
        ?.some(
          (p) =>
            sameSlot(p, range) &&
            Math.abs(p.start - range.start) < epsilon &&
            Math.abs(p.end - range.end) < epsilon,
        ),
    })),
  )
}

// A single nearby frame does not establish what happens throughout a take.
// Require samples across the action and bound blind stretches in long recordings.
export function covered(m: Media, start: number, end: number, times: number[]) {
  if (m.kind === 'image') return times.includes(0) ? [0] : []
  const frame = 1 / (m.fps || 24)
  const last = Math.max(0, m.duration - frame)
  const first = Math.min(start, last)
  const inside = times.filter((t) => t >= first - 0.001 && t < end).sort((a, b) => a - b)
  if (!inside.length) return []
  if (end - start <= frame * 2 + 0.001) return inside
  const margin = Math.min(3, (end - start) * 0.35) + 0.001
  if (
    inside[0] > start + margin ||
    inside.at(-1)! < Math.min(last - 0.001, end - margin) ||
    inside.some((t, i) => i > 0 && t - inside[i - 1] > 4.001)
  )
    return []
  return inside
}

export function rangeTimes(media: Media, start: number, duration: number) {
  const end = start + duration
  if (media.kind !== 'video' || end > media.duration + epsilon)
    throw new Error('Choose a video range inside the original recording, in source seconds.')
  const step = Math.min(0.5, duration * 0.1)
  const count = Math.max(3, Math.ceil(duration / 3) + 1)
  // Include neighboring context, while marking the selected interval separately.
  const seeks = [
    Math.max(0, start - 0.6),
    ...Array.from({ length: count }, (_, i) => start + step + (i * (duration - 2 * step)) / (count - 1)),
    Math.min(media.duration, end + 0.6),
  ]
  const samples: number[] = []
  for (let i = 0; i < seeks.length; i += 6) samples.push(...inspectTimes(media, seeks.slice(i, i + 6)))
  return [...new Set(samples)]
}

export function missingMessage(spans: Window[]) {
  const items = spans
    .slice(0, 6)
    .map((s) => s.mediaId + (s.end ? ' ' + s.start.toFixed(3) + '–' + s.end.toFixed(3) + 's' : ' photo'))
  return (
    'Missing reviewed context for ' +
    spans.length +
    ' source range(s). Use recall_context, or inspect_ranges for video / inspect_frames for photos, then record_context at a sampled time inside each range. ' +
    items.join(', ')
  )
}

// Legacy and manually edited projects have no context record. New drafts keep
// their evidence independently of the reusable direction and the preview cache.
export async function validateContext(
  project: Project,
  context: StoryContext | undefined,
  sourceKey: (m: Media) => Promise<string>,
) {
  if (!context) return
  const media = new Map(project.media.map((m) => [m.id, m]))
  const keys = new Map<string, string>()
  const missing: Window[] = []
  for (const { range } of visualChanges(media, project.timeline)) {
    const m = media.get(range.mediaId)!
    if (!keys.has(m.id)) keys.set(m.id, await sourceKey(m))
    const record = context.evidence.find((e) => sameSlot(e, range))
    if (!record || record.key !== keys.get(m.id) || !supports(record, m, range)) missing.push(range)
  }
  if (missing.length) throw new Error(missingMessage(missing))
  const unmarked = project.timeline.clips.filter((c) => c.track === 'video' && !c.decision)
  if (unmarked.length)
    throw new Error(
      'Use explain_scene to restore the story role and reason after edits to: ' +
        unmarked
          .slice(0, 6)
          .map((c) => c.id)
          .join(', '),
    )
}

export function supports(record: Pick<ShotEvidence, 'samples' | 'time'>, media: Media, range: Window) {
  return covered(media, range.start, range.end, record.samples).includes(record.time)
}
