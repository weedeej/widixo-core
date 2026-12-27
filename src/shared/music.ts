export const keys = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const
export const styles = ['electronic', 'lofi', 'cinematic', 'funk'] as const
export const presets = {
  electronic: { name: 'Electronic', bpm: 120, major: 'C', minor: 'A', mode: 'major' },
  lofi: { name: 'Lo-fi', bpm: 82, major: 'F', minor: 'D', mode: 'minor' },
  cinematic: { name: 'Cinematic', bpm: 90, major: 'D', minor: 'B', mode: 'minor' },
  funk: { name: 'Funk', bpm: 110, major: 'G', minor: 'E', mode: 'major' },
} as const

export const musicPromptLimit = 500
type Style = (typeof styles)[number]
type Key = (typeof keys)[number]
type Mode = 'major' | 'minor'

type Cue = { style?: Style; weight?: number; pace?: number; energy?: number; mood?: number }

// Genre names carry more weight than individual instruments. A phrase can
// contribute to several dimensions without forcing a particular preset.
const cues = new Map<string, Cue>()
function describe(phrases: string, cue: Cue) {
  for (const phrase of phrases.split('|')) cues.set(phrase, cue)
}
describe('lofi|lo fi|chillhop|hip hop|jazz', { style: 'lofi', weight: 3 })
describe('funk|funky|disco|soul', { style: 'funk', weight: 3 })
describe('cinematic|orchestral|orchestra|soundtrack|film score|ambient', {
  style: 'cinematic',
  weight: 3,
})
describe('electronic|edm|techno|dance|synthwave|house', { style: 'electronic', weight: 3 })
describe('jazzy|study|coffeehouse|vinyl|rhodes|piano', { style: 'lofi' })
describe('groove|groovy|soulful|slap bass|bass guitar|wah wah|horns', { style: 'funk' })
describe('strings|violin|violins|cello|trailer|sweeping|brass', { style: 'cinematic' })
describe('synth|synths|synthesizer|drum machine|arpeggiator', { style: 'electronic' })
describe('slow|slowly|slower|slow down|laid back|laidback|downtempo|unhurried|leisurely', { pace: -1 })
describe('fast|faster|quick|quickly|quicker|brisk|uptempo|up tempo|rapid|speed up', { pace: 1 })
describe('racing|frantic|breakneck', { pace: 1.5, energy: 0.6 })
describe('calm|relaxing|relaxed|peaceful|dreamy|chill|mellow|low energy', { energy: -1, pace: -0.3 })
describe('soft|softer|quiet|quieter|gentle|subtle|minimal|sparse|restrained', { energy: -1 })
describe('energetic|driving|high energy|lively', { energy: 1, pace: 0.3 })
describe('powerful|punchy|intense|heavy|bold', { energy: 1 })
describe('more energy|more intensity|high intensity', { energy: 1 })
describe('less energy|less intensity|low intensity', { energy: -1 })
describe('epic', { style: 'cinematic', energy: 1 })
describe('upbeat', { energy: 1, mood: 1 })
describe(
  'dark|darker|melancholy|melancholic|sad|moody|ominous|tense|dramatic|haunting|suspenseful|somber',
  { mood: -1 },
)
describe('happy|bright|brighter|cheerful|joyful|sunny|uplifting|hopeful|playful', { mood: 1 })

function interpret(text: string) {
  const votes = { electronic: 0, lofi: 0, cinematic: 0, funk: 0 }
  let pace = 0,
    energy = 0,
    mood = 0
  let degree = 1,
    negative = false
  const words =
    text
      .replace(/\b(?:instead of|rather than)\b/g, 'without')
      .replace(/\ba (?:little|bit)\b/g, 'slightly')
      .match(/[a-z]+|[,.;!?\n]/g) ?? []
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    const pair = cues.get(word + ' ' + words[i + 1])
    if (/^(but|yet|instead|with|and|then|[,.;!?\n])$/.test(word)) {
      degree = 1
      negative = false
    } else if (!pair && /^(not|no|without|avoid|never|less)$/.test(word)) {
      negative = true
    } else if (/^(slightly|somewhat|mildly|barely|subtly)$/.test(word)) {
      degree *= 0.5
    } else if (!pair && /^(very|really|much|more|extremely|super|too)$/.test(word)) {
      degree *= negative ? 0.5 : 1.5
    } else {
      const cue = pair ?? cues.get(word)
      if (!cue) continue
      if (pair) i++
      const amount = negative ? -degree : degree
      if (cue.style) votes[cue.style] += amount * (cue.weight ?? 1)
      pace += amount * (cue.pace ?? 0)
      energy += amount * (cue.energy ?? 0)
      mood += amount * (cue.mood ?? 0)
      degree = 1
      negative = false
    }
  }
  const style = styles.reduce((best, next) => (votes[next] > votes[best] ? next : best))
  return { style, pace, energy, mood }
}

