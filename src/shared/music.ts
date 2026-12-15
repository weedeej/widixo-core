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

function harmony(text: string, fallback: Mode) {
  const note =
    text.match(/\b([a-g])\s*(#|b|flat|sharp)?\s*(maj(?:or)?|min(?:or)?|m)\b/) ??
    text.match(/\b(?:key(?: of)?|in)\s+([a-g])\s*(#|b|flat|sharp)?(?=\s*(?:$|[,.;]))/)
  const hint = note?.[3] ?? text.match(/\b(major|minor)\b/)?.[1]
  let mode = fallback
  if (hint) mode = hint.startsWith('maj') ? 'major' : 'minor'
  else if (/\b(dark|melancholy|sad|moody|ominous|tense|dramatic|haunting|suspenseful)\b/.test(text))
    mode = 'minor'
  else if (/\b(happy|bright|cheerful|upbeat|joyful|sunny|uplifting|hopeful)\b/.test(text)) mode = 'major'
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
  intensity?: number
  key?: Key | 'auto'
  mode?: Mode | 'auto'
}) {
  const text = (input.prompt ?? '').toLowerCase().replaceAll('♯', '#').replaceAll('♭', 'b')
  const genres: [Style, RegExp][] = [
    ['lofi', /\b(lo[ -]?fi|chillhop|jazzy|study|coffeehouse)\b/],
    ['funk', /\b(funky?|groov[ye]|disco|soulful)\b/],
    ['cinematic', /\b(cinematic|orchestral|epic|soundtrack|strings|trailer|sweeping|ambient)\b/],
    ['electronic', /\b(electronic|edm|techno|dance|synthwave|house)\b/],
  ]
  const style = input.style ?? genres.find(([, match]) => match.test(text))?.[0] ?? 'electronic'
  const preset = presets[style]
  const soft = /\b(calm|soft|quiet|gentle|relaxing|mellow|peaceful|dreamy|chill|subtle|minimal)\b/.test(
    text,
  )
  const strong = /\b(energetic|upbeat|powerful|punchy|intense|driving|epic|high energy)\b/.test(text)
  const slow = /\b(slow|laid[ -]?back|downtempo)\b/.test(text)
  const fast = /\b(fast|brisk|uptempo|up-tempo)\b/.test(text)
  const stated = Number(text.match(/\b(\d{2,3})\s*(?:bpm|beats per minute)\b/)?.[1])
  let tempo: number = preset.bpm
  if (stated >= 60 && stated <= 180) tempo = stated
  else if (slow) tempo = 72
  else if (fast) tempo = 145
  else if (soft) tempo = Math.min(86, preset.bpm)
  else if (strong) tempo = Math.max(120, preset.bpm)
  const suggestion = harmony(text, preset.mode)
  const mode = input.mode && input.mode !== 'auto' ? input.mode : suggestion.mode
  return {
    style,
    mode,
    key: input.key && input.key !== 'auto' ? input.key : (suggestion.key ?? preset[mode]),
    bpm: input.bpm ?? tempo,
    intensity: input.intensity ?? (soft ? 0.35 : strong ? 0.9 : 0.7),
  }
}

export function scoreLength(cut: number) {
  return cut >= 2 && cut <= 300 ? cut : 30
}
