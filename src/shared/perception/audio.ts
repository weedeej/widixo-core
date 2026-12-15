import type { Media } from '../model'

export const sampleRate = 8000
export const round = (value: number) => Math.round(value * 1000) / 1000

export type DecodeAudio = (
  media: Media,
  sample: (value: number, index: number) => void,
  signal?: AbortSignal,
) => Promise<void>
