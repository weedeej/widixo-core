import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detectCapabilities, type ModelCapabilities } from '../../../shared/capabilities'
import { openAI, openRouter } from '../../../shared/cloud-provider'
import type { Media } from '../../../shared/model'
import { inspectNative } from './analysis'
import {
  directVideoBytes,
  mediaRequest,
  originalBytes,
  originalFetch,
  originalRequest,
  type MediaConnection,
  type MediaResponse,
  type OriginalRequest,
} from './media-protocol'
import { apiSession } from './session'

const model = 'gpt-6.3-astra'
const direct = detectCapabilities({ model, baseUrl: openAI })
const video: Media = {
  id: 'clip',
  kind: 'video',
  path: '/private/editor/clip.mp4',
  name: 'clip.mp4',
  width: 640,
  height: 480,
  duration: 30,
  hasAudio: true,
  fps: 30,
}
const audio: Media = {
  ...video,
  id: 'sound',
  kind: 'audio',
  path: '/private/music.wav',
  name: 'music.wav',
}
const done = { state: 'done', sampled: true, text: 'The presenter turns.' } as const
const noop = () => {}

async function setup(
  permissions: Partial<MediaConnection> = {},
  caps: ModelCapabilities = direct,
  mime = 'video/mp4',
  answer?: (info: OriginalRequest) => MediaResponse,
  followUp?: MediaResponse,
) {
  const abort = new AbortController()
  const apiId = crypto.randomUUID()
  const connectionId = crypto.randomUUID()
  const handle = crypto.randomUUID()
  const source = new File(['the entire source'], 'private.mp4', { type: mime })
  const uploaded: OriginalRequest[] = []
  const released: string[] = []
  const kinds: string[] = []
  const provider = {
    apiId,
    connected: true,
    label: 'Test',
    models: [model],
    activeModel: model,
    capabilities: { [model]: caps },
  }
  const connection: MediaConnection = {
    connectionId,
    provider,
    vision: true,
    audio: true,
    originals: true,
    hostedVideoBytes: originalBytes.video,
    hostedAudio: true,
    inlineVideoBytes: directVideoBytes,
    ...permissions,
  }
  const { analysis } = await apiSession(
    apiId,
    async (path, data, signal) => {
      assert.equal(data.providerId, apiId)
      if (path === '/provider') return connection
      assert.equal(data.connectionId, connectionId)
      assert.equal(data.model, model)
      if (path === '/analysis/original') {
        const { headers, body } = originalFetch(data)
        const metadata = originalRequest.parse(
          JSON.parse(decodeURIComponent(headers['X-Widixo-Original'])),
        )
        assert.doesNotMatch(JSON.stringify(headers), /private|clip\.mp4/)
        assert.equal(await body.text(), 'the entire source')
        uploaded.push(metadata)
        return (
          answer?.(metadata) ?? {
            ...done,
            id: handle,
            times: [3, 7, 5, 5, 8, 12],
            heardAudio: true,
          }
        )
      }
      const { providerId: _, ...rest } = data
      const request = mediaRequest.parse(rest)
      kinds.push(request.kind)
      if (request.kind === 'release') {
        assert.equal(signal?.aborted, false)
        released.push(request.id)
      }
      if (request.kind === 'hosted') {
        assert.equal(request.id, handle)
        return followUp ?? { ...done, id: handle, times: [request.start], heardAudio: false }
      }
      if (request.kind === 'video') {
        return {
          state: 'read',
          id: handle,
          remainingBytes: 1024,
          calls: [
            {
              type: 'video_read_call',
              execution: 'client',
              call_id: 'read',
              video_id: 'video',
              start_seconds: 1,
              end_seconds: 2,
              modalities: ['frames'],
              frames: { fps: 1 },
            },
          ],
        }
      }
      return done
    },
    abort.signal,
    noop,
    async () => ({
      original: async () => source,
      frames: async (times) => times.map(() => 'data:image/jpeg;base64,/9j/AAAA'),
      audio: async () => 'data:audio/wav;base64,UklGRg==',
      video: async () => 'data:video/mp4;base64,AAAA',
      close: noop,
    }),
  )
  assert.ok(analysis)
  const inspect = (media = video, sourceIn = 4, audioOnly = media.kind === 'audio') =>
    inspectNative(analysis, media, { sourceIn, duration: 4 }, audioOnly, abort.signal, noop, noop)
  return { inspect, release: analysis.release!, abort, uploaded, released, handle, kinds }
}

