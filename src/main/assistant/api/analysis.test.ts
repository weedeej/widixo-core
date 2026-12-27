import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detectCapabilities, type ModelCapabilities } from '../../../shared/capabilities'
import { openAI, openRouter } from '../../../shared/cloud-provider'
import type { Media } from '../../../shared/model'
import { SourceContext } from '../../../shared/perception/context'
import { validateContext } from '../../../shared/perception/coverage'
import { ProductionSession } from '../../../shared/production-session'
import { Store } from '../../../shared/store'
import { inspectSample } from './catalog'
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
  return { analysis, inspect, release: analysis.release!, abort, uploaded, released, handle, kinds }
}

test('tracking samples start on the selected box and exclude adjacent footage, sound and originals', async (t) => {
  const caps = detectCapabilities({
    model: 'direct',
    metadata: { input_modalities: ['text', 'image', 'video'] },
  })
  const session = await setup({}, caps, 'video/webm')
  const tracking = { x: 0.2, y: 0.3, width: 0.1, height: 0.4 }
  const inspect = () =>
    inspectNative(
      session.analysis,
      video,
      { sourceIn: 4, duration: 4, tracking },
      false,
      t.signal,
      noop,
      noop,
    )
  const post = session.analysis.post
  session.analysis.post = async (request) => {
    assert.equal(request.kind, 'sample')
    assert.ok(request.prompt.includes(JSON.stringify(tracking)))
    return post(request)
  }
  const reading = await inspect()
  assert.equal(reading?.times[0], 4)
  assert.ok(reading?.times.every((time) => time >= 4 && time < 8))
  assert.equal(reading.heardAudio, false)
  session.analysis.connection.vision = false
  assert.equal(await inspect(), undefined)
  assert.deepEqual(session.kinds, ['sample'])
  assert.deepEqual(session.uploaded, [])
})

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

