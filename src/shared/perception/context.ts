import { z } from 'zod'
import type { Media, Timeline } from '../model'
import type { ShotEvidence, StoryContext } from '../production'
import type { Store } from '../store'
import type { MomentPage } from '../discovery'
import { termsFor } from './moments'
import { inspectTimes } from './times'
import { covered, missingMessage, rangeTimes, sameSlot, visualChanges, type Window } from './coverage'

export interface ContextAdapter {
  sourceKey(media: Media): Promise<string>
  inspectFrames(media: Media, cache: string, times: number[], signal: AbortSignal): Promise<string[]>
  surveySheets(
    media: Media[],
    cache: string,
    signal: AbortSignal,
  ): Promise<{
    images: string[]
    tiles: (Sample & { sheet: number; tile: number })[]
    unavailable: string[]
  }>
  batchSize: number
  audioTools: string
}

const mediaId = z.string().min(1)
const time = z.number().nonnegative()
const observation = z.strictObject({
  mediaId,
  time,
  event: z.string().trim().min(1).max(100),
  observation: z.string().trim().min(1).max(400),
  uncertainty: z.string().trim().min(1).max(240).optional(),
})
const recorded = observation.extend({ key: z.string(), samples: z.array(time) })
type RecordEntry = z.infer<typeof recorded>
type SurveyReading = { observation: string; times: number[]; heardAudio: boolean }
type Sample = { mediaId: string; time: number }

export const contextTools = {
  survey_sources: {
    description:
      'See the next 30 unexamined visual sources in the active pool. Read tiles in order on each numbered sheet. Repeat until remaining is zero before a new film. Unavailable sources are excluded.',
    schema: z.strictObject({}),
  },
  inspect_ranges: {
    description:
      'Inspect video intervals with nearby lead-in and follow-through. Times and durations in original source seconds, before playback speed changes. Each range lists the sampled seconds in sheet order. Split long takes into parts.',
    schema: z.strictObject({
      ranges: z
        .array(z.strictObject({ mediaId, sourceIn: time, duration: z.number().positive().max(60) }))
        .min(1)
        .max(6),
    }),
  },
  record_context: {
    description:
      'Save factual observations tied to displayed source samples. Use an exact sample time in each chosen shot (0 for photos). Reuse event names to group related material. Separate uncertainty from visible actions. Repeating the same time corrects a note.',
    schema: z.strictObject({ moments: z.array(observation).min(1).max(60) }),
  },
  recall_context: {
    description:
      'Retrieve previous observations and sampled seconds for this project and source pool. Search events, actions, uncertainty and filenames. Reuse returned evidence without requesting identical frames.',
    schema: z.strictObject({
      query: z.string().trim().min(1).max(180).optional(),
      mediaIds: z.array(mediaId).min(1).optional(),
      offset: z.int().nonnegative().optional(),
    }),
  },
}

interface Seen {
  key: string
  // Only pixels supplied during this turn can anchor a new observation.
  times: Set<number>
  notes: Map<number, RecordEntry>
}
type Delivery = { delivered: () => void }

