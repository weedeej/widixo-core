import type { Project } from '../model'
import { epsilon, localTimeAt, sourceTime } from './timing'

/** Prefer the soundtrack over clip audio. Only beats in the audible region count. */
export function beatTimes(project: Project, downbeats = false): number[] {
  const music = new Map(project.media.map((m) => [m.id, m.music]))
  for (const track of ['audio', 'video']) {
    const beats: number[] = []
    for (const c of project.timeline.clips) {
      if (c.track !== track || !c.mediaId || !c.volume) continue
      const analysis = music.get(c.mediaId)
      if (!analysis) continue
      const end = sourceTime(c, c.duration)
      for (const beat of downbeats ? analysis.downbeats : analysis.beats) {
        if (beat >= c.sourceIn - epsilon && beat <= end + epsilon)
          beats.push(c.start + Math.max(0, localTimeAt(c, beat)))
      }
    }
    if (beats.length) {
      beats.sort((a, b) => a - b)
      return beats.filter((beat, i) => !i || beat > beats[i - 1] + epsilon)
    }
  }
  return []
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
  const cuts = project.timeline.clips
    .filter((c) => c.track === 'video' && c.start > 0)
    .sort((a, b) => a.start - b.start)
    .map((c) => {
      const beat = beats.length ? nearestBeat(beats, c.start) : null
      const offsetMs = beat === null ? null : Math.round((c.start - beat) * 1000)
      return {
        clipId: c.id,
        time: c.start,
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
