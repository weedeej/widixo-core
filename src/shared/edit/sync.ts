import { durationOf, trackIdOf, tracksOf, type Clip, type Project, type TimelineTrack } from '../model'
import { visualSegments } from './render-plan'
import { epsilon, localTimeAt, sourceTime } from './timing'

/** Pick a single beat grid for cuts and downbeats. A pinned track stays selected even when muted. */
function grid(project: Project): { track?: TimelineTrack; beats: number[]; downbeats: number[] } {
  const music = new Map(project.media.map((m) => [m.id, m.music]))
  const { timeline } = project
  const rows = tracksOf(timeline)
  const candidates = timeline.beatTrackId
    ? rows.filter((t) => t.id === timeline.beatTrackId)
    : [...rows.filter((t) => t.type === 'audio'), ...rows.filter((t) => t.type === 'video')]
  const groups = new Map<string, Clip[]>()
  for (const c of timeline.clips) {
    if (!c.mediaId || !c.volume || !music.get(c.mediaId)) continue
    const id = trackIdOf(c)
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id)!.push(c)
  }
  for (const track of candidates) {
    const beats: number[] = []
    const downbeats: number[] = []
    for (const c of track.muted ? [] : (groups.get(track.id) ?? [])) {
      const analysis = music.get(c.mediaId!)!
      const end = sourceTime(c, c.duration)
      for (const [source, target] of [
        [analysis.beats, beats],
        [analysis.downbeats, downbeats],
      ]) {
        for (const beat of source) {
          if (beat >= c.sourceIn - epsilon && beat <= end + epsilon)
            target.push(c.start + Math.max(0, localTimeAt(c, beat)))
        }
      }
    }
    if (timeline.beatTrackId || beats.length || downbeats.length) return { track, beats, downbeats }
  }
  return { beats: [], downbeats: [] }
}

export function beatTrackOf(project: Project) {
  return grid(project).track
}

export function beatTimes(project: Project, downbeats = false): number[] {
  const beats = grid(project)[downbeats ? 'downbeats' : 'beats']
  beats.sort((a, b) => a - b)
  return beats.filter((beat, i) => !i || beat > beats[i - 1] + epsilon)
}

export function nearestBeat(beats: number[], time: number): number {
  if (!beats.length) throw new Error('Analyze music on an audible timeline clip before snapping')
  let lo = 0,
    hi = beats.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (beats[mid] < time) lo = mid + 1
    else hi = mid
  }
  if (lo && time - beats[lo - 1] <= beats[lo] - time) return beats[lo - 1]
  return beats[lo]
}

export function evaluateSync(project: Project) {
  const beats = beatTimes(project)
  const toleranceMs = Math.max(50, 1000 / project.timeline.fps)
  const spans = visualSegments(project.timeline, 0, durationOf(project.timeline))
  const cuts = spans.flatMap(({ clip, start }, i) => {
    if (start <= 0) return []
    // When a cutaway ends, the cut is controlled by its out point, not by
    // the earlier in point of the clip it revealed.
    const reveal = i > 0 && clip.start < start
    const beat = beats.length ? nearestBeat(beats, start) : null
    const offsetMs = beat === null ? null : Math.round((start - beat) * 1000)
    return {
      clipId: reveal ? spans[i - 1].clip.id : clip.id,
      edge: reveal ? ('end' as const) : ('start' as const),
      time: start,
      beat,
      offsetMs,
      onBeat: offsetMs !== null && Math.abs(offsetMs) <= toleranceMs,
    }
  })
  return {
    beats: beats.length,
    toleranceMs,
    cuts,
    score: beats.length && cuts.length ? cuts.filter((c) => c.onBeat).length / cuts.length : null,
  }
}