test('late music inspection distinguishes listening to an excerpt from local full-source timing', async (t) => {
  const store = new Store('local', {
    join: (_, file) => file,
    exists: () => false,
    mkdir: noop,
    read() {
      throw new Error('No saved library')
    },
    write: noop,
  })
  store.putMedia([audio])
  const context = new SourceContext(store, () => [audio], {
    sourceKey: async () => 'recording',
    batchSize: 1,
    audioTools: 'music_map',
    async surveySheets() {
      throw new Error('Unexpected survey')
    },
    inspectFrames: async () => [],
  })
  const range = { mediaId: audio.id, sourceIn: 26, duration: 4 }
  const map = { meter: 3, sections: [{ start: 0 }, { start: 27 }] }
  for (const route of ['sample', 'disabled', 'unsupported']) {
    const session = await setup(
      { originals: false, audio: route !== 'disabled' },
      route === 'unsupported' ? { ...direct, audioInput: 'unsupported' } : direct,
    )
    const result = await inspectSample(
      {
        production: new ProductionSession(store, undefined),
        context,
        allowSheets: false,
        media: () => audio,
        inspect: (media, interval, audioOnly) => session.inspect(media, interval.sourceIn, audioOnly),
        startAgent: noop,
        frames: async () => [],
        async execute(command) {
          assert.deepEqual(command, { tool: 'music_map', args: { mediaId: audio.id } })
          return { data: map }
        },
      },
      'inspect_audio',
      range,
      t.signal,
      noop,
    )
    assert.equal(session.uploaded.length, 0)
    if (route === 'sample') {
      assert.deepEqual(session.kinds, ['audio'])
      assert.deepEqual(result?.data, {
        ...range,
        native: { observation: done.text, heardAudio: true, times: [] },
      })
    } else {
      assert.deepEqual(session.kinds, [])
      const { note, ...data } = result?.data as { note: string }
      assert.match(note, /local analysis/i)
      assert.deepEqual(data, { mediaId: audio.id, music: map })
    }
    await session.release()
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

test('a video-only model receives timestamped native samples when sheets are unavailable', async () => {
  const caps = detectCapabilities({
    model: 'video-only',
    metadata: { input_modalities: ['text', 'video'] },
  })
  const session = await setup({}, { ...caps, vision: 'unsupported' }, 'video/webm')
  const reading = await session.inspect()
  assert.deepEqual(session.kinds, ['sample'])
  assert.equal(session.uploaded.length, 0)
  assert.ok(reading && reading.times.includes(6))
  assert.equal(reading.heardAudio, false)
})

test('authorization or quota failures do not silently retry a different media analysis', async () => {
  const session = await setup({}, direct, 'video/mp4', () => {
    throw new Error('Provider quota reached.')
  })
  await assert.rejects(session.inspect(), /quota/)
  assert.deepEqual(session.kinds, [])
})

test('cut review accepts only delivered native or fallback samples with a matching observation', async (t) => {
  for (const route of ['hosted', 'unavailable', 'disabled'] as const) {
    const enabled = route !== 'disabled'
    const session = await setup(
      { vision: enabled, audio: enabled, originals: enabled },
      direct,
      'video/mp4',
      () => (route === 'hosted' ? { ...done, times: [5, 7] } : { ...done, times: [] }),
    )
    const files = new Map<string, string>()
    const store = new Store('local', {
      join: (_, file) => file,
      exists: (file) => files.has(file),
      mkdir: noop,
      read: (file) => JSON.parse(files.get(file)!),
      write: (file, value) => files.set(file, JSON.stringify(value)),
    })
    store.putMedia([video])
    const sourceKey = async () => 'recording'
    const context = new SourceContext(store, () => [video], {
      sourceKey,
      batchSize: 1,
      audioTools: '',
      async surveySheets() {
        throw new Error('Unexpected survey')
      },
      async inspectFrames() {
        return ['data:image/jpeg;base64,AAAA']
      },
    })
    const range = { mediaId: video.id, sourceIn: 4, duration: 4 }
    const inspect = () =>
      inspectSample(
        {
          production: new ProductionSession(store, undefined),
          context,
          allowSheets: enabled,
          media: () => video,
          inspect: (media, range, audioOnly) => session.inspect(media, range.sourceIn, audioOnly),
          startAgent: noop,
          async frames() {
            throw new Error('Unexpected frames')
          },
          async execute() {
            throw new Error('Unexpected command')
          },
        },
        'inspect_ranges',
        { ranges: [range] },
        t.signal,
        noop,
      )
    if (!enabled) {
      await assert.rejects(inspect(), /could not inspect/)
      assert.equal(await session.inspect(audio), undefined)
      assert.deepEqual(session.kinds, [])
      assert.equal(session.uploaded.length, 0)
      continue
    }
    const result = await inspect()
    assert.equal(session.uploaded.length, 1)
    assert.equal(!!result?.images?.length, route === 'unavailable')
    assert.deepEqual(session.kinds, route === 'hosted' ? [] : ['video', 'continue'])
    const record = (time: number) =>
      context.record({
        moments: [{ mediaId: video.id, time, event: 'Turn', observation: done.text }],
      })
    const time = route === 'hosted' ? 5 : 6
    await assert.rejects(record(time), /exact displayed sample/)
    result?.delivered?.()
    await assert.rejects(record(4), /exact displayed sample/)
    const timeline = {
      ...store.project.timeline,
      clips: [
        {
          ...range,
          id: 'turn',
          track: 'video' as const,
          start: 0,
          speed: 1,
          volume: 1,
          decision: { role: 'Opening', reason: 'Introduce the presenter.' },
        },
      ],
    }
    await assert.rejects(context.plan(timeline, 'Introduction'), /Missing reviewed context/)
    await record(time)
    const plan = await context.plan(timeline, 'Introduction')
    assert.equal(plan.evidence[0].time, time)
    if (route === 'hosted') assert.deepEqual(plan.evidence[0].samples, [5, 7])
    await validateContext({ ...store.project, timeline }, plan, sourceKey)
    await session.release()
  }
})

test('surveys preserve delivered source seconds and respect video-only and fallback routes', async (t) => {
  const photo: Media = {
    ...video,
    id: 'photo',
    name: 'photo.jpg',
    kind: 'image',
    duration: 0,
    hasAudio: false,
  }
  for (const route of [
    'video-only',
    'sparse',
    'unavailable',
    'timeout',
    'abort',
    'changed',
    'quota',
  ] as const) {
    const controller = new AbortController()
    const store = new Store('local', {
      join: (_, file) => file,
      exists: () => false,
      mkdir: noop,
      read: () => {
        throw new Error('No files')
      },
      write: noop,
    })
    const pool = [video, photo]
    store.putMedia(pool)
    let fingerprint = 'original'
    const allowSheets = route !== 'video-only'
    const context = new SourceContext(store, () => pool, {
      sourceKey: async () => fingerprint,
      batchSize: pool.length,
      audioTools: '',
      async surveySheets(sources) {
        assert.ok(allowSheets)
        return {
          images: sources.map((m) => m.name),
          tiles: sources.map((m, index) => ({ mediaId: m.id, time: 0, sheet: index + 1, tile: 1 })),
          unavailable: [],
        }
      },
      async inspectFrames() {
        throw new Error('Unexpected frames')
      },
    })
    const survey = () =>
      inspectSample(
        {
          production: new ProductionSession(store, undefined),
          context,
          allowSheets,
          media: (id) => pool.find((m) => m.id === id)!,
          async inspect() {
            if (route === 'quota') throw new Error('Provider quota reached.')
            if (route === 'abort') controller.abort()
            if (route === 'changed') pool[0] = { ...video, path: '/replacement.mp4' }
            if (route === 'timeout' || route === 'abort' || route === 'changed')
              throw new Error('The provider timed out. Try again later.')
            if (route !== 'unavailable') return { observation: done.text, times: [5], heardAudio: false }
          },
          startAgent: noop,
          async frames() {
            throw new Error('Unexpected frames')
          },
          async execute() {
            throw new Error('Unexpected command')
          },
        },
        'survey_sources',
        {},
        AbortSignal.any([t.signal, controller.signal]),
        noop,
      )
    if (route === 'abort' || route === 'quota' || route === 'changed') {
      await assert.rejects(
        survey(),
        route === 'abort' ? /AbortError/ : route === 'quota' ? /quota/ : /source changed/,
      )
      assert.equal(await context.hasDelivered(video.id, [0]), false)
      continue
    }
    const hasNative = route !== 'unavailable' && route !== 'timeout'
    const result = await survey()
    assert.deepEqual(result?.images, allowSheets ? pool.map((m) => m.name) : [])
    const data = result?.data as {
      remaining: number
      unavailable: string[]
      sources: { native?: { observation: string } }[]
    }
    assert.equal(data.remaining, 0)
    assert.deepEqual(data.unavailable, allowSheets ? [] : [photo.name])
    assert.equal(data.sources[0].native?.observation, hasNative ? done.text : undefined)
    assert.equal(await context.hasDelivered(video.id, [5]), false)
    result?.delivered?.()
    assert.equal(await context.hasDelivered(video.id, [5]), hasNative)
    assert.equal(await context.hasDelivered(video.id, [0]), allowSheets)
    assert.equal(await context.hasDelivered(video.id, [5, 6]), false)
    assert.equal(await context.hasDelivered(video.id, []), false)
    assert.deepEqual(((await survey())?.data as typeof data).sources, [])
    fingerprint = 'replacement'
    assert.equal(await context.hasDelivered(video.id, [5]), false)
  }
})
