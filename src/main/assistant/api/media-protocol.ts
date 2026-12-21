import type { Provider } from '../../../shared/bridge'
import { z } from 'zod'

export interface MediaConnection {
  provider: Provider
  vision: boolean
  audio: boolean
  connectionId: string
}

const dimensions = { width: z.int().positive(), height: z.int().positive() }
const seconds = z.number().nonnegative()
const metadata = z.strictObject({
  duration_seconds: z.number().positive(),
  ...dimensions,
  source_fps: z.number().positive().optional(),
  has_audio: z.boolean(),
})

export const videoReadCall = z.object({
  type: z.literal('video_read_call'),
  execution: z.literal('client'),
  call_id: z.string().min(1),
  video_id: z.string().min(1),
  start_seconds: seconds,
  end_seconds: z.number().positive(),
  modalities: z.array(z.enum(['frames', 'audio'])).min(1),
  frames: z
    .object({
      fps: z.number().positive(),
      crop: z.object({ x: z.int().nonnegative(), y: z.int().nonnegative(), ...dimensions }).nullish(),
      size: z.object(dimensions).nullish(),
    })
    .nullish(),
  compression: z.number().nullish(),
})

const audioClip = z.string().regex(/^data:audio\/wav;base64,UklGR[A-Za-z0-9+/]+=*$/)
const frame = z.strictObject({
  timestamp_seconds: seconds,
  image_url: z.string().regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/),
})
const readOutput = z.strictObject({
  type: z.literal('video_read_call_output'),
  execution: z.literal('client'),
  status: z.literal('completed'),
  call_id: z.string().min(1),
  output: z.union([
    z.string().min(1),
    z.strictObject({
      frames: z.array(frame).min(1).optional(),
      audio: z.strictObject({ start_seconds: seconds, audio_url: audioClip }).optional(),
    }),
  ]),
})
const route = { connectionId: z.uuid(), model: z.string().min(1) }
const start = { ...route, prompt: z.string().trim().min(1) }
export const mediaRequest = z.discriminatedUnion('kind', [
  z.strictObject({ ...start, kind: z.literal('video'), metadata }),
  z.strictObject({
    ...route,
    kind: z.literal('continue'),
    id: z.uuid(),
    outputs: z.array(readOutput).min(1),
  }),
  z.strictObject({
    ...start,
    kind: z.literal('audio'),
    audio: audioClip,
    frames: z.array(frame).min(1).optional(),
  }),
  z.strictObject({
    ...start,
    kind: z.literal('sample'),
    video: z.string().regex(/^data:video\/mp4;base64,[A-Za-z0-9+/]+=*$/),
  }),
])
export type VideoReadCall = z.infer<typeof videoReadCall>
export type VideoReadOutput = z.infer<typeof readOutput>
export type MediaRequest = z.infer<typeof mediaRequest>
export type MediaResponse = {
  usage?: {
    prompt_tokens: number
    completion_tokens: number
    prompt_tokens_details: { cached_tokens: number }
  }
} & (
  | { state: 'read'; calls: VideoReadCall[]; id: string; remainingBytes: number }
  | { state: 'done'; text: string; sampled: boolean }
  | { state: 'unsupported'; provider: Provider }
)
