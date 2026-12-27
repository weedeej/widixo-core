import type { Music } from '../model'
import { round } from './audio'

export interface Hit {
  frame: number
  weight: number
}

export const hz = 100 // 10 ms analysis windows
const minLag = 30 // 200 BPM
const maxLag = 100 // 60 BPM

/** Vote for periods using pairs of nearby attacks, including skipped beats. */
function periodOf(hits: Hit[]) {
  const votes = new Float64Array(maxLag + 2)
  hits.forEach((hit, i) => {
    for (let j = i + 1; j < hits.length; j++) {
      const gap = hits[j].frame - hit.frame
      if (gap > 4 * maxLag) break
      for (let count = 1; count <= 4; count++) {
        const lag = gap / count
        if (lag < minLag || lag > maxLag) continue
        const weight = Math.sqrt(hit.weight * hits[j].weight) / count
        const bin = Math.floor(lag)
        votes[bin] += weight * (1 - (lag - bin))
        votes[bin + 1] += weight * (lag - bin)
      }
    }
  })
  let best = 0
  let score = 0
  for (let lag = minLag; lag <= maxLag; lag++) {
    // A slow grid also matches every other attack. Favor the denser pulse on ties.
    const sum = (votes[lag] + 0.65 * (votes[lag - 1] + votes[lag + 1])) / lag ** 0.3
    if (sum > score) {
      best = lag
      score = sum
    }
  }
  if (!best) return 0
  // Estimate a fractional lag so a 128 BPM pulse does not slowly drift.
  const support = votes[best - 1] + votes[best] + votes[best + 1]
  return best + (votes[best + 1] - votes[best - 1]) / support
}

/** Require repeated accent spacing. Evaluate each accent locally so a pickup,
 * pause or change of grouping cannot set the bar phase for the rest of a song. */
function bars(grid: Hit[]) {
  const downbeats: number[] = []
  const meters = new Set<number>()
  const peaks: number[] = []
  function finish() {
    // A weaker peak midway between stronger accents is a subdivision.
    const accents = peaks.filter((peak, i) => {
      const left = peaks[i - 1]
      const right = peaks[i + 1]
      if (peak - left !== right - peak) return true
      return grid[peak].weight * 1.12 >= Math.min(grid[left].weight, grid[right].weight)
    })
    for (let i = 1; i + 1 < accents.length; i++) {
      const spacing = accents[i] - accents[i - 1]
      if (spacing !== accents[i + 1] - accents[i]) continue
      meters.add(spacing)
      for (const peak of accents.slice(i - 1, i + 2)) {
        const time = round(grid[peak].frame / hz)
        if (time > (downbeats.at(-1) ?? -1)) downbeats.push(time)
      }
    }
    peaks.length = 0
  }
  grid.forEach(({ weight }, i) => {
    if (!weight && !grid[i + 1]?.weight) finish()
    const before = grid[i - 1]?.weight ?? 0
    const after = grid[i + 1]?.weight ?? 0
    const neighbor = Math.max(before, after)
    if (neighbor && weight > neighbor * 1.12) peaks.push(i)
  })
  finish()
  return { downbeats, meter: meters.size === 1 ? [...meters][0] : undefined }
}

export function rhythm(
  hits: Hit[],
): Pick<Music, 'beats' | 'downbeats' | 'meter' | 'bpm' | 'confidence'> {
  const none = { beats: [], downbeats: [], bpm: 0, confidence: 0 }
  if (hits.length < 4) return none
  const period = periodOf(hits)
  if (!period) return none

  // Fold the recording over the estimated period to locate the beat phase.
  const tolerance = period * 0.12
  let phase = 0
  let maximum = 0
  for (let offset = 0; offset < period; offset++) {
    let sum = 0
    for (const hit of hits) {
      const delta = Math.abs((hit.frame - offset) % period)
      sum += hit.weight * Math.max(0, 1 - Math.min(delta, period - delta) / tolerance)
    }
    if (sum > maximum) {
      maximum = sum
      phase = offset
    }
  }

  let expected = phase + Math.round((hits[0].frame - phase) / period) * period
  const grid: Hit[] = []
  let cursor = 0
  let matchedWeight = 0
  let matched = 0
  while (expected <= hits[hits.length - 1].frame + tolerance) {
    while (cursor < hits.length && hits[cursor].frame < expected - tolerance) cursor++
    let best: Hit | undefined
    for (let j = cursor; j < hits.length && hits[j].frame <= expected + tolerance; j++) {
      if (!best || hits[j].weight > best.weight) best = hits[j]
    }
    if (best) {
      matched++
      matchedWeight += best.weight
      // Let genuine attacks pull the grid toward changes in local timing.
      expected += (best.frame - expected) * 0.65
    }
    grid.push(best ?? { frame: expected, weight: 0 })
    expected += period
  }
  const totalWeight = hits.reduce((sum, hit) => sum + hit.weight, 0)
  const confidence = round(Math.sqrt((matched / grid.length) * (matchedWeight / totalWeight)))
  if (matched < 4 || confidence < 0.48) return none

  const beats: number[] = []
  grid.forEach(({ weight, frame }, i) => {
    // Fill isolated missing beats only. Never extend the pulse through silence.
    if (!weight && !(grid[i - 1]?.weight && grid[i + 1]?.weight)) return
    beats.push(round(frame / hz))
  })
  return { beats, ...bars(grid), bpm: Math.round((60 * hz * 10) / period) / 10, confidence }
}