test('original video is shared once per edit, retains exact source evidence and is released after interruption', async () => {
  const session = await setup()
  const first = await session.inspect()
  assert.deepEqual(first, { observation: done.text, times: [5, 7], heardAudio: true })
  const second = await session.inspect(video, 12)
  assert.deepEqual(second, { observation: done.text, times: [12], heardAudio: false })
  assert.equal(session.uploaded.length, 1)
  assert.equal(session.uploaded[0].start, 4)
  assert.equal(session.uploaded[0].end, 8)
  assert.equal(session.uploaded[0].duration, video.duration)
  session.abort.abort()
  await session.release()
  assert.deepEqual(session.released, [session.handle])
})

test('later ranges keep using client reads when a hosted file becomes unavailable', async () => {
  const session = await setup({}, direct, 'video/mp4', undefined, { ...done, sampled: false, text: '' })
  await session.inspect()
  assert.equal((await session.inspect(video, 12))?.times.length, 1)
  assert.equal((await session.inspect(video, 20))?.times.length, 1)
  await session.release()
  assert.equal(session.uploaded.length, 1)
  assert.deepEqual(session.kinds, ['hosted', 'video', 'continue', 'video', 'continue'])
})

test('sample permissions, unknown tracks, size limits and client-only routes never send the original', async () => {
  const router = detectCapabilities({ model: 'openai/' + model, baseUrl: openRouter })
  const sessions = await Promise.all([
    setup({ originals: undefined }),
    setup({ audio: false }),
    setup({ hostedVideoBytes: 1 }),
    setup({}, router),
    setup({}, direct, 'video/unsupported'),
  ])
  for (const session of sessions) {
    const result = await session.inspect({ ...video, hasAudio: false })
    assert.equal(result?.times.length, 1)
    assert.equal(result?.heardAudio, false)
    assert.equal(session.uploaded.length, 0)
    assert.deepEqual(session.kinds, ['video', 'continue'])
  }
  const disabled = await setup({ vision: false })
  assert.equal(await disabled.inspect(), undefined)
  assert.deepEqual(disabled.kinds, [])
  assert.equal(disabled.uploaded.length, 0)
})

test('missing hosted evidence falls back to client reads without inventing source times or repeating failed uploads', async () => {
  for (const response of [
    { ...done, times: [20] },
    { ...done, sampled: false, text: '' },
  ]) {
    const session = await setup({}, direct, 'video/mp4', () => response)
    const first = await session.inspect()
    const next = await session.inspect(video, 12)
    assert.equal(session.uploaded.length, 1)
    assert.equal(first?.times.length, 1)
    assert.equal(next?.times.length, 1)
    assert.ok(first!.times[0] >= 4 && first!.times[0] < 8)
    assert.ok(next!.times[0] >= 12 && next!.times[0] < 16)
    assert.deepEqual(session.kinds, ['video', 'continue', 'video', 'continue'])
  }
})

test('standalone audio can be shared independently but audio inspection cannot expose a video or mixed container', async () => {
  const standalone = await setup({ vision: false }, direct, 'audio/wav')
  assert.deepEqual(await standalone.inspect(audio), {
    observation: done.text,
    times: [],
    heardAudio: true,
  })
  assert.equal(standalone.uploaded[0].kind, 'audio')
  await standalone.release()
  assert.deepEqual(standalone.released, [standalone.handle])
  const container = await setup({ vision: false }, direct, 'audio/mp4')
  const excerpt = await setup()
  assert.equal((await container.inspect(audio))?.heardAudio, true)
  assert.equal((await excerpt.inspect(video, 4, true))?.heardAudio, true)
  for (const session of [container, excerpt]) {
    assert.equal(session.uploaded.length, 0)
    assert.deepEqual(session.kinds, ['audio'])
  }
})

test('direct video input prefers a permitted original to silent samples and awards no unverified coverage', async () => {
  const caps = detectCapabilities({
    model: 'direct',
    metadata: { input_modalities: ['text', 'image', 'video'] },
  })
  const session = await setup({}, caps, 'video/webm')
  assert.deepEqual(await session.inspect(), { observation: done.text, times: [], heardAudio: false })
  await session.inspect()
  assert.equal(session.uploaded.length, 1)
  assert.ok(session.uploaded[0].kind === 'video' && session.uploaded[0].mode === 'inline')
  await session.release()
  assert.deepEqual(session.kinds, [])
  for (const options of [{ originals: false }, { audio: false }, { inlineVideoBytes: 1 }]) {
    const sample = await setup(options, caps)
    assert.ok((await sample.inspect())?.times.length)
    assert.equal(sample.uploaded.length, 0)
    assert.deepEqual(sample.kinds, ['sample'])
  }
})

test('authorization or quota failures do not silently retry a different media analysis', async () => {
  const session = await setup({}, direct, 'video/mp4', () => {
    throw new Error('Provider quota reached.')
  })
  await assert.rejects(session.inspect(), /quota/)
  assert.deepEqual(session.kinds, [])
})
