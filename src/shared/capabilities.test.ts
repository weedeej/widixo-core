import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CapabilityCache,
  detectCapabilities,
  mediaAction,
  mediaStrategy,
  needsNativeWarning,
  unsupportedFeature,
} from './capabilities'
import { openAI, openRouter } from './cloud-provider'

const model = 'gpt-6.3-astra'
const router = { baseUrl: openRouter, model: 'openai/' + model }
const vision = { vision: true }
const audio = { vision: true, audio: true }

test('Astra reads are specific to the provider, API and upstream even when the catalog omits video', () => {
  const metadata = {
    architecture: { input_modalities: ['text', 'image', 'file', 'audio'] },
    supported_parameters: ['tools', 'structured_outputs'],
    native_tools: {},
  }
  const routed = detectCapabilities({ ...router, metadata })
  assert.equal(routed.videoReadClient, 'supported')
  assert.equal(routed.videoReadServer, 'unsupported')
  assert.equal(routed.videoInput, 'unsupported')
  assert.equal(routed.structuredOutputs, 'supported')
  assert.equal(mediaStrategy(routed, 'video', vision), 'video_read')
  assert.equal(mediaStrategy(routed, 'video', { vision: false }), 'text')
  assert.equal(mediaStrategy(routed, 'audio', vision), 'text')
  assert.equal(mediaStrategy(routed, 'audio', audio), 'audio')
  assert.equal(needsNativeWarning(routed), false)

  const azure = detectCapabilities({ ...router, metadata, upstream: 'azure' })
  assert.equal(mediaStrategy(azure, 'video', audio), 'frames')
  assert.equal(needsNativeWarning(azure), true)
  assert.equal(detectCapabilities({ model, baseUrl: openAI }).videoReadServer, 'supported')
  assert.equal(
    detectCapabilities({ model, baseUrl: 'https://gateway.respan.ai/v1' }).videoReadClient,
    'supported',
  )
  assert.equal(
    detectCapabilities({ model, baseUrl: 'https://kovapi.com/v1' }).videoReadServer,
    'unsupported',
  )
  const custom = detectCapabilities({ model, baseUrl: openAI + '/other' })
  assert.equal(custom.videoReadClient, 'unknown')
  assert.equal(needsNativeWarning(custom), false)
  const future = detectCapabilities({ model: 'future-model', baseUrl: openAI })
  assert.equal(future.videoReadClient, 'unknown')
  assert.equal(future.videoReadServer, 'unknown')
  assert.equal(future.videoInput, 'unknown')
  assert.equal(needsNativeWarning(future), false)
  assert.equal(needsNativeWarning(detectCapabilities({ model: 'gpt-6.2-astra', baseUrl: openAI })), true)
})

test('Codex video needs model eligibility, thread availability and separate sharing permission', () => {
  const route = { model, codex: true, metadata: { inputModalities: ['text', 'image', 'audio'] } }
  const enabled = detectCapabilities({ ...route, videoPlugin: true })
  assert.equal(enabled.videoReadClient, 'unsupported')
  assert.equal(mediaStrategy(enabled, 'video', { ...audio, video: true }), 'codex_video')
  assert.equal(mediaStrategy(enabled, 'video', audio), 'frames_audio')
  assert.equal(mediaStrategy(enabled, 'image', audio), 'frames')
  assert.equal(mediaStrategy(enabled, 'video', vision), 'frames')
  assert.equal(needsNativeWarning(enabled), false)
  const unavailable = detectCapabilities({ ...route, videoPlugin: false })
  assert.equal(mediaStrategy(unavailable, 'video', { ...audio, video: true }), 'frames_audio')
  assert.equal(needsNativeWarning(unavailable), true)
  const other = detectCapabilities({ ...route, model: 'other', videoPlugin: true })
  assert.notEqual(other.codexVideoUnderstanding, 'supported')
  assert.equal(needsNativeWarning(detectCapabilities({ model: 'future', codex: true })), false)
})

