import { z } from 'zod'
import type { Media } from '../model'
import { round } from './audio'
import type { Vision } from './vision'

export const measured = z.object({
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  time: z.number().nonnegative(),
  tags: z.array(z.string()),
  score: z.number(),
})
export type Measured = z.infer<typeof measured>
export interface Moment extends Measured {
  mediaId: string
  name: string
  note?: string
  speech?: string
  tile?: number
}

export const note = z.object({ time: z.number().nonnegative(), note: z.string() })
export type Note = z.infer<typeof note>

export function withAnnotation(media: Media, previous: Note[], time: number, note: string) {
  if (media.kind === 'image' ? time !== 0 : time >= media.duration)
    throw new Error('Choose a timestamp within the source.')
  const entries = previous.filter((n) => n.time !== time)
  if (note) entries.push({ time, note })
  if (entries.length > 2000) throw new Error('This source already has 2,000 notes.')
  return entries.sort((a, b) => a.time - b.time)
}

/** Cover the whole source. Avoid promoting a hard cut as the most active
 * frame in a shot. Preserve an option for still compositions in every scene. */
export function measure(media: Media, vision?: Vision, stillTags: string[] = []): Measured[] {
  const { duration, width, height } = media
  const shape = width > height ? 'landscape' : height > width ? 'portrait' : 'square'
  if (media.kind === 'image')
    return [
      {
        start: 0,
        end: 0,
        time: 0,
        score: 0.5,
        tags: ['image', 'photo', shape, ...stillTags],
      },
    ]
  const edges = [0, ...(vision?.scenes.filter((t) => t > 0 && t < duration) ?? []), duration]
  const moments: Measured[] = []
  let cursor = 0
  for (let i = 1; i < edges.length; i++) {
    const length = edges[i] - edges[i - 1]
    const count = Math.ceil(length / 8)
    const at = (k: number) => edges[i - 1] + (length * k) / count
    for (let j = 0; j < count; j++) {
      const start = at(j),
        end = j === count - 1 ? edges[i] : at(j + 1)
      const middle = (start + end) / 2
      if (!vision) {
        moments.push({ start, end, time: middle, score: 0.2, tags: ['audio'] })
        continue
      }
      let best: (typeof vision.samples)[number] | undefined
      while (cursor < vision.samples.length && vision.samples[cursor].time < end) {
        const s = vision.samples[cursor++]
        if (s.time < start) continue
        if (
          !best ||
          s.score > best.score ||
          (s.score === best.score && Math.abs(s.time - middle) < Math.abs(best.time - middle))
        )
          best = s
      }
      const score = best?.score ?? 0
      const tags = [
        'video',
        shape,
        score > 0.25 ? 'action' : score > 0.05 ? 'motion' : 'steady',
        ...(best?.tags ?? []),
      ]
      if (i > 1 && j === 0) tags.push('cut')
      // Strong movement and quiet holds are both useful, for different shots.
      moments.push({ start, end, time: best?.time ?? middle, score: round(0.35 + 0.45 * score), tags })
    }
  }
  return moments
}

function searchText(value: string) {
  return value.normalize('NFKC').toLowerCase()
}

export function termsFor(query: string) {
  return searchText(query).split(/\s+/).filter(Boolean)
}

export function matchMoments(media: Media, spans: Measured[], terms: string[], notes: Note[]) {
  // Join live annotations, source notes and transcripts at query time. They
  // change independently of the pixels and must never contaminate a shared cache.
  const speech = media.transcript ?? []
  const moments: Moment[] = []
  const source = searchText(media.name + ' ' + (media.context ?? ''))
  let annotation = 0,
    line = 0
  for (const span of spans) {
    const { start, end } = span
    while (line < speech.length && speech[line].end <= start) line++
    let words = ''
    for (let i = line; i < speech.length && speech[i].start < end; i++) words += ' ' + speech[i].text
    const transcript = searchText(words)
    const tags = [...span.tags]
    if (words) tags.push('speech')
    const matches: Note[] = []
    while (annotation < notes.length && (notes[annotation].time < end || media.kind === 'image'))
      matches.push(notes[annotation++])
    const options = matches.length ? matches : [undefined]
    for (const entry of options) {
      const labels = entry ? [...tags, 'annotated'] : tags
      const priority = searchText((entry?.note ?? '') + ' ' + labels.join(' '))
      if (
        !terms.every(
          (term) => priority.includes(term) || transcript.includes(term) || source.includes(term),
        )
      )
        continue
      const score = round(
        span.score +
          (entry ? 1 : 0) +
          terms.reduce(
            (n, term) => n + (priority.includes(term) ? 1 : transcript.includes(term) ? 0.7 : 0.15),
            0,
          ),
      )
      moments.push({
        ...span,
        mediaId: media.id,
        name: media.name,
        tags: labels,
        time: entry?.time ?? span.time,
        score,
        note: entry?.note,
        speech: words.trim().slice(0, 160) || undefined,
      })
    }
  }
  return moments
}
