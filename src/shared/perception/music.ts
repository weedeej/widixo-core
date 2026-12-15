import type { Media, Music } from '../model'
import { type DecodeAudio, round, sampleRate } from './audio'
import { PitchTrack } from './structure'

export interface Hit {
  frame: number
  weight: number
}

const hz = 100 // 10 ms analysis windows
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

export function rhythm(hits: Hit[]) {
  const none = { beats: [], downbeats: [], bpm: 0, confidence: 0 }
  if (hits.length < 4) return none
  const period = periodOf(hits)
  if (!period) return none

  // Fold the opening passage over the estimated period to locate the beat phase.
  const tolerance = period * 0.12
  let phase = 0
  let maximum = 0
  for (let offset = 0; offset < period; offset++) {
    let sum = 0
    for (const hit of hits) {
      if (hit.frame > hits[0].frame + hz * 45) break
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
  const accents = [0, 0, 0, 0]
  while (expected <= hits[hits.length - 1].frame + tolerance) {
    while (cursor < hits.length && hits[cursor].frame < expected - tolerance) cursor++
    let best: Hit | undefined
    for (let j = cursor; j < hits.length && hits[j].frame <= expected + tolerance; j++) {
      if (!best || hits[j].weight > best.weight) best = hits[j]
    }
    if (best) {
      matched++
      matchedWeight += best.weight
      accents[grid.length % 4] += best.weight
      // Let genuine attacks pull the grid toward changes in local timing.
      expected += (best.frame - expected) * 0.65
    }
    grid.push(best ?? { frame: expected, weight: 0 })
    expected += period
  }
  const totalWeight = hits.reduce((sum, hit) => sum + hit.weight, 0)
  const confidence = round(Math.sqrt((matched / grid.length) * (matchedWeight / totalWeight)))
  if (matched < 4 || confidence < 0.48) return none

  const downbeat = accents.indexOf(Math.max(...accents))
  const beats: number[] = []
  const downbeats: number[] = []
  grid.forEach(({ weight, frame }, i) => {
    // Fill isolated missing beats only. Never extend the pulse through silence.
    if (!weight && !(grid[i - 1]?.weight && grid[i + 1]?.weight)) return
    beats.push(round(frame / hz))
    if (i % 4 === downbeat) downbeats.push(round(frame / hz))
  })
  return { beats, downbeats, bpm: Math.round((60 * hz * 10) / period) / 10, confidence }
}

function sectionsOf(energy: number[], duration: number, candidates: Music['sections']) {
  const sections: Music['sections'] = []
  // Average two seconds at a time to avoid mistaking individual kicks for sections.
  const stride = Math.max(1, Math.round((2 * energy.length) / duration))
  let candidate = 0
  function append(start: number, label: string) {
    const previous = sections.at(-1)
    if (previous?.label === label || start >= duration) return
    if (previous) previous.end = start
    sections.push({ start, end: duration, label })
  }
  for (let i = 0; i < energy.length; i += stride) {
    const group = energy.slice(i, i + stride)
    const mean = group.reduce((sum, n) => sum + n, 0) / group.length
    const label = mean < 0.03 ? 'quiet' : mean < 0.32 ? 'low' : mean < 0.72 ? 'steady' : 'high'
    let start = round((i * duration) / energy.length)
    const end = round(((i + group.length) * duration) / energy.length)
    while (candidates[candidate]?.start < end) {
      const section = candidates[candidate]
      if (start < section.start) append(start, label)
      append(section.start, section.label)
      start = section.end
      if (start > end) break
      candidate++
    }
    if (start < end) append(start, label)
  }
  return sections
}

export async function measureAudio(
  media: Media,
  decodeAudio: DecodeAudio,
  signal?: AbortSignal,
  progress?: (f: number) => void,
) {
  const bins = Math.min(1024, Math.ceil(media.duration * 4))
  const samplesPerBin = (sampleRate * media.duration) / bins
  const levels = Array.from({ length: bins }, () => [0, 0, 0, 0])
  const hits: Hit[] = []
  const pitches = media.duration >= 24 ? new PitchTrack() : undefined
  const envelope = [0, 0, 0]
  const power = [0, 0, 0]
  let bass = 0
  let body = 0
  let floor = 0

  await decodeAudio(
    media,
    (value, index) => {
      if (index % sampleRate === 0) progress?.(Math.min(1, index / sampleRate / media.duration))
      pitches?.add(value, index)
      // Two one-pole low passes divide the 8 kHz mono stream near 200 and 1600 Hz.
      bass += 0.145 * (value - bass)
      body += 0.715 * (value - body)
      power[0] += bass * bass
      power[1] += (body - bass) ** 2
      power[2] += (value - body) ** 2
      if ((index + 1) % (sampleRate / hz)) return

      const bin = levels[Math.min(bins - 1, Math.floor(index / samplesPerBin))]
      bin[3]++
      let flux = 0
      for (let band = 0; band < 3; band++) {
        bin[band] += power[band]
        const level = Math.sqrt(power[band] / (sampleRate / hz))
        // Positive changes above a slowly decaying envelope indicate an attack.
        flux += Math.max(0, level - 1.12 * envelope[band]) * (band === 0 ? 1.4 : 1)
        envelope[band] = Math.max(level, envelope[band] * 0.88)
        power[band] = 0
      }
      if (flux > Math.max(0.002, 2.5 * floor)) {
        const frame = Math.floor((index * hz) / sampleRate)
        const last = hits.at(-1)
        if (!last || frame - last.frame >= 7) hits.push({ frame, weight: flux })
        else if (last.weight < flux) hits[hits.length - 1] = { frame, weight: flux }
      }
      floor += (flux - floor) * 0.08
    },
    signal,
  )

  const rms = levels.map(([lo, mid, hi, n]) => Math.sqrt((lo + mid + hi) / (n || 1)))
  const peak = Math.max(...rms) || 1
  const energy = rms.map((level) => round(level / peak))
  const bands = levels.map(([lo, mid, hi, n]) => {
    const normalized = (value: number) => round(Math.sqrt(value / (n || 1)) / peak)
    return { bass: normalized(lo), mid: normalized(mid), high: normalized(hi) }
  })
  const pulse = rhythm(hits)
  const music: Music = {
    ...pulse,
    transients: hits.map((hit) => hit.frame / hz),
    energy,
    bands,
    sections: sectionsOf(energy, media.duration, pitches?.candidates(pulse, media.duration) ?? []),
  }
  return { music, hits }
}