test('unknown, text-only, sampled video and audio-only routes respect independent permissions', () => {
  const caps = (input_modalities: string[]) =>
    detectCapabilities({ model: 'local', metadata: { input_modalities } })
  assert.equal(needsNativeWarning(undefined), false)
  assert.equal(needsNativeWarning(caps([])), false)
  assert.equal(needsNativeWarning(caps(['text', 'image'])), true)
  assert.equal(mediaStrategy(caps(['text']), 'video', audio), 'text')
  assert.equal(mediaStrategy(caps(['audio', 'text']), 'audio', { vision: false, audio: true }), 'audio')
  const multimodal = caps(['text', 'image', 'video', 'audio'])
  assert.equal(mediaStrategy(multimodal, 'video', { ...vision, sampledVideo: true }), 'video_input')
  assert.equal(mediaStrategy(multimodal, 'video', { ...vision, video: true }), 'frames')
  assert.equal(mediaStrategy(multimodal, 'video', { vision: false, sampledVideo: true }), 'text')
  assert.equal(needsNativeWarning(multimodal), false)
})

test('observations override refreshed metadata only for the same model and active connection', () => {
  const cache = new CapabilityCache()
  cache.get({
    ...router,
    metadata: { supported_parameters: ['tools'], input_modalities: ['text', 'image', 'audio'] },
  })
  const before = cache.get(router)
  cache.learn(router, { videoReadClient: 'unsupported' })
  assert.equal(cache.get(router).vision, 'supported')
  assert.equal(
    cache.get({ ...router, metadata: { input_modalities: ['text', 'image', 'audio'] } }).videoReadClient,
    'unsupported',
  )
  assert.equal(cache.get({ ...router, upstream: 'openai' }).videoReadClient, 'supported')
  assert.equal(cache.get({ ...router, baseUrl: 'https://gateway.test/v1' }).videoReadClient, 'unknown')
  assert.equal(cache.get({ ...router, model: 'local' }).audioInput, 'unknown')
  assert.equal(new CapabilityCache().get(router).videoReadClient, 'supported')
  assert.equal(before.videoReadClient, 'supported')
})

test('learn only explicit feature rejections and preserve genuine request errors', () => {
  assert.equal(
    unsupportedFeature(400, { error: { message: 'This model does not support video_read.' } }),
    'videoReadClient',
  )
  assert.equal(
    unsupportedFeature(422, { code: 'unsupported_parameter', param: 'input_audio' }),
    'audioInput',
  )
  assert.equal(unsupportedFeature(400, 'This model does not support image inputs.'), 'vision')
  assert.equal(unsupportedFeature(400, 'video_url is not supported by the selected model'), 'videoInput')
  for (const reason of [
    'Unsupported audio format',
    'Video codec not supported',
    'Unsupported video frame rate',
    'Video crop is not supported',
    'This model does not support video_read frame sampling',
    'video_read.crop not supported',
    'Unsupported image size',
    'video_read requires client execution',
    'The video_read tool does not support OpenRouter server-tool execution.',
    'Video not supported by workspace policy.',
    'No endpoints found that support client video reads (video_read)',
    'Context length exceeded',
  ])
    assert.equal(unsupportedFeature(400, reason), undefined, reason)
  assert.equal(
    unsupportedFeature(400, {
      code: 'unsupported_parameter',
      param: 'video_read.crop',
      message: 'Unsupported video crop',
    }),
    undefined,
  )
  for (const status of [401, 403, 408, 429, 500, 503])
    assert.equal(unsupportedFeature(status, 'video_read unsupported'), undefined)
})

test('analysis activity uses the actual media and method, leaving unrelated tools alone', () => {
  const pool = [
    { id: 'm', name: 'Birthday.mp4' },
    { id: 'a', name: 'Speech.wav' },
  ]
  assert.equal(
    mediaAction('inspect_ranges', { ranges: [{ mediaId: 'm' }] }, pool, 'native'),
    'Analyzing Birthday.mp4 via native',
  )
  assert.equal(
    mediaAction('inspect_audio', { mediaId: 'a' }, pool, 'native'),
    'Analyzing Speech.wav via native',
  )
  assert.equal(
    mediaAction('inspect_frames', { mediaId: 'm' }, pool),
    'Analyzing Birthday.mp4 via media processing',
  )
  assert.equal(mediaAction('survey_sources', {}, pool), 'Analyzing media via media processing')
  assert.equal(mediaAction('render_final', {}, pool), undefined)
})
