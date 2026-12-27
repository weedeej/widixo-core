import type { Media, Music } from '../model'
import { round } from './audio'
import { rhythm, type Hit } from './rhythm'

export interface CueAnalysis {
  engine: string
  music: Music
  tempo: { start: number; end: number; bpm: number; confidence: number }[]
  accents: { time: number; strength: number }[]
}

export function strongest(hits: Hit[]) {
  // The strongest attack in each two-second interval, without flooding the
  // plan with every kick. Equal hits break ties in favor of the earlier one.
  const picks: Hit[] = []
  let max = 0
  for (const hit of hits) {
    const prior = picks.at(-1)
    max = Math.max(max, hit.weight)
    if (!prior || Math.floor(prior.frame / 200) !== Math.floor(hit.frame / 200)) picks.push(hit)
    else if (hit.weight > prior.weight) picks[picks.length - 1] = hit
  }
  return picks.map((h) => ({ time: h.frame / 100, strength: round(h.weight / max) }))
}

/** A single global clock can miss an entire tempo change or invent beats in a
 * pause. Re-evaluate successive phrases, using the strongest measured grid.
 * Preserve the generated clock for a score created with the composer. */
export function tempoMap(music: Music, duration: number, attacks: Hit[], spectral?: Hit[]) {
  const tempo: CueAnalysis['tempo'] = []
  const regions: Hit[][] = []
  let native = 0,
    extra = 0
  let supported = 0
  for (let start = 0; start < duration; start += 8) {
    const end = Math.min(start + 8, duration)
    let stop = native
    while (stop < attacks.length && attacks[stop].frame < end * 100) stop++
    let hits = attacks.slice(native, stop)
    let pulse = rhythm(hits)
    native = stop
    if (spectral) {
      stop = extra
      while (stop < spectral.length && spectral[stop].frame < end * 100) stop++
      const candidates = spectral.slice(extra, stop)
      const alternative = rhythm(candidates)
      if (alternative.confidence > pulse.confidence + 0.08) {
        hits = candidates
        pulse = alternative
      }
      extra = stop
    }
    // Do not label a long, mostly empty passage from one cluster of attacks.
    const span = (pulse.beats.at(-1) ?? 0) - (pulse.beats[0] ?? 0)
    const confident = pulse.confidence >= 0.55 && span >= (end - start) * 0.45
    const bpm = confident ? pulse.bpm : 0
    const confidence = confident ? pulse.confidence : 0
    if (confident) supported += (end - start) * confidence
    const prev = tempo.at(-1)
    if (prev && Math.abs(prev.bpm - bpm) <= bpm * 0.04) {
      const fraction = (end - start) / (end - prev.start)
      prev.bpm = round(prev.bpm + (bpm - prev.bpm) * fraction)
      prev.confidence = round(prev.confidence + (confidence - prev.confidence) * fraction)
      prev.end = end
    } else {
      tempo.push({ start, end, bpm, confidence })
      regions.push([])
    }
    regions[regions.length - 1].push(...hits)
  }
  const stable = tempo.filter((t) => t.bpm > 0)
  const longest = stable.sort((a, b) => b.end - b.start - (a.end - a.start))[0]
  const changed = stable.some((t) => Math.abs(t.bpm - longest.bpm) > longest.bpm * 0.06)
  // Keep the more accurate full-track phase and bar boundaries when a local
  // pass only confirms steady tempo. Avoid substituting a weak local grid.
  if (longest && (!music.bpm || (changed && supported / duration >= music.confidence - 0.08))) {
    // A bar may straddle several analysis windows. Estimate its accents
    // across the whole run, including a short final partial window.
    const meters = new Set<number>()
    const beats: number[] = []
    const downbeats: number[] = []
    for (const [i, region] of tempo.entries()) {
      if (!region.bpm) continue
      const tail = tempo[i + 1]
      const hits = regions[i]
      if (tail && !tail.bpm && tail.end === duration && tail.end - tail.start < 8)
        hits.push(...regions[i + 1])
      const pulse = rhythm(hits)
      if (pulse.meter) meters.add(pulse.meter)
      for (const beat of pulse.beats) beats.push(beat)
      for (const beat of pulse.downbeats) downbeats.push(beat)
    }
    if (!beats.length) return tempo
    music.meter = meters.size === 1 ? meters.values().next().value : undefined
    music.bpm = longest.bpm
    music.confidence = round(supported / duration)
    music.beats = beats
    music.downbeats = downbeats
  }
  return tempo
}

export function cuePage(
  media: Media,
  { music, engine, cached, tempo, accents }: CueAnalysis & { cached: boolean },
  time = 0,
  duration = media.duration,
) {
  const end = Math.min(media.duration, time + duration)
  const overlaps = (r: { start: number; end: number }) => r.start < end && r.end > time
  const regions = tempo.filter(overlaps)
  const sections = music.sections.filter(overlaps)
  const count = 24
  const next = Math.min(regions[count]?.start ?? end, sections[count]?.start ?? end)
  const inWindow = (time: number) => time < next
  return {
    mediaId: media.id,
    engine,
    cached,
    bpm: music.bpm,
    meter: music.meter,
    confidence: music.confidence,
    start: time,
    end: next,
    nextTime: next < end ? next : undefined,
    tempo: regions.filter((t) => inWindow(t.start)),
    sections: sections.filter((t) => inWindow(t.start)),
    accents: accents
      .filter((t) => t.time >= time && inWindow(t.time))
      .sort((a, b) => b.strength - a.strength)
      .slice(0, count)
      .sort((a, b) => a.time - b.time),
  }
}

export type CueMap = ReturnType<typeof cuePage>
