import { z } from 'zod'
import type { Media } from './model'
import { termsFor, type Moment } from './perception/moments'
import { contactTime } from './perception/times'
export type { CueMap } from './perception/music-map'
export type { Moment } from './perception/moments'

const mediaId = z.string().min(1)
export const discoveryTools = {
  discover_moments: {
    description:
      'Rank source intervals by motion and notes. Search tags, names, story notes, annotations or transcribed speech. Times in source seconds. frames adds one sheet of up to six visual results in tile order. Page with nextOffset.',
    schema: z.strictObject({
      mediaIds: z.array(mediaId).min(1).optional(),
      query: z.string().trim().max(180).optional(),
      offset: z.int().nonnegative().optional(),
      limit: z.int().min(1).max(24).optional(),
      frames: z.boolean().optional(),
    }),
  },
  annotate_moment: {
    description:
      'Save a short factual observation about a reviewed source moment. Use 0 for photos. A blank note removes it.',
    schema: z.strictObject({
      mediaId,
      time: z.number().nonnegative(),
      note: z.string().trim().max(400),
    }),
  },
  music_map: {
    description:
      'Analyze a soundtrack for changes of tempo, accents and musical sections with confidence. Saves the beat grid for editing. Time and duration select a window of source seconds.',
    schema: z.strictObject({
      mediaId,
      time: z.number().nonnegative().optional(),
      duration: z.number().positive().optional(),
    }),
  },
}

export interface MomentPage {
  total: number
  indexed: number
  cached: number
  skipped: number
  unavailable: string[]
  moments: Moment[]
  nextOffset?: number
  sheetUnavailable?: boolean
}

export async function searchMoments(
  sources: Media[],
  args: z.infer<typeof discoveryTools.discover_moments.schema>,
  signal: AbortSignal,
  progress: (f: number) => void,
  candidates: (
    media: Media,
    terms: string[],
    update: (f: number) => void,
  ) => Promise<{ cached: boolean; moments: Moment[] }>,
  contactSheet: (tiles: { media: Media; time: number }[]) => Promise<string>,
) {
  const { offset = 0, limit = 8, query = '', frames = false } = args
  const terms = termsFor(query)
  const library = new Map(sources.map((m) => [m.id, m]))
  const ids = [...new Set(args.mediaIds ?? library.keys())]
  if (ids.some((id) => !library.has(id))) throw new Error('Choose sources in the current project.')
  const result: MomentPage = {
    total: 0,
    indexed: 0,
    cached: 0,
    skipped: 0,
    unavailable: [],
    moments: [],
  }
  const ranked: { moment: Moment; rank: number }[] = []
  const portion = frames ? 0.9 : 1
  for (let i = 0; i < ids.length; i++) {
    signal.throwIfAborted()
    const media = library.get(ids[i])!
    try {
      const { cached, moments } = await candidates(media, terms, (p) =>
        progress((portion * (i + p)) / ids.length),
      )
      if (cached) result.cached++
      result.indexed++
      // Interleave each source's strongest moments. Otherwise one long,
      // high-motion recording could bury everything else in the pool.
      moments.sort((a, b) => b.score - a.score || a.time - b.time)
      moments.forEach((moment, rank) => ranked.push({ moment, rank }))
    } catch {
      signal.throwIfAborted()
      result.skipped++
      if (result.unavailable.length < 6) result.unavailable.push(media.name)
    }
    progress((portion * (i + 1)) / ids.length)
  }
  signal.throwIfAborted()
  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      b.moment.score - a.moment.score ||
      a.moment.name.localeCompare(b.moment.name) ||
      a.moment.time - b.moment.time,
  )
  result.total = ranked.length
  if (offset + limit < result.total) result.nextOffset = offset + limit
  result.moments = ranked.slice(offset, offset + limit).map(({ moment }) => moment)
  const images: string[] = []
  if (frames) {
    const visual = result.moments.filter((row) => library.get(row.mediaId)?.kind !== 'audio').slice(0, 6)
    if (visual.length) {
      try {
        const tiles = visual.map((m) => ({ media: library.get(m.mediaId)!, time: m.time }))
        images.push(await contactSheet(tiles))
        visual.forEach((m, i) => {
          m.time = contactTime(tiles[i].media, m.time)
          m.tile = i + 1
        })
      } catch {
        signal.throwIfAborted()
        result.sheetUnavailable = true
      }
    }
  }
  signal.throwIfAborted()
  progress(1)
  return images.length ? { data: result, images } : { data: result }
}
