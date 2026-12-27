import assert from 'node:assert/strict'
import test from 'node:test'
import { edit } from './edit'
import { Store } from './store'

function fixture(missingMediaPath?: () => string) {
  const files = new Map<string, string>()
  const store = new Store('projects', {
    missingMediaPath,
    join: (root, name) => root + '/' + name,
    mkdir() {},
    exists: (path) => files.has(path) || path.startsWith('local/'),
    read: (path) => JSON.parse(files.get(path)!),
    write: (path, value) => files.set(path, JSON.stringify(value)),
  })
  const empty = store.project.timeline
  const source = {
    id: 'source',
    name: 'Take',
    kind: 'video' as const,
    path: 'local/original',
    width: 960,
    height: 540,
    duration: 10,
    fps: 30,
    hasAudio: true,
    poster: 'preview',
    context: 'private notes',
  }
  store.putMedia([source, { ...source, id: 'base', path: 'local/base' }])
  const clip = {
    id: 'clip',
    track: 'video' as const,
    mediaId: source.id,
    start: 0,
    duration: 3,
    sourceIn: 0,
    speed: 1,
    volume: 1,
  }
  const direct = { ...empty, clips: [clip] }
  const layered = edit(
    { ...store.project, timeline: { ...empty, clips: [{ ...clip, mediaId: 'base' }] } },
    { tool: 'add_layer', args: { clipId: clip.id, layer: { kind: 'media', mediaId: source.id } } },
  )
  return { store, source, direct, layered, empty }
}

test('removing a source preserves both stacks across reload and relinking', () => {
  const { store, source, direct, layered, empty } = fixture(() => 'unused-key')
  store.commit(direct)
  store.commit(empty)
  store.commit(layered)
  store.history('undo')
  store.removeMedia(source.id)
  assert.throws(() => store.commit(direct))
  store.reload()
  assert.deepEqual(
    store.project.media.map((m) => m.id),
    ['base'],
  )
  store.history('redo')
  assert.deepEqual(store.project.timeline, layered)
  assert.equal(store.project.media.find((item) => item.id === source.id)?.path, 'unused-key')
  assert.deepEqual(store.snapshot.missing, [source.id])
  const relinked = { ...source, path: 'local/relinked' }
  store.putMedia([relinked])
  store.reload()
  for (const timeline of [empty, direct, empty]) {
    store.history('undo')
    assert.deepEqual(store.project.timeline, timeline)
  }
  for (const timeline of [direct, empty, layered]) {
    store.history('redo')
    assert.deepEqual(store.project.timeline, timeline)
    assert.deepEqual(store.snapshot.missing, [])
    assert.deepEqual(
      store.project.media.filter((m) => m.id === source.id),
      [relinked],
    )
  }
})

test('checkpoints retain missing layer sources after their redo history expires', () => {
  const { store, source, layered, empty } = fixture()
  store.commit(layered)
  assert.throws(() => store.removeMedia(source.id), /timeline first/)
  const checkpoint = store.checkpoint('Layer')
  store.history('undo')
  store.stage({ revision: 'draft', timeline: layered })
  assert.throws(() => store.removeMedia(source.id), /rough cut first/)
  store.stage()
  store.removeMedia(source.id)
  store.commit({ ...empty, width: 1280 })
  store.reload()
  store.restore(checkpoint)
  assert.deepEqual(store.project.timeline, layered)
  assert.deepEqual(store.snapshot.missing, [source.id])
  const restored = store.project.media.find((m) => m.id === source.id)!
  assert.equal(restored.path, '')
  assert.equal(restored.name, source.name)
  assert.equal(restored.poster, undefined)
  assert.equal(restored.context, undefined)
})
