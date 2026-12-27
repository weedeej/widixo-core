import { titleLayout, tracksOf, trackIdOf, type Clip, type Timeline } from '../model'
import { epsilon } from './timing'

type Block = { clip: Clip; top: number; blockHeight: number }

/** Mutate only the new timeline. A title keeps one placement for its entire duration. */
export function placeTitles(timeline: Timeline) {
  if (!timeline.clips.some((c) => c.autoTitle !== undefined)) return
  const rows = new Map(tracksOf(timeline).map((t) => [t.id, t]))
  const fixed: Block[] = []
  const movable: Block[] = []
  for (const clip of timeline.clips) {
    const row = rows.get(trackIdOf(clip))
    if (clip.track !== 'title' || row?.hidden) continue
    const { top, blockHeight } = titleLayout(clip, timeline)
    const list = clip.autoTitle === undefined || row?.locked ? fixed : movable
    list.push({ clip, top, blockHeight })
  }
  const h = timeline.height
  // Independent intervals must never shift because a different stack needed a retry.
  movable.sort((a, b) => a.clip.start - b.clip.start)
  let end = -Infinity
  let group: Block[] = []
  for (const block of movable) {
    if (block.clip.start >= end - epsilon && group.length) {
      placeGroup(group, fixed, h)
      group = []
    }
    group.push(block)
    end = Math.max(end, block.clip.start + block.clip.duration)
  }
  if (group.length) placeGroup(group, fixed, h)
}

function placeGroup(group: Block[], fixed: Block[], h: number) {
  function arrange(order: Block[], pack: boolean) {
    const placed = [...fixed]
    let misses = 0
    for (const block of order) {
      const { clip, blockHeight: size } = block
      const occupied = placed.filter(
        ({ clip: c }) =>
          c.start < clip.start + clip.duration - epsilon && clip.start < c.start + c.duration - epsilon,
      )
      const center = (h - size) / 2
      const gaps: number[] = []
      let edge = 0
      for (const b of occupied.sort((a, b) => a.top - b.top)) {
        if (b.top - edge >= size) gaps.push(pack ? edge : (edge + b.top - size) / 2)
        edge = Math.max(edge, b.top + b.blockHeight)
      }
      if (h - edge >= size) gaps.push(pack ? edge : (edge + h - size) / 2)
      // Keep a surviving upper title above the center when a lower track is hidden.
      const anchors = [h * 0.9 - size, h * 0.1]
      if (clip.position === 'top') anchors.reverse()
      const candidates = pack ? gaps : [center, ...anchors, ...gaps.reverse()]
      const top = candidates.find(
        (y) =>
          y >= 0 &&
          y + size <= h &&
          occupied.every((b) => b.top + b.blockHeight <= y + epsilon || y + size <= b.top + epsilon),
      )
      if (top === undefined) misses++
      placed.push({ ...block, top: top ?? center })
    }
    return { misses, blocks: placed.slice(fixed.length) }
  }
  let result = arrange(group, false)
  // A centered first title may split the remaining room into unusable gaps.
  if (result.misses && group.length > 1) {
    const tallest = [...group].sort((a, b) => b.blockHeight - a.blockHeight)
    for (const attempt of [
      () => arrange(tallest, false),
      () => arrange(tallest, true),
      () => arrange(group, true),
    ]) {
      const next = attempt()
      if (next.misses < result.misses) result = next
      if (!result.misses) break
    }
  }
  for (const { clip, top, blockHeight } of result.blocks) {
    clip.autoTitle = top / h
    const center = top + blockHeight / 2
    if (Math.abs(center - h / 2) < epsilon) delete clip.position
    else clip.position = center < h / 2 ? 'top' : 'bottom'
  }
}