function statedIntensity(text: string) {
  const match =
    text.match(/\b(?:intensity|energy)\s*(?:of|at|:|=)?\s*(\d*\.?\d+)\s*(%)?/) ??
    text.match(/\b(\d*\.?\d+)\s*(%)\s*(?:intensity|energy)\b/)
  if (!match) return
  const value = Number(match[1]) / (match[2] ? 100 : 1)
  if (value <= 1) return value
}

function harmony(text: string, fallback: Mode) {
  const note =
    text.match(/\b([a-g])\s*(#|b|flat|sharp)?\s*(maj(?:or)?|min(?:or)?|m)\b/) ??
    text.match(
      /\b(?:key(?: of)?|in)\s+([a-g])\s*(#|b|flat|sharp)?(?=\s*(?:$|[,.;]|\bat\b|\btempo\b|\b\d+\s*bpm\b))/,
    )
  const hint = note?.[3] ?? text.match(/\b(major|minor)\b/)?.[1]
  let mode = fallback
  if (hint) mode = hint.startsWith('maj') ? 'major' : 'minor'
  if (!note) return { mode }
  const base = keys.indexOf(note[1].toUpperCase() as Key)
  const shift = !note[2] ? 0 : /^(#|sharp)$/i.test(note[2]) ? 1 : -1
  return { key: keys[(base + shift + keys.length) % keys.length], mode }
}

// The editor previews the same local interpretation as the assistant tool.
// Manual controls always win, including zero intensity.
export function musicSettings(input: {
  prompt?: string
  style?: Style
  bpm?: number
  meter?: number
  intensity?: number
  key?: Key | 'auto'
  mode?: Mode | 'auto'
}) {
  const text = (input.prompt ?? '').toLowerCase().replaceAll('♯', '#').replaceAll('♭', 'b')
  const direction = interpret(text)
  const style = input.style ?? direction.style
  const preset = presets[style]
  const stated = Number(
    text.match(/(?<![\d.])(\d{2,3})\s*(?:bpm|beats (?:per|a) minute)\b/)?.[1] ??
      text.match(/\b(?:tempo|bpm)\s*(?:of|at|:|=)?\s*(\d{2,3})\b(?!\.\d)/)?.[1],
  )
  const beats = Number(text.match(/\b(\d+)\s*(?:\/\s*[1-9]\d*|beats? (?:per|in a) bar)\b/)?.[1])
  const meter = Number.isSafeInteger(beats) && beats > 0 ? beats : /\bwaltz\b/.test(text) ? 3 : 4
  // Pace has a stronger effect on tempo than dynamics. Scale toward the
  // available headroom so even slow presets can respond to quieter wording.
  const level = statedIntensity(text)
  const energy = direction.energy
  const drive = Math.tanh(direction.pace * 0.65 + energy * 0.2)
  const tempo =
    stated >= 60 && stated <= 180
      ? stated
      : Math.round(preset.bpm + drive * (drive > 0 ? 180 - preset.bpm : preset.bpm - 60))
  const intensity = Math.min(1, Math.max(0, 0.7 + energy * (energy > 0 ? 0.2 : 0.35)))
  const suggestion = harmony(
    text,
    direction.mood === 0 ? preset.mode : direction.mood > 0 ? 'major' : 'minor',
  )
  const mode = input.mode && input.mode !== 'auto' ? input.mode : suggestion.mode
  return {
    style,
    mode,
    key: input.key && input.key !== 'auto' ? input.key : (suggestion.key ?? preset[mode]),
    bpm: input.bpm ?? tempo,
    meter: input.meter ?? meter,
    intensity: input.intensity ?? level ?? Math.round(intensity * 100) / 100,
  }
}

export function scoreLength(cut: number) {
  return Number.isFinite(cut) && cut >= 2 ? cut : 30
}
