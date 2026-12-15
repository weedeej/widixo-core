import test from 'node:test'
import assert from 'node:assert/strict'
import { clipMediaIds, type Project } from '../model'
import { edit, gainAt, validateTimeline } from './index'
import { captureDirection } from '../direction'

function project(): Project {
  const base = { path: '', width: 960, height: 540, duration: 12, hasAudio: true, fps: 30 }
  return {
    id: 'project',
    name: 'New cut',
    media: [
      { ...base, id: 'base', name: 'A', kind: 'video' },
      { ...base, id: 'take', name: 'B', kind: 'video', duration: 4 },
      { ...base, id: 'photo', name: 'Still', kind: 'image', duration: 0, hasAudio: false },
      { ...base, id: 'sound', name: 'Sound', kind: 'audio' },
    ],
    timeline: {
      width: 960,
      height: 540,
      fps: 30,
      clips: [
        {
          id: 'v',
          mediaId: 'base',
          track: 'video',
          start: 1,
          sourceIn: 0,
          speed: 1,
          duration: 5,
          volume: 0.5,
        },
      ],
    },
  }
}

function apply(p: Project, tool: string, args: Record<string, unknown>) {
  p.timeline = edit(p, { tool, args: { clipId: 'v', ...args } })
  return p.timeline.clips[0]
}

test('a collage preserves text and graphics and keeps layers independently editable', () => {
  const p = project()
  const initial = p.timeline
  apply(p, 'add_layer', { layer: { kind: 'text', text: 'Over the hill', motion: 'write' } })
  const star = apply(p, 'add_layer', { layer: { kind: 'graphic', graphic: 'star', start: 1 } }).scene!
    .layers[1]
  const c = apply(p, 'create_collage', { layout: 'prints', mediaIds: ['take', 'photo'], stagger: 0.5 })
  assert.equal(p.timeline.renderer, 'production')
  assert.deepEqual(clipMediaIds(c), ['base', 'take', 'photo'])
  assert.deepEqual(
    c.scene!.layers.map((l) => [l.kind, l.start, l.duration]),
    [
      ['media', 0.5, 4],
      ['media', 1, 4],
      ['text', 0, 5],
      ['graphic', 1, 4],
    ],
  )
  const reordered = apply(p, 'update_layer', {
    layerId: star.id,
    changes: { x: 0.8, opacity: 0.45 },
    order: 0,
  })
  assert.deepEqual(reordered.scene!.layers[0], { ...star, x: 0.8, opacity: 0.45 })
  assert.deepEqual(initial, project().timeline)
  assert.equal(apply(p, 'remove_layer', { layerId: star.id }).scene!.layers.length, 3)
})

test('a cut preserves the crop, panel slots, motion and real source time of a staggered collage', () => {
  const p = project()
  apply(p, 'create_collage', { layout: 'triptych', mediaIds: ['take', 'photo'], stagger: 1 })
  apply(p, 'split_clip', { time: 2.5 })
  const [left, right] = p.timeline.clips
  assert.equal(left.scene!.panels, 3)
  assert.deepEqual(
    left.scene!.layers.map((l) => [l.panel, l.start, l.duration]),
    [[1, 1, 0.5]],
  )
  assert.deepEqual(
    right.scene!.layers.map((l) => [l.panel, l.start, l.duration, l.sourceIn, l.offset]),
    [
      [1, 0, 3.5, 0.5, 0.5],
      [2, 0.5, 3.0, undefined, undefined],
    ],
  )
  assert.deepEqual(validateTimeline(p), [])
  const changed = apply(p, 'set_scene', { layout: 'split' })
  assert.equal(changed.scene!.panels, undefined)
  assert.equal(changed.scene!.layers[0].panel, undefined)
})

test('gain follows source edits, interpolates at cuts and stays independent of volume', () => {
  const p = project()
  const c = apply(p, 'set_audio_envelope', {
    points: [
      { time: 1, gain: 1 },
      { time: 3, gain: 0 },
      { time: 5, gain: 1 },
    ],
  })
  assert.equal(gainAt(c, 0), 1)
  assert.equal(gainAt(c, 2), 0.5)
  assert.equal(gainAt(c, 4), 0.5)
  const trimmed = apply(p, 'trim_clip', { from: 2, duration: 2 })
  assert.deepEqual(trimmed.envelope, [
    { time: 0, gain: 0.5 },
    { time: 1, gain: 0 },
    { time: 2, gain: 0.5 },
  ])
  const faster = apply(p, 'set_playback_speed', { speed: 2 })
  assert.equal(faster.duration, 1)
  assert.equal(gainAt(faster, 0.5), 0)
  assert.equal(faster.volume, 0.5)
  assert.equal(gainAt(apply(p, 'set_audio_envelope', { points: [] }), 0.5), 1)
})

test('invalid overlays, envelope timing and missing layer references fail atomically', () => {
  const p = project()
  for (const layer of [
    { kind: 'media', mediaId: 'sound' },
    { kind: 'media', mediaId: 'gone' },
    { kind: 'media', mediaId: 'take', sourceIn: 3, duration: 2 },
    { kind: 'text', text: 'hello', mediaId: 'base' },
    { kind: 'text', text: 'hello', start: 1, duration: 5 },
    { kind: 'graphic', graphic: 'heart', x: 5 },
    { kind: 'graphic', graphic: 'heart', src: 'external' },
  ])
    assert.throws(() => apply(p, 'add_layer', { layer }))
  assert.throws(() =>
    apply(p, 'set_audio_envelope', {
      points: [
        { time: 0, gain: 0 },
        { time: 0, gain: 1 },
      ],
    }),
  )
  assert.deepEqual(p, project())
  apply(p, 'add_layer', { layer: { kind: 'media', mediaId: 'photo' } })
  p.media = p.media.filter((m) => m.id !== 'photo')
  assert.match(validateTimeline(p).join(' '), /layer needs an image/)
})

test('capturing a creative template keeps framing preferences and omits private scene content', () => {
  const p = project()
  apply(p, 'add_layer', { layer: { kind: 'text', text: 'Private caption' } })
  const c = apply(p, 'create_collage', { layout: 'split', mediaIds: ['photo'] })
  c.decision = { role: 'Opening', reason: 'Private editorial note' }
  const direction = captureDirection(p.timeline)
  assert.doesNotMatch(JSON.stringify(direction), /Private|Opening|base\.mp4/)
  assert.match(direction.framing, /side by side/)
  assert.equal(p.timeline.renderer, 'production')
  assert.equal(c.scene?.layout, 'split')
})
