import type { Media, Music } from '../model'
import { type DecodeAudio, round, sampleRate } from './audio'
import { tempoMap } from './music-map'
import { rhythm, hz, type Hit } from './rhythm'
import { PitchTrack } from './structure'

export { rhythm, type Hit } from './rhythm'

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
    analysis: 'recording',
    transients: hits.map((hit) => hit.frame / hz),
    energy,
    bands,
    sections: [],
  }
  tempoMap(music, media.duration, hits)
  music.sections = sectionsOf(energy, media.duration, pitches?.candidates(music, media.duration) ?? [])
  return { music, hits }
}
