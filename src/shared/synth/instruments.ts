import { random, rate, type Hit, type ScoreOptions, type Voice } from './arrangement'

// One cycle, indexed in turns. The table keeps detuned and FM voices inexpensive
// even when preparing a new set of sustained strings at 48 kHz.
const sine = Float32Array.from({ length: 65536 }, (_, i) => Math.sin((2 * Math.PI * i) / 65536))
const sin = (phase: number) => sine[Math.floor(phase * 65536) & 65535]
const { exp, tanh } = Math
const pick = [0.73, 0.63, 0.62, 0.56, 0.45, 0.33, 0.24, 0.18]

type Bus = 'drums' | 'bass' | 'chords' | 'melody'
type Instrument = {
  bus: Bus
  // Percussion plays for a fixed time. Pitched voices hold for the requested
  // note length, then follow a shared exponential release.
  seconds?: number
  release?: number
  sample: (t: number, phase: number) => number
}

function instrument({ style, bpm }: ScoreOptions, voice: Voice, noise: () => number): Instrument {
  const soft = style === 'lofi'
  const film = style === 'cinematic'
  const funk = style === 'funk'
  let low = 0
  let high = 0
  // Two moving cutoffs shape the snare wire, pick attack, and cymbal noise.
  function hiss(lower: number, upper: number) {
    const input = 2 * noise() - 1
    low += lower * (input - low)
    high += upper * (input - high)
    return high - low
  }
  switch (voice) {
    case 'kick':
      return {
        bus: 'drums',
        seconds: film ? 0.71 : 0.46,
        sample(t) {
          const p =
            (film ? 44 : funk ? 57 : 49) * t + 2.04 * (1 - exp(-60 * t)) + 0.47 * (1 - exp(-770 * t))
          const body = sin(p) + 0.12 * sin(2.03 * p) * exp(-18 * t)
          const click = (soft ? 0.18 : 0.49) * hiss(0.15, 0.82) * exp(-670 * t)
          return tanh(2.45 * (body * (1 - exp(-1800 * t)) * exp(-(film ? 7.6 : 11.5) * t) + click))
        },
      }
    case 'snare':
      return {
        bus: 'drums',
        seconds: 0.38,
        sample(t) {
          const burst = (start: number, length: number) => (t < start ? 0 : exp((start - t) / length))
          const claps =
            burst(0, 0.005) + burst(0.008, 0.0045) + burst(0.016, 0.006) + burst(0.024, 0.031)
          const snap = hiss(0.11, soft ? 0.48 : 0.81) * (claps + 0.48 * exp(-17 * t))
          const shell = sin(199 * t + 0.79 * (1 - exp(-130 * t))) + 0.36 * sin(344 * t)
          return tanh(2.4 * snap + shell * (1 - exp(-1800 * t)) * exp(-27 * t))
        },
      }
    case 'tom':
      return {
        bus: 'drums',
        seconds: film ? 0.62 : 0.35,
        sample(t, p) {
          const bend = p + 2.4 * (1 - exp(-24 * t))
          const shell = sin(bend) + 0.34 * sin(1.58 * bend) + 0.52 * hiss(0.12, 0.7) * exp(-90 * t)
          return tanh(1.54 * shell) * (1 - exp(-830 * t)) * exp(-(film ? 9 : 16) * t)
        },
      }
    case 'rim':
      return {
        bus: 'drums',
        seconds: 0.13,
        sample: (t) =>
          (sin(866 * t) + 0.48 * sin(1264 * t) + hiss(0.11, 0.57)) * (1 - exp(-2400 * t)) * exp(-81 * t),
      }
    case 'rise':
      return {
        bus: 'drums',
        seconds: 120 / bpm,
        sample(t) {
          const x = (t * bpm) / 120
          return hiss(0.024 + 0.28 * x * x, 0.12 + 0.88 * x * x) * x * x * 2.2
        },
      }
    case 'hat':
    case 'open':
    case 'shaker':
    case 'crash': {
      const fall = { hat: 0.026, open: 0.093, shaker: 0.019, crash: 0.43 }[voice]
      return {
        bus: 'drums',
        seconds: fall * 6,
        sample(t) {
          const metal = 0.21 * (sin(6833 * t) + sin(9209 * t) + sin(11363 * t))
          const air = hiss(voice === 'crash' ? 0.31 : 0.53, 1) * 2.5
          const attack = voice === 'shaker' ? t * 90 : 1 - exp(-2200 * t)
          return tanh(1.5 * air + metal) * attack * exp(-t / fall)
        },
      }
    }
    case 'bass':
      return {
        bus: 'bass',
        release: 0.023,
        sample(t, p) {
          p -= 0.024 * exp(-67 * t)
          const attack = exp(-22 * t)
          const fundamental = sin(p + 0.077 * sin(2 * p) * attack)
          const color =
            0.37 * sin(2 * p) * exp(-4 * t) +
            0.25 * sin(3 * p) * exp(-6 * t) +
            (0.2 * sin(4 * p) + 0.15 * sin(5 * p) + 0.12 * sin(7 * p)) * exp(-12 * t)
          const pop = funk ? 0.21 * (sin(4.01 * p) + hiss(0.07, 0.51)) * attack : 0
          return (
            tanh(1.34 * (fundamental + (soft ? 0.54 : 1) * color + pop)) *
            (1 - exp(-400 * t)) *
            exp(-0.72 * t)
          )
        },
      }
    case 'keys':
      return {
        bus: 'chords',
        release: soft ? 0.18 : 0.094,
        sample(t, p) {
          if (soft) p += 0.083 * sin(1.2 * t) + 0.011 * sin(6.2 * t)
          const mod = (0.186 * exp(-14 * t) + 0.056 * exp(-2.4 * t)) * sin(2.001 * p)
          const tine = sin(p + mod) + 0.42 * sin(0.999 * p) + 0.23 * sin(2.002 * p) * exp(-4 * t)
          const hammer = (soft ? 0.09 : 0.18) * sin(6.985 * p) * exp(-31 * t)
          return tanh(0.85 * (tine + hammer)) * (1 - exp(-320 * t)) * exp(-(film ? 0.79 : 1.3) * t)
        },
      }
    case 'pluck':
      return {
        bus: film ? 'melody' : 'chords',
        release: film ? 0.114 : 0.028,
        sample(t, p) {
          // A pair of slightly detuned strings with a rapidly darkening attack.
          const brightness = exp(-(film ? 2.7 : 4.4) * t)
          let weight = brightness
          let tone = 0
          for (let k = 0; k < pick.length; k++) {
            const harmonic = p * (k + 1)
            tone += (sin(harmonic) + 0.57 * sin(1.0027 * harmonic)) * weight * pick[k]
            weight *= brightness
          }
          return tanh(0.82 * tone + 0.27 * hiss(0.15, 0.66) * exp(-84 * t)) * (1 - exp(-830 * t))
        },
      }
    case 'pad':
      return {
        bus: 'chords',
        release: film ? 0.42 : 0.24,
        sample(t, p) {
          const a = 0.9967 * p + 0.27 + 0.026 * sin(2.23 * t)
          const b = 1.0011 * p + 0.024 * sin(0.53 * t)
          const c = 1.0047 * p + 0.15 + 0.027 * sin(1.45 * t)
          const ensemble =
            sin(a) +
            sin(b) +
            sin(c) +
            0.37 * (sin(2 * a) + sin(2 * b) + sin(2 * c)) +
            0.18 * (sin(3 * a) + sin(3 * b) + sin(3 * c)) +
            0.12 * (sin(4 * b) + sin(5 * c))
          return ensemble * 0.44 * (1 - exp(-(film ? 6.9 : 13) * t))
        },
      }
    case 'bell':
      return {
        bus: 'melody',
        release: 0.14,
        sample(t, p) {
          const chime =
            sin(p + 0.21 * exp(-17 * t) * sin(2.001 * p)) + 0.29 * sin(2.006 * p) * exp(-3.6 * t)
          const strike = 0.39 * sin(4.02 * p) * exp(-6.4 * t) + 0.22 * sin(5.35 * p) * exp(-25 * t)
          return (chime + strike) * (1 - exp(-570 * t)) * exp(-(soft ? 2.6 : 4.2) * t)
        },
      }
    case 'lead':
      return {
        bus: 'melody',
        release: 0.065,
        sample(t, p) {
          p += 0.076 * sin(5.42 * t) * (1 - exp(-3.5 * t)) + 0.22 * exp(-32 * t)
          const tone =
            sin(p + 0.089 * sin(p) * exp(-5 * t)) +
            0.48 * sin(1.0037 * p + 0.097) +
            0.27 * sin(2 * p) +
            0.12 * sin(3 * p + 0.12) +
            0.09 * sin(4 * p)
          return tanh(tone * 0.86) * (1 - exp(-125 * t)) * (0.65 + 0.35 * exp(-4 * t))
        },
      }
    case 'horn':
      return {
        bus: 'melody',
        release: film ? 0.21 : 0.057,
        sample(t, p) {
          p += 0.104 * exp(-55 * t) + 0.036 * sin(5.16 * t)
          const opening = (1 - exp(-43 * t)) * (film ? 0.54 : exp(-3.6 * t))
          const harmonics =
            0.61 * sin(2 * p) +
            0.46 * sin(3 * p) +
            0.32 * sin(4 * p) +
            0.24 * sin(5 * p) +
            0.21 * sin(6 * p)
          const tone = sin(p) + 0.7 * sin(1.005 * p - 0.048) + 1.43 * opening * harmonics
          return tanh(0.67 * tone) * (1 - exp(-(film ? 14 : 89) * t))
        },
      }
  }
}

