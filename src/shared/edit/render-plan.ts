import { trackIdOf, tracksOf, type Clip, type Timeline, type TimelineTrack } from '../model'

function clipsByTrack(timeline: Timeline, include: (track: TimelineTrack) => boolean) {
  const rows = new Map<string, Clip[]>()
  for (const track of tracksOf(timeline)) {
    if (include(track)) rows.set(track.id, [])
  }
  for (const clip of timeline.clips) rows.get(trackIdOf(clip))?.push(clip)
  return Array.from(rows.values(), (clips) => clips.sort((a, b) => a.start - b.start))
}

/** Mix each lane on its own clock, including the sound of hidden or covered video. */
export function audibleTracks(timeline: Timeline) {
  return clipsByTrack(timeline, (track) => track.type !== 'title' && !track.muted)
}

/** Paint every active title over the picture, bottom row first. */
export function visibleTitles(timeline: Timeline) {
  return clipsByTrack(timeline, (track) => track.type === 'title' && !track.hidden)
    .reverse()
    .flat()
}

/** Absolute, half-open windows. Retain the original clip so revealing a lower shot
 * resumes its source, scene and animation clocks at the correct local time. */
export function visualSegments(timeline: Timeline, start: number, end: number) {
  const rows = tracksOf(timeline).filter((track) => track.type === 'video' && !track.hidden)
  const order = new Map(rows.map((track, i) => [track.id, i]))
  const events: { time: number; row: number; clip: Clip; entering: boolean }[] = []
  for (const clip of timeline.clips) {
    const row = order.get(trackIdOf(clip))
    if (row === undefined) continue
    const from = Math.max(start, clip.start)
    const to = Math.min(end, clip.start + clip.duration)
    if (from >= to) continue
    events.push({ time: from, row, clip, entering: true }, { time: to, row, clip, entering: false })
  }

  const active = new Map<number, Clip>()
  const windows: { clip: Clip; start: number; end: number }[] = []
  let previous = start
  let top = Infinity
  for (const { time, row, clip, entering } of events.sort((a, b) => a.time - b.time)) {
    const visible = active.get(top)
    if (visible && time > previous) {
      const last = windows.at(-1)
      if (last?.clip === visible && last.end === previous) last.end = time
      else windows.push({ clip: visible, start: previous, end: time })
    }
    if (entering) {
      active.set(row, clip)
      top = Math.min(top, row)
    } else if (active.get(row) === clip) {
      active.delete(row)
      if (top === row) top = Math.min(...active.keys())
    }
    previous = time
  }
  return windows
}
