import type { Provider } from '../../../shared/bridge'
import { z } from 'zod'
import { requestBytes } from './model-context'

export interface MediaConnection {
  provider: Provider
  vision: boolean
  audio: boolean
  originals?: boolean
  /** Exposed by the broker only when the selected route can host source files. */
  hostedVideoBytes?: number
  hostedAudio?: boolean
  inlineVideoBytes?: number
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

// The provider Files API accepts 512 MB. Audio has a separate limit.
// https://developers.openai.com/api/reference/resources/files/methods/create/
// https://developers.openai.com/api/docs/guides/audio-understanding
export const originalBytes = { video: 512_000_000, audio: 100 * 1024 ** 2 }
// Preserve the inline video budget after base64 expansion.
export const directVideoBytes = Math.floor((requestBytes * 3) / 4)
export const originalAudioSeconds = 20 * 60
export const originalTypes = {
  video: ['video/mp4', 'video/webm'],
  audio: ['audio/wav', 'audio/mpeg', 'audio/mp4', 'audio/webm', 'audio/ogg'],
} as const

// A container may have other tracks even when the editor detected no sound
// or no picture. Only unambiguously audio-only formats may omit visual consent.
export function allowsOriginal(
  permissions: Pick<MediaConnection, 'vision' | 'audio' | 'originals'>,
  mime: string,
) {
  return (
    permissions.originals === true &&
    permissions.audio &&
    (mime === 'audio/wav' ||
      mime === 'audio/mpeg' ||
      (permissions.vision &&
        [...originalTypes.video, ...originalTypes.audio].some((type) => type === mime)))
  )
}

const interval = { start: seconds, end: z.number().positive() }
const original = {
  ...route,
  ...interval,
  providerId: z.union([z.uuid(), z.literal('legacy')]),
  duration: z.number().positive(),
  hasAudio: z.boolean(),
}
export const originalRequest = z
  .discriminatedUnion('kind', [
    z.strictObject({
      ...original,
      kind: z.literal('video'),
      mime: z.enum(originalTypes.video),
      mode: z.literal('inline').optional(),
    }),
    z.strictObject({
      ...original,
      kind: z.literal('audio'),
      mime: z.enum(originalTypes.audio),
      hasAudio: z.literal(true),
      duration: original.duration.max(originalAudioSeconds),
    }),
  ])
  .refine(({ start, end, duration }) => start < end && end <= duration)
export type OriginalRequest = z.infer<typeof originalRequest>

// Keep the original binary. Only validated metadata goes into the request
// header, never a local filename, path, URL or provider-side file identifier.
export function originalFetch(data: unknown) {
  const { original: body, ...fields } = z.looseObject({ original: z.instanceof(Blob) }).parse(data)
  const metadata = originalRequest.parse(fields)
  const limit =
    metadata.kind === 'video' && metadata.mode === 'inline'
      ? directVideoBytes
      : originalBytes[metadata.kind]
  if (!body.size || body.size > limit || body.type !== metadata.mime)
    throw new Error('Choose an available original file.')
  return {
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Widixo-Original': encodeURIComponent(JSON.stringify(metadata)),
    },
    body,
  }
}

export const mediaRequest = z.discriminatedUnion('kind', [
  z
    .strictObject({ ...route, kind: z.literal('hosted'), id: z.uuid(), ...interval })
    .refine(({ start, end }) => start < end),
  z.strictObject({ ...route, kind: z.literal('release'), id: z.uuid() }),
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
]).refine((data) => {
  // Limit the sampled media itself independently of prompt and history size.
  const frameBytes = (frames?: { image_url: string }[]) =>
    frames?.reduce((size, frame) => size + frame.image_url.length, 0) ?? 0
  if (data.kind === 'sample') return data.video.length <= requestBytes
  if (data.kind === 'audio') return data.audio.length + frameBytes(data.frames) <= requestBytes
  if (data.kind !== 'continue') return true
  let size = 0
  for (const { output } of data.outputs) {
    if (typeof output === 'string') continue
    size += frameBytes(output.frames) + (output.audio?.audio_url.length ?? 0)
  }
  return size <= requestBytes
})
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
  | {
      state: 'done'
      text: string
      sampled: boolean
      /** Opaque, bound to this session and connection, never a provider file ID. */
      id?: string
      times?: number[]
      heardAudio?: boolean
    }
  | { state: 'unsupported'; provider: Provider }
)
