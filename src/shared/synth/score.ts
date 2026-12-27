import { z } from 'zod'
import type { Media, Music } from '../model'
import { keys, styles, scoreLength, presets, musicSettings, musicPromptLimit } from '../music'
import type { ScoreOptions } from './arrangement'

export const scoreSchema = z.strictObject({
  prompt: z.string().trim().max(musicPromptLimit).optional(),
  style: z.enum(styles).optional(),
  duration: z.number().min(2).optional(),
  meter: z.number().int().positive().optional(),
  bpm: z.number().int().min(60).max(180).optional(),
  key: z.enum([...keys, 'auto']).optional(),
  mode: z.enum(['major', 'minor', 'auto']).optional(),
  intensity: z.number().min(0).max(1).optional(),
  seed: z.number().int().min(0).max(2147483647).optional(),
})

export function scoreOptions(args: z.infer<typeof scoreSchema>, timelineDuration: number): ScoreOptions {
  return {
    ...musicSettings(args),
    duration: args.duration ?? scoreLength(timelineDuration),
    seed: args.seed ?? crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff,
  }
}

export function finishScore(media: Media, options: ScoreOptions, analysis: Music) {
  const { style, bpm, meter = 4, duration, seed, key, mode, intensity } = options
  // Keep measured energy and transients but use the composer's exact beat grid.
  const beats: number[] = []
  for (let i = 0; (i * 60) / bpm < duration; i++) beats.push((i * 60) / bpm)
  const downbeats = beats.filter((_, i) => i % meter === 0)
  media.music = { ...analysis, analysis: 'composer', bpm, meter, beats, downbeats, confidence: 1 }
  media.name = `${presets[style].name} · ${bpm} BPM · ${seed}.wav`
  media.context = `Widixo instrumental · ${style} · ${duration}s · ${bpm} BPM · ${meter} beats/bar · ${key} ${mode} · intensity ${intensity} · seed ${seed}`
  return { beats, downbeats }
}
