import type { Clip } from '../shared/model'

export type Drag = Pick<Clip, 'id' | 'start' | 'duration'>

export interface KeyframePoint {
  clip: Clip
  time: number
  zoom: number
  left: number
  right: number
}

// Keep hit targets separate at any zoom. Two clips can legally have a point
// on the very same cut, so even maximum zoom may require a choice of points.
export function keyframeLane(clips: Clip[], scale: number, hitWidth: number, drag?: Drag) {
  const spans = []
  const points: KeyframePoint[] = []
  for (const clip of clips) {
    if (clip.track !== 'video' || !clip.keyframes?.length) continue
    const view = drag?.id === clip.id ? drag : clip
    const end = view.start + view.duration
    spans.push({ id: clip.id, left: view.start * scale, width: view.duration * scale })
    // Moving shifts the animation. Trimming keeps it on the same source frames.
    const start = view.duration === clip.duration ? view.start : clip.start
    for (const frame of clip.keyframes) {
      const time = start + frame.time
      if (time < view.start || time > end) continue
      points.push({ clip, time, zoom: frame.zoom, left: time * scale, right: end * scale })
    }
  }
  points.sort((a, b) => a.left - b.left || a.clip.start - b.clip.start)
  const groups: KeyframePoint[][] = []
  for (const point of points) {
    const group = groups.at(-1)
    if (group && point.left - group[0].left < hitWidth) group.push(point)
    else groups.push([point])
  }
  return { spans, groups }
}