export type Part = Hit & {
  bus: Bus
  wave: Float32Array
  release: Float32Array
  end: number
}

/** Synthesize each distinct pitch only once, for its longest note in the score. */
export async function prepare(
  hits: Hit[],
  options: ScoreOptions,
  signal: AbortSignal,
  progress: (fraction: number) => void,
) {
  const noise = random(options.seed ^ 0x74e32a1)
  const groups = new Map<string, Hit[]>()
  for (const hit of hits) {
    const key = hit.voice + hit.note
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(hit)
  }
  const parts: Part[] = []
  let completed = 0
  let lastYield = performance.now()
  for (const group of groups.values()) {
    signal.throwIfAborted()
    const { voice, note } = group[0]
    const { bus, sample, seconds, release } = instrument(options, voice, noise)
    const tail = new Float32Array(Math.round((release ?? 0) * rate * 6))
    for (let i = 0; i < tail.length; i++) tail[i] = Math.exp((-6 * i) / tail.length)
    const longest = group.reduce((n, hit) => Math.max(n, hit.hold), 0)
    const size = seconds ? Math.round(seconds * rate) : longest + tail.length
    const wave = new Float32Array(size)
    const frequency = 440 * 2 ** ((note - 69) / 12)
    for (let i = 0; i < size; i++) {
      const t = i / rate
      wave[i] = sample(t, t * frequency) * Math.min(1, (size - i) / 256)
      if ((i & 16383) === 0 && performance.now() - lastYield > 9) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        signal.throwIfAborted()
        lastYield = performance.now()
      }
    }
    for (const hit of group) {
      const end = hit.start + (seconds ? size : hit.hold + tail.length)
      parts.push({ ...hit, bus, wave, release: tail, end })
    }
    progress(++completed / groups.size)
  }
  return parts.sort((a, b) => a.start - b.start)
}
