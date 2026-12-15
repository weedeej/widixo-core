import type { Clip } from '../model'

// Ramps change the source rate at a specific output time. Use this same
// conversion for the player, FFmpeg, source bounds, beat markers and cuts.
export const epsilon = 1e-7

export function segments(clip: Clip) {
  const points = [{ time: 0, speed: clip.speed }, ...(clip.ramp ?? [])]
  let sourceIn = clip.sourceIn
  return points.flatMap(({ time, speed }, i) => {
    const duration = Math.min(points[i + 1]?.time ?? clip.duration, clip.duration) - time
    if (duration <= 0) return []
    const part = { time, speed, duration, sourceIn }
    sourceIn += duration * speed
    return [part]
  })
}

/** Source time in seconds. Outside the clip, extrapolate the last known rate. */
export function sourceTime(clip: Clip, localTime: number): number {
  let source = clip.sourceIn
  let from = 0
  let rate = clip.speed
  for (const point of clip.ramp ?? []) {
    if (point.time > localTime) break
    source += (point.time - from) * rate
    from = point.time
    rate = point.speed
  }
  return source + (localTime - from) * rate
}

/** Inverse of sourceTime, also for calculating duration after a speed change. */
export function localTimeAt(clip: Clip, source: number): number {
  let remaining = source - clip.sourceIn
  let from = 0
  let rate = clip.speed
  for (const point of clip.ramp ?? []) {
    const consumed = (point.time - from) * rate
    if (consumed >= remaining) break
    remaining -= consumed
    from = point.time
    rate = point.speed
  }
  return from + remaining / rate
}

export function zoomAt(clip: Clip, time: number): number {
  let previous = { time: 0, zoom: 1 }
  for (const next of clip.keyframes ?? []) {
    if (next.time > time) {
      const progress = (time - previous.time) / (next.time - previous.time)
      return previous.zoom + (next.zoom - previous.zoom) * progress
    }
    previous = next
  }
  return previous.zoom
}

/** A relative gain curve. The clip's volume is an independent master fader. */
export function gainAt(clip: Clip, time: number): number {
  const points = clip.envelope
  if (!points?.length) return 1
  let previous = points[0]
  if (time <= previous.time) return previous.gain
  for (let i = 1; i < points.length; i++) {
    const next = points[i]
    if (time < next.time)
      return (
        previous.gain +
        ((time - previous.time) / (next.time - previous.time)) * (next.gain - previous.gain)
      )
    previous = next
  }
  return previous.gain
}

/** Fit short footage without flattening its ramp or reading beyond EOF. */
export function fitSource(clip: Clip, available: number): void {
  const needed = sourceTime(clip, clip.duration) - clip.sourceIn
  if (needed <= available + epsilon) return
  const factor = available / needed
  const rates = [clip, ...(clip.ramp ?? [])]
  if (rates.some((r) => r.speed * factor < 0.25 - epsilon))
    throw new Error(
      `Source too short for a ${clip.duration.toFixed(2)}s shot. Choose a longer source or shorten the shot.`,
    )
  for (const r of rates) r.speed = Math.max(0.25, r.speed * factor)
}

/** Keep the original source mapping and camera motion on both sides of a cut. */
export function subclip(clip: Clip, from: number, duration: number): Clip {
  const result = { ...clip, start: clip.start + from, sourceIn: sourceTime(clip, from), duration }
  if (clip.ramp) {
    result.ramp = []
    for (const { time, speed } of clip.ramp) {
      if (time <= from) result.speed = speed
      else if (time < from + duration) result.ramp.push({ time: time - from, speed })
    }
  }
  if (clip.keyframes?.length) {
    result.keyframes = [
      { time: 0, zoom: zoomAt(clip, from) },
      ...clip.keyframes
        .filter((k) => k.time > from && k.time < from + duration)
        .map((k) => ({ ...k, time: k.time - from })),
      { time: duration, zoom: zoomAt(clip, from + duration) },
    ]
  }
  if (clip.envelope?.length) {
    const points = clip.envelope
    result.envelope = points
      .filter((point) => point.time >= from && point.time <= from + duration)
      .map((point) => ({ time: point.time - from, gain: point.gain }))
    if (from > points[0].time && (!result.envelope.length || result.envelope[0].time > epsilon))
      result.envelope.unshift({ time: 0, gain: gainAt(clip, from) })
    if (
      from + duration < points.at(-1)!.time &&
      (!result.envelope.length || result.envelope.at(-1)!.time < duration - epsilon)
    )
      result.envelope.push({ time: duration, gain: gainAt(clip, from + duration) })
  }
  if (clip.scene) {
    let index = 0
    const auto = !['full', 'canvas'].includes(clip.scene.layout)
    const layers = clip.scene.layers.flatMap((layer) => {
      if (layer.kind === 'media') index++
      const start = Math.max(from, layer.start)
      const end = Math.min(from + duration, layer.start + layer.duration)
      if (end - start <= epsilon) return []
      const result = { ...layer, start: start - from, duration: end - start }
      if (auto && layer.kind === 'media') result.panel = layer.panel ?? index
      const elapsed = start - layer.start
      if (elapsed > 0) {
        result.offset = (layer.offset ?? 0) + elapsed
        if (layer.kind === 'media') result.sourceIn = (layer.sourceIn ?? 0) + elapsed
      }
      return [result]
    })
    result.scene = { ...clip.scene, layers }
    if (auto && index) result.scene.panels = clip.scene.panels ?? index + 1
  }
  if (from > 0) delete result.transition
  else if (clip.transition) {
    result.transition = { ...clip.transition, duration: Math.min(clip.transition.duration, duration) }
  }
  return result
}
