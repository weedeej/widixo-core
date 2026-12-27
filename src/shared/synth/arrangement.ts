import { keys, type styles } from '../music'

export type ScoreOptions = {
  style: (typeof styles)[number]
  duration: number
  bpm: number
  meter?: number
  key: (typeof keys)[number]
  mode: 'major' | 'minor'
  intensity: number
  seed: number
}

export const rate = 48000
export type Voice =
  | 'kick'
  | 'snare'
  | 'hat'
  | 'open'
  | 'shaker'
  | 'tom'
  | 'rim'
  | 'crash'
  | 'rise'
  | 'bass'
  | 'keys'
  | 'pluck'
  | 'pad'
  | 'bell'
  | 'lead'
  | 'horn'

export interface Hit {
  voice: Voice
  note: number
  start: number
  hold: number
  gain: number
  pan: number
}

// Independent streams for composition and synthesis keep timing and pitches stable
// when a voice changes its noise envelope, or the renderer changes its block size.
export function random(seed: number) {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let x = Math.imul(state ^ (state >>> 15), 1 | state)
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

// Scale degrees are zero-based. Each row is one four-bar phrase.
const changes = {
  major: [
    [3, 4, 2, 5],
    [0, 4, 5, 3],
    [1, 4, 0, 5],
    [5, 3, 0, 4],
    [3, 2, 1, 4],
  ],
  minor: [
    [5, 6, 2, 0],
    [0, 5, 2, 6],
    [3, 6, 2, 5],
    [0, 6, 5, 4],
    [3, 4, 5, 6],
  ],
}

// Entries are onset, pitch and length in sixteenths. The bass takes chord
// intervals, while the melody uses scale steps to keep its contour across modes.
type Line = [number, number, number][]
const grooves: Record<ScoreOptions['style'], Line[]> = {
  electronic: [
    [
      [0, 0, 3],
      [3, 12, 1],
      [6, 0, 2],
      [8, 7, 1],
      [10, 12, 2],
      [13, 0, 2],
    ],
    [
      [0, 0, 2],
      [2, 0, 1],
      [5, 7, 2],
      [7, 12, 1],
      [9, 0, 2],
      [12, 12, 1],
      [14, 7, 1],
    ],
  ],
  funk: [
    [
      [0, 0, 2],
      [2, 12, 1],
      [5, 0, 2],
      [7, 12, 1],
      [10, 0, 1],
      [12, 7, 1],
      [14, 12, 1],
    ],
    [
      [0, 0, 3],
      [4, 7, 1],
      [6, 12, 1],
      [7, 0, 2],
      [10, 12, 1],
      [12, 7, 2],
    ],
  ],
  cinematic: [
    [
      [0, 0, 6],
      [6, 7, 2],
      [8, 12, 4],
      [12, 7, 4],
    ],
    [
      [0, 0, 8],
      [8, 7, 3],
      [11, 12, 5],
    ],
  ],
  lofi: [
    [
      [0, 0, 5],
      [7, 7, 2],
      [10, 12, 2],
      [13, 0, 2],
    ],
    [
      [0, 0, 4],
      [6, 7, 2],
      [8, 0, 3],
      [12, 12, 2],
    ],
  ],
}
const hooks: Line[] = [
  [
    [0, 2, 2],
    [3, 0, 1],
    [4, -2, 2],
    [7, 0, 1],
    [9, 2, 2],
    [12, 4, 3],
  ],
  [
    [2, 1, 3],
    [6, -1, 1],
    [8, -2, 2],
    [11, -3, 3],
  ],
  [
    [0, -1, 1],
    [2, 1, 2],
    [5, 2, 4],
    [10, 1, 1],
    [12, -1, 2],
  ],
  [
    [1, 0, 3],
    [6, -2, 2],
    [9, -3, 1],
    [11, -2, 4],
  ],
  [
    [0, 2, 2],
    [3, 3, 1],
    [4, 5, 4],
    [9, 4, 1],
    [11, 3, 2],
    [14, 2, 2],
  ],
  [
    [0, 1, 3],
    [4, -1, 1],
    [6, -2, 1],
    [8, -3, 2],
    [11, -1, 2],
    [14, 1, 1],
  ],
  [
    [2, -2, 2],
    [5, 0, 3],
    [10, 1, 1],
    [12, 2, 2],
  ],
  [
    [0, 1, 6],
    [10, -1, 1],
    [11, -2, 1],
    [12, -3, 2],
  ],
]

const inOctave = (midi: number, low: number) => low + ((((midi - low) % 12) + 12) % 12)

export function arrange({ bpm, meter = 4, style, duration, intensity, mode, key, seed }: ScoreOptions) {
  const rng = random(seed)
  const beat = 60 / bpm
  const step = beat / 4
  const funk = style === 'funk'
  const mellow = style === 'lofi'
  const film = style === 'cinematic'
  const swing = step * (mellow ? 0.26 : funk ? 0.13 : film ? 0 : 0.07)
  const tonic = keys.indexOf(key)
  const scale = mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10]
  const degree = (i: number) => tonic + 12 * Math.floor(i / 7) + scale[((i % 7) + 7) % 7]
  const center = inOctave(tonic, 66) - tonic
  const theme = Math.floor(rng() * 4)
  const variation = (theme + 1 + Math.floor(rng() * 3)) % 4
  const hook = Math.floor(rng() * 4) * 2
  const lift = Math.floor(rng() * 3) - 1
  const hits: Hit[] = []
  // Resolve on a strong beat with at least a beat for the tail, even for a
  // fractional last bar. Very short cues get a two-chord sting.
  const beats = duration / beat
  const last = Math.max(1, Math.floor(beats - 0.95))
  const cadence = meter === 4 && beats >= 5 ? Math.floor((beats - 1) / 2) * 2 : last
  const bars = Math.ceil(cadence / meter)

  for (let bar = 0; bar <= bars; bar++) {
    const final = bar === bars
    const i = bar % 4
    const phrase = Math.floor(bar / 4)
    const chorus =
      bar < Math.min(4, Math.ceil(bars / 3)) ||
      bar >= bars - Math.min(4, Math.ceil(bars / 3)) ||
      phrase % 6 === 4
    const bridge = !chorus && phrase % 6 === 2
    const build = !chorus && (phrase % 6 === 3 || bar >= bars - 8)
    const fill = !final && (i === 3 || bar === bars - 1)
    const energy =
      (0.28 + 0.72 * intensity) * (chorus ? 1 : bridge ? 0.42 : build ? 0.56 + 0.12 * i : 0.72)
    const phraseIndex = chorus ? theme : build ? 4 : variation
    const root = final ? 0 : changes[mode][phraseIndex][i]
    const bass = inOctave(degree(root), 29)
    const chord = (film || final ? [0, 2, 4, 8] : [0, 2, 4, 6]).map((n) => degree(root + n))
    // Avoid minor ninths in the long sustained voicings.
    if (chord[3] - chord[0] === 13) chord[3] = degree(root + 6)
    if (mellow && !final && degree(root + 8) - chord[0] === 14) chord.push(degree(root + 8))
    const keyboard = chord.map((n) => inOctave(n, 50)).sort((a, b) => a - b)
    // Open up low-register seconds so extensions can ring above the triad.
    for (let j = keyboard.length - 1; j > 0; j--) {
      if (keyboard[j] - keyboard[j - 1] <= 2 && keyboard[j] < 59) keyboard[j] += 12
    }
    keyboard.sort((a, b) => a - b)
    const upper = chord.map((n) => inOctave(n, 59)).sort((a, b) => a - b)
    const at = (final ? cadence : bar * meter) * beat
    const count = final ? (duration - at) / step : Math.min(meter, cadence - bar * meter) * 4
    // Repeat the existing sixteen-step motifs across longer bars. The bar
    // boundary resets each motif, with play clipping any unfinished notes.
    function* motif(pattern: number[][]) {
      for (let offset = 0; offset < count; offset += 16) {
        for (const [s, ...rest] of pattern) yield [offset + s, ...rest]
      }
    }
    function play(voice: Voice, s: number, gain: number, pan = 0, note = 0, length = 0, delay = 0) {
      if (s >= count) return
      const time = at + s * step + (s % 2 === 1 ? swing : 0) + delay
      hits.push({
        voice,
        note,
        start: Math.round(time * rate),
        gain,
        pan,
        hold: Math.round(Math.min(count - s, length) * step * rate),
      })
    }
    function strum(
      voice: Voice,
      notes: number[],
      s: number,
      length: number,
      gain: number,
      width: number,
    ) {
      notes.forEach((note, j) => {
        const delay = (s % 2 ? notes.length - 1 - j : j) * (funk ? 0.003 : 0.005)
        play(
          voice,
          s,
          gain * (0.89 + rng() * 0.18),
          width * ((2 * j) / (notes.length - 1) - 1),
          note,
          length,
          delay,
        )
      })
    }
    const pulse = (0.59 + 0.37 * energy) * (mellow ? 0.88 : 1)
    const downbeat = !final || cadence % meter === 0
    play('kick', 0, downbeat ? pulse : pulse * 0.75)
    if (downbeat && (i === 0 || final)) play('crash', 0, (mellow ? 0.041 : 0.105) * energy, -0.38)
    if (final) {
      // A fractional tail may cross one more bar line after the tonic lands.
      const nextBar = meter - (cadence % meter)
      play('kick', nextBar * 4, pulse)
      play('bass', 0, 0.34, 0, bass, count * 0.6)
      strum('keys', keyboard, 0, count * 0.58, 0.137, 0.64)
      strum('pad', upper, 0, count * 0.52, film ? 0.095 : 0.057, 0.85)
      play('bell', 0, 0.18, 0.16, center + tonic, count * 0.54)
      if (count >= 10) play('bell', 2, 0.073, -0.5, center + tonic + 12, 4)
      break
    }

    // Keep all quarter-note attacks on the sample grid. Swing only subdivisions.
    for (let s = 4; s < count; s += 4) {
      const backbeat = s % 8 !== 0
      play('kick', s, pulse * (backbeat && style !== 'electronic' ? 0.53 : 0.75))
      if (backbeat && !film) {
        play(bridge ? 'rim' : 'snare', s, 0.19 + energy * 0.12, -0.08, 0, 0, mellow ? 0.014 : 0.005)
        if (chorus && !mellow) play('snare', s, 0.081 * energy, 0.63, 0, 0, 0.018)
      } else if (film) play('tom', s, 0.16 * energy, backbeat ? -0.29 : 0.27, backbeat ? 45 : 38)
    }
    if (funk || mellow) play('kick', i % 2 ? 10 : 7, pulse * 0.36)
    for (let s = 0; s < count; s++) {
      if (s % 4 === 2 && !film) {
        play(
          energy > 0.6 && s === meter * 4 - 2 ? 'open' : 'hat',
          s,
          0.059 + energy * 0.09,
          -0.3,
          0,
          0,
          rng() * 0.004,
        )
      }
      if (energy > 0.42 && !film && (s % 2 || funk)) {
        play(
          'shaker',
          s,
          energy * (s % 4 === 2 ? 0.08 : 0.045),
          s % 2 ? 0.51 : -0.43,
          0,
          0,
          rng() * 0.002,
        )
      }
    }
    if (fill && count >= 8) {
      if (!mellow) play('rise', count - 8, 0.14 * energy, 0.46, 0, 8)
      for (let j = 0; j < 3; j++) {
        play(
          mellow ? 'rim' : 'tom',
          count - 3 + j,
          (0.09 + j * 0.038) * energy,
          -0.52 + j * 0.48,
          [51, 46, 41][j],
        )
      }
    }

    const low: Line =
      bridge || energy < 0.38
        ? [
            [0, 0, 7],
            [8, 7, 3],
            [12, 12, 2],
          ]
        : grooves[style][i % 2]
    for (const [s, interval, length] of motif(low)) {
      play(
        'bass',
        s,
        (interval === 12 ? 0.245 : 0.315) * (funk ? 1.17 : 1),
        0,
        bass + interval,
        length * 0.89,
      )
    }
    if (funk && i % 2 && !fill)
      play('bass', count - 1, 0.23, 0, inOctave(degree(changes[mode][phraseIndex][i + 1]), 29) - 1, 0.84)
    if (!funk || bridge) strum('pad', upper, 0, count - 1, film ? 0.098 : 0.038, 0.86)
    const comp =
      film || bridge
        ? [[0, 12]]
        : mellow
          ? [
              [0, 6],
              [7, 3],
              [12, 2],
            ]
          : i % 2
            ? [
                [0, 2.6],
                [5, 2],
                [9, 1.5],
                [14, 1.3],
              ]
            : [
                [0, 3],
                [6, 1.8],
                [10, 3.2],
              ]
    for (const [s, len] of motif(comp)) {
      strum('keys', keyboard, s, len, (s === 0 ? 0.121 : 0.089) * (mellow ? 1.15 : 1), 0.58)
    }
    if (funk || (style === 'electronic' && energy > 0.55)) {
      const plucks = i % 2 ? [2, 6, 10, 13, 15] : [2, 5, 7, 11, 14]
      for (const [s] of motif(plucks.map((s) => [s]))) {
        strum(
          'pluck',
          upper,
          s,
          s % 2 ? 0.42 : 0.91,
          (s % 2 ? 0.054 : 0.084) * (funk ? 1.24 : 0.83),
          0.71,
        )
      }
      if (funk && chorus) strum('horn', upper, i % 2 ? 6 : 10, 1.52, 0.074 * energy, 0.48)
    }
    if (film || build) {
      const pattern = [0, 2, 1, 3, 2, 1, 0, 2]
      for (let j = 0; j * 2 < count; j++) {
        const n = pattern[j % pattern.length]
        if (energy > 0.44 || j % 2 === 0) {
          play(
            film ? 'pluck' : 'bell',
            j * 2,
            0.086 + 0.05 * energy,
            Math.sin(j * 1.3) * 0.61,
            upper[n] + (j >= 4 ? 12 : 0),
            1.3,
          )
        }
      }
    }

    // Preserve the hook's shape but anchor accented notes in the current harmony.
    const line: Line = film
      ? [
          [0, i % 2 ? 1 : 2, 7],
          [8, i % 2 ? 0 : 4, 6],
        ]
      : hooks[(hook + i + (chorus ? 0 : 4)) % hooks.length]
    for (const [s, d, length] of motif(line)) {
      if ((bridge || mellow || energy < 0.38) && length === 1) continue
      if (fill && s >= count - 3) continue
      const target = center + degree(d + lift)
      const pitch =
        s % 4 && length < 3
          ? target
          : chord
              .map((n) => inOctave(n, target - 6))
              .reduce((a, b) => (Math.abs(target - a) <= Math.abs(target - b) ? a : b))
      const gain = (0.115 + 0.046 * energy) * (0.93 + rng() * 0.12)
      if (!mellow && !build)
        play(funk || film ? 'horn' : 'lead', s, gain, -0.09, pitch, length * 0.91, 0.003)
      if (!film) play('bell', s, gain * (mellow || build ? 0.95 : 0.55), 0.26, pitch, length * 0.85)
      if (film || (chorus && energy > 0.75)) play('pad', s, 0.048, 0.4, pitch - 12, length * 0.84)
    }
  }
  return hits.sort((a, b) => a.start - b.start)
}
