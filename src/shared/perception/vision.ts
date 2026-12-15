import type { Media } from '../model'
import { round } from './audio'

export interface Vision {
  scenes: number[]
  motion: NonNullable<Media['motion']>
  samples: { time: number; score: number; tags: string[] }[]
}

const bytes = 64 * 36 * 3

/** Cheap visual search terms. Subject matter comes from actual frame review. */
export function appearance(pixels: Uint8Array) {
  let r = 0,
    g = 0,
    b = 0
  for (let i = 0; i < bytes; i += 3) {
    r += pixels[i]
    g += pixels[i + 1]
    b += pixels[i + 2]
  }
  const count = bytes / 3
  const light = (0.21 * r + 0.72 * g + 0.07 * b) / count
  const tags = [light < 55 ? 'dark' : light > 180 ? 'bright' : 'midtone']
  if (r > Math.max(b, g) + 18 * count) tags.push('red')
  if (b > Math.max(g, r) + 18 * count) tags.push('blue')
  if (g > Math.max(b, r) + 18 * count) tags.push('green')
  if (Math.abs(r - b) > 24 * count) tags.push(r > b ? 'warm' : 'cool')
  return tags
}

/** Compare 64 × 36 RGB samples, independently of the decoder that supplied them. */
export function videoAnalysis(
  duration: number,
  fps: number,
  minStride = 3,
  progress?: (fraction: number) => void,
) {
  const scenes: number[] = []
  const stride = Math.max(minStride, Math.ceil((duration * fps) / 1200))
  const scores: number[] = []
  const samples: Vision['samples'] = []
  const last = new Uint8Array(bytes)
  let index = 0
  let baseline = 0
  const histogram = new Int32Array(64)
  function color(pixels: Uint8Array, i: number) {
    // Two bits per channel. A pan can change pixels without changing the palette.
    return ((pixels[i] >> 6) << 4) | ((pixels[i + 1] >> 6) << 2) | (pixels[i + 2] >> 6)
  }

  function push(frame: Uint8Array) {
    const time = index / fps
    const bin = Math.floor(index / stride)
    scores[bin] ??= 0
    const before = scores[bin]
    if (index > 0) {
      let difference = 0
      histogram.fill(0)
      for (let i = 0; i < bytes; i += 3) {
        for (let j = i; j < i + 3; j++) difference += Math.abs(frame[j] - last[j])
        histogram[color(frame, i)]++
        histogram[color(last, i)]--
      }
      difference /= 255 * bytes
      const palette = histogram.reduce((sum, n) => sum + Math.abs(n), 0) / ((2 * bytes) / 3)
      const cut = difference > Math.max(0.1, baseline * 2.8) && (palette > 0.32 || difference > 0.29)
      if (cut) {
        if (time - (scenes.at(-1) ?? -1) >= 0.2) scenes.push(round(time))
      } else {
        baseline = 0.8 * baseline + 0.2 * difference
        scores[bin] = Math.max(scores[bin], Math.min(1, difference * 6))
      }
    }
    if (!samples[bin] || scores[bin] > before)
      samples[bin] = { time: round(time), score: round(scores[bin]), tags: appearance(frame) }
    if (index % fps === 0) progress?.(Math.min(1, time / duration))
    last.set(frame)
    index++
  }

  function finish(): Vision {
    const motion = scores.map((score, i) => ({ time: round((i * stride) / fps), score: round(score) }))
    if (!index) throw new Error('Could not decode this video.')

    return { scenes, motion, samples }
  }

  return { push, finish }
}