// Only actual source images returned to the assistant or recalled, fingerprinted
// observations grant evidence. Cached measurements, notes and previews don't.
export class SourceContext {
  private seen = new Map<string, Seen>()
  private failed = new Set<string>()
  private readonly projectId: string
  private catalog?: RecordEntry[]
  private chatResetId?: string
  constructor(
    private store: Store,
    private pool: () => Media[],
    private adapter: ContextAdapter,
  ) {
    this.projectId = store.project.id
    this.chatResetId = store.chatResetId
  }
  private library() {
    if (this.store.project.id !== this.projectId) throw new Error('Project changed. Start a new edit.')
    if (this.chatResetId !== this.store.chatResetId) {
      this.chatResetId = this.store.chatResetId
      this.catalog = undefined
      this.seen.clear()
      this.failed.clear()
    }
    return new Map(
      this.pool()
        .filter((m) => m.kind !== 'audio')
        .map((m) => [m.id, m]),
    )
  }
  private source(media: Map<string, Media>, id: string) {
    const m = media.get(id)
    if (!m) throw new Error('Choose a visual source in the selected pool.')
    return m
  }
  private async read() {
    if (this.catalog) return this.catalog
    try {
      this.catalog = recorded.array().parse(this.store.readObservations(this.projectId))
      return this.catalog
    } catch {
      throw new Error('Could not read this project’s saved observations.')
    }
  }
  private mark(m: Media, key: string, times: number[], note?: RecordEntry) {
    const current = this.seen.get(m.id)
    const item: Seen = current?.key === key ? current : { key, times: new Set(), notes: new Map() }
    for (const t of times) item.times.add(t)
    if (note) item.notes.set(note.time, note)
    this.seen.set(m.id, item)
    this.failed.delete(m.id)
  }
  // Defer credit until all requested image files were successfully read into
  // the response. A failed tool call cannot satisfy a subsequent edit.
  async generated(media: Media, times: number[]): Promise<Delivery> {
    const key = await this.adapter.sourceKey(media)
    return { delivered: () => this.mark(media, key, times) }
  }
  async delivery(samples: Sample[]): Promise<Delivery> {
    const media = this.library()
    const entries = await Promise.all(
      [...new Set(samples.map((s) => s.mediaId))].map(async (id) => {
        const m = this.source(media, id)
        return {
          m,
          key: await this.adapter.sourceKey(m),
          times: samples.filter((s) => s.mediaId === id).map((s) => s.time),
        }
      }),
    )
    return {
      delivered: () => {
        for (const { m, key, times } of entries) this.mark(m, key, times)
      },
    }
  }
  async discovery(page: MomentPage) {
    return this.delivery(page.moments.filter((m) => m.tile))
  }
  private status(media: Map<string, Media>, current: string[] = [], failed: string[] = []) {
    const remaining: Media[] = []
    const unavailable: string[] = []
    for (const m of media.values()) {
      if (this.seen.has(m.id) || current.includes(m.id)) continue
      if (this.failed.has(m.id) || failed.includes(m.id)) unavailable.push(m.name)
      else remaining.push(m)
    }
    return {
      remaining,
      total: media.size,
      surveyed: media.size - unavailable.length - remaining.length,
      unavailable,
    }
  }
  async hasDelivered(mediaId: string, times: number[]): Promise<boolean> {
    const media = this.library().get(mediaId)
    const item = this.seen.get(mediaId)
    return (
      !!media &&
      !!item &&
      times.length > 0 &&
      item.key === (await this.adapter.sourceKey(media)) &&
      times.every((time) => item.times.has(time))
    )
  }
  async survey(
    signal: AbortSignal,
    review?: {
      inspect(media: Media): Promise<SurveyReading | undefined>
      allowSheets: boolean
      processing?(): void
    },
  ) {
    const media = this.library()
    const batch = this.status(media).remaining.slice(0, this.adapter.batchSize)
    const readings = new Map<string, SurveyReading>()
    const samples: Sample[] = []
    const fallback: Media[] = []
    for (const m of batch) {
      signal.throwIfAborted()
      const native = m.kind === 'video' ? await review?.inspect(m) : undefined
      signal.throwIfAborted()
      if (review && this.library().get(m.id)?.path !== m.path)
        throw new Error('The source changed. Inspect again.')
      if (native) {
        readings.set(m.id, native)
        samples.push(...native.times.map((time) => ({ mediaId: m.id, time })))
        if (covered(m, 0, m.duration, native.times).length) continue
      }
      fallback.push(m)
    }
    const sheets = fallback.length && review?.allowSheets !== false
    if (sheets) review?.processing?.()
    const { images, tiles, unavailable } = sheets
      ? await this.adapter.surveySheets(fallback, this.store.cache, signal)
      : {
          images: [],
          tiles: [],
          unavailable: fallback.filter((m) => !readings.get(m.id)?.times.length).map((m) => m.id),
        }
    signal.throwIfAborted()
    const current = this.library()
    if (batch.some((m) => current.get(m.id)?.path !== m.path))
      throw new Error('The source changed. Inspect again.')
    const delivered = [...tiles, ...samples]
    const receipt = await this.delivery(delivered)
    const { remaining, ...counts } = this.status(
      media,
      delivered.map((t) => t.mediaId),
      unavailable,
    )
    return {
      images,
      data: {
        ...counts,
        remaining: remaining.length,
        sources: batch.map((m) => ({
          mediaId: m.id,
          name: m.name,
          kind: m.kind,
          duration: m.duration,
          context: m.context?.slice(0, 120),
          ...(readings.has(m.id) ? { native: readings.get(m.id) } : {}),
          samples: tiles
            .filter((t) => t.mediaId === m.id)
            .map(({ time, sheet, tile }) => ({ time, sheet, tile })),
        })),
      },
      delivered: () => {
        receipt.delivered()
        for (const id of unavailable) this.failed.add(id)
      },
    }
  }
  async inspect(input: z.infer<typeof contextTools.inspect_ranges.schema>, signal: AbortSignal) {
    const media = this.library()
    const images: string[] = []
    const ranges = []
    const samples: Sample[] = []
    for (const range of input.ranges) {
      const m = this.source(media, range.mediaId)
      const seeks = rangeTimes(m, range.sourceIn, range.duration)
      const sheets: { sheet: number; times: number[] }[] = []
      for (let i = 0; i < seeks.length; i += 6) {
        const times = seeks.slice(i, i + 6)
        const frames = await this.adapter.inspectFrames(m, this.store.cache, times, signal)
        const actual = inspectTimes(m, times)
        if (frames.length === 1) sheets.push({ sheet: images.length + 1, times: actual })
        else if (frames.length === actual.length)
          actual.forEach((time, index) =>
            sheets.push({ sheet: images.length + index + 1, times: [time] }),
          )
        else throw new Error('Some source frames were unavailable.')
        images.push(...frames)
        samples.push(...actual.map((time) => ({ mediaId: m.id, time })))
      }
      ranges.push({ ...range, sheets })
    }
    return { images, data: { ranges }, ...(await this.delivery(samples)) }
  }
  async record(input: z.infer<typeof contextTools.record_context.schema>) {
    const media = this.library()
    const prior = await this.read()
    const additions: RecordEntry[] = []
    for (const note of input.moments) {
      const m = this.source(media, note.mediaId)
      const seen = this.seen.get(m.id)
      const current = seen && seen.key === (await this.adapter.sourceKey(m))
      if (!current || !seen.times.has(note.time)) {
        if (!current) this.seen.delete(m.id)
        throw new Error(
          'Use an exact displayed sample time for ' +
            m.id +
            '. Inspect the source before recording context.',
        )
      }
      // Persist the inspected neighborhood, never unrelated parts of a long
      // recording. Longer cuts can combine observations from adjacent ranges.
      const times = [...seen.times].sort((a, b) => a - b)
      let left = times.indexOf(note.time),
        right = left
      while (left > 0 && times[left] - times[left - 1] <= 4.001 && note.time - times[left - 1] <= 60)
        left--
      while (
        right + 1 < times.length &&
        times[right + 1] - times[right] <= 4.001 &&
        times[right + 1] - note.time <= 60
      )
        right++
      const samples = times.slice(left, right + 1)
      additions.push({ ...note, key: seen.key, samples })
    }
    const saved = new Map<string, RecordEntry>()
    for (const entry of [...prior, ...additions]) {
      const replacement = this.seen.get(entry.mediaId)
      if (replacement && replacement.key !== entry.key) continue
      saved.set(JSON.stringify([entry.mediaId, entry.time]), entry)
    }
    const entries = [...saved.values()]
    this.store.writeObservations(this.projectId, entries)
    this.catalog = entries
    for (const note of additions) this.seen.get(note.mediaId)!.notes.set(note.time, note)
    return { data: { saved: additions.length } }
  }
  async recall(input: z.infer<typeof contextTools.recall_context.schema>) {
    const media = this.library()
    const terms = termsFor(input.query ?? '')
    const found = (await this.read()).filter((note) => {
      const m = media.get(note.mediaId)
      if (!m || (input.mediaIds && !input.mediaIds.includes(m.id))) return false
      const words = termsFor(
        [m.name, m.context, note.event, note.observation, note.uncertainty].join(' '),
      ).join(' ')
      return terms.every((term) => words.includes(term))
    })
    const offset = input.offset ?? 0
    const rows = found.slice(offset, offset + 16)
    const keys = new Map<string, string>()
    await Promise.all(
      [...new Set(rows.map((n) => n.mediaId))].map(async (id) =>
        keys.set(id, await this.adapter.sourceKey(media.get(id)!).catch(() => '')),
      ),
    )
    const page = rows.filter((n) => keys.get(n.mediaId) === n.key)
    const nextOffset = offset + rows.length < found.length ? offset + rows.length : undefined
    for (const note of page) this.mark(media.get(note.mediaId)!, note.key, [], note)
    return { data: { total: page.length, nextOffset, moments: page.map(({ key, ...note }) => note) } }
  }

