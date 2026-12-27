import type { Music } from '../model'
import { sampleRate } from './audio'

const windowsPerSecond = 4
const windowSize = sampleRate / windowsPerSecond
const hann = Float32Array.from(
  { length: windowSize },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / windowSize),
)
// Goertzel coefficients at each semitone from C3 through B5.
const notes = Float64Array.from({ length: 36 }, (_, i) => {
  const frequency = 440 * 2 ** ((i - 21) / 12)
  return 2 * Math.cos((2 * Math.PI * frequency) / sampleRate)
})

interface Phrase {
  start: number
  end: number
  energy: number
  melody: Float32Array
}

function similarity(a: Phrase, b: Phrase) {
  let dot = 0
  for (let i = 0; i < a.melody.length; i++) dot += a.melody[i] * b.melody[i]
  return dot / 16
}

/** Compare the order of pitch classes over four bars, independently of loudness.
 * A repeat needs a musically distinct intervening passage to suggest its role. */
function classify(phrases: Phrase[]) {
  const scores = new Float64Array(phrases.length)
  const labels = Array<string>(phrases.length).fill('')
  for (let i = 0; i < phrases.length; i++) {
    const phrase = phrases[i]
    // Limit comparisons to a three-minute neighborhood even in long recordings.
    for (let j = i + 2; j < phrases.length; j++) {
      const repeat = phrases[j]
      if (repeat.start - phrase.start > 180) break
      const match = similarity(phrase, repeat)
      if (match < 0.74) continue
      const low = Math.min(phrase.energy, repeat.energy)
      const high = Math.max(phrase.energy, repeat.energy)
      for (let k = i + 1; k < j; k++) {
        const other = phrases[k]
        const contrast = Math.max(low / other.energy, other.energy / high)
        if (contrast < 1.18 || similarity(phrase, other) > 0.5 || similarity(repeat, other) > 0.5)
          continue
        const strength = match * Math.min(1, contrast - 1)
        for (const index of [i, j]) {
          if (strength <= scores[index]) continue
          scores[index] = strength
          labels[index] = low > other.energy ? 'chorus candidate' : 'verse candidate'
        }
      }
    }
  }
  return {
    score: scores.reduce((sum, score) => sum + score, 0),
    sections: phrases.flatMap(({ start, end }, i) =>
      labels[i] ? [{ start, end, label: labels[i] }] : [],
    ),
  }
}

export class PitchTrack {
  private window = new Float32Array(windowSize)
  private frames: { chroma: Float32Array; power: number }[] = []
  private power = 0

  add(value: number, index: number) {
    const i = index % windowSize
    this.window[i] = value * hann[i]
    this.power += value * value
    if (i !== windowSize - 1) return
    const chroma = new Float32Array(12)
    notes.forEach((coefficient, n) => {
      let last = 0
      let previous = 0
      for (let j = 0; j < windowSize; j++) {
        const next = this.window[j] + coefficient * last - previous
        previous = last
        last = next
      }
      chroma[n % 12] += Math.sqrt(Math.max(0, last ** 2 + previous ** 2 - coefficient * last * previous))
    })
    this.frames.push({ chroma, power: this.power })
    this.power = 0
  }

  private phrase(start: number, end: number): Phrase | undefined {
    // Resample each phrase to a common resolution independent of beats per bar.
    const melody = new Float32Array(16 * 12)
    const meanPitch = new Float32Array(12)
    let power = 0
    const boundary = (beat: number) =>
      Math.round((start + ((end - start) * beat) / 16) * windowsPerSecond)
    for (let beat = 0; beat < 16; beat++) {
      const vector = melody.subarray(beat * 12, (beat + 1) * 12)
      for (let i = boundary(beat); i < Math.min(this.frames.length, boundary(beat + 1)); i++) {
        const frame = this.frames[i]
        power += frame.power
        for (let k = 0; k < 12; k++) vector[k] += frame.chroma[k]
      }
      // Remove the broadband floor before comparing a beat with a louder reprise.
      const mean = vector.reduce((sum, value) => sum + value, 0) / 12
      for (let k = 0; k < 12; k++) vector[k] -= mean
      const length = Math.hypot(...vector) || 1
      for (let k = 0; k < 12; k++) {
        vector[k] /= length
        meanPitch[k] += vector[k] / 16
      }
    }
    // Unit vectors pointing in one direction indicate a sustained tone or drone.
    if (Math.hypot(...meanPitch) > 0.9) return
    const energy = Math.sqrt(power / ((end - start) * sampleRate))
    return { start, end, melody, energy }
  }

  candidates({ downbeats, confidence }: Pick<Music, 'downbeats' | 'confidence'>, duration: number) {
    let best = { score: 0, sections: [] as Music['sections'] }
    if (confidence < 0.55 || downbeats.length < 12) return best.sections
    // Try all four bar alignments so a short intro need not be part of a verse.
    for (let offset = 0; offset < 4; offset++) {
      const phrases: Phrase[] = []
      for (let i = offset; i + 3 < downbeats.length; i += 4) {
        const start = downbeats[i]
        const end = downbeats[i + 4] ?? duration
        // Match the local bar duration, even after a tempo or meter change.
        const bar = (end - start) / 4
        if (
          downbeats
            .slice(i, i + 4)
            .some((time, j) => Math.abs((downbeats[i + j + 1] ?? end) - time - bar) > bar * 0.12)
        )
          continue
        const phrase = this.phrase(start, end)
        if (phrase && phrase.energy > 0.001) phrases.push(phrase)
      }
      const result = classify(phrases)
      if (result.score > best.score) best = result
    }
    return best.sections
  }
}