  async plan(timeline: Timeline, story?: string): Promise<StoryContext> {
    const media = this.library()
    const { remaining, ...counts } = this.status(media)
    if (remaining.length)
      throw new Error(
        'Survey the selected pool before storyboarding. Call survey_sources until remaining is zero. ' +
          remaining.length +
          ' source(s) left.',
      )
    if (!story)
      throw new Error(
        'Provide story, the specific narrative connecting the observed events in this project. Keep template direction general.',
      )
    const context = { ...counts, story, evidence: [] }
    return (await this.check(timeline, undefined, context))!
  }

  // Only introduced or retimed material needs new evidence. Existing cuts can
  // still be moved, mixed and graded, including those created before this feature.
  async check(timeline: Timeline, before?: Timeline, context?: StoryContext, refresh = false) {
    const media = this.library()
    // Audio-only placements have no visual frame to inspect. Use the host's
    // source analysis, generated score grid or time-coded speech instead.
    const previousAudio = new Set(before?.clips.filter((c) => c.track === 'audio').map((c) => c.mediaId))
    for (const clip of timeline.clips) {
      if (clip.track !== 'audio' || previousAudio.has(clip.mediaId)) continue
      const source = this.pool().find((m) => m.id === clip.mediaId)
      if (!source?.music && !source?.transcript?.length)
        throw new Error(
          'Inspect the soundtrack with ' +
            this.adapter.audioTools +
            ' before placing audio from ' +
            clip.mediaId,
        )
    }
    const evidence: ShotEvidence[] = []
    const missing: Window[] = []
    const keys = new Map<string, string>()
    for (const { range, changed } of visualChanges(media, timeline, before)) {
      const previous = context?.evidence.find((e) => sameSlot(e, range))
      if (!changed && !refresh) {
        if (previous) evidence.push(previous)
        continue
      }
      const m = this.source(media, range.mediaId)
      if (!keys.has(m.id)) keys.set(m.id, await this.adapter.sourceKey(m))
      const key = keys.get(m.id)!
      const seen = this.seen.get(m.id)
      const matching = seen?.key === key ? seen : undefined
      // Cleared coverage can revalidate the same cut, never justify a new one.
      const old = previous?.key === key && (!changed || previous.observation) ? previous : undefined
      const notes = [...(matching?.notes.values() ?? []), ...(old ? [old] : [])]
      const samples = covered(m, range.start, range.end, [
        ...new Set([...(matching?.times ?? []), ...notes.flatMap((n) => n.samples)]),
      ])
      const note = notes.find((n) => samples.includes(n.time))
      if (!note) {
        if (seen && !matching) this.seen.delete(m.id)
        missing.push(range)
        continue
      }
      evidence.push({
        clipId: range.clipId,
        layerId: range.layerId,
        mediaId: m.id,
        key,
        samples,
        time: note.time,
        event: note.event,
        observation: note.observation,
        uncertainty: note.uncertainty,
      })
    }
    if (missing.length) throw new Error(missingMessage(missing))
    return context ? { ...context, evidence } : undefined
  }
}
