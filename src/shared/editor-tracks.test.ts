import assert from 'node:assert/strict'
import test from 'node:test'
import { candid, captureDirection, templateDirection } from './direction'
import { edit } from './edit'
import { editorTools, executeEditorTool, templateTools, toolDefinitions } from './editor-tools'
import type { Timeline } from './model'
import { feedback, lockScene, ProductionSession } from './production-session'
import { Store, type StorageAdapter } from './store'

function fixture() {
  const files = new Map<string, string>()
  const storage: StorageAdapter = {
    join: (root, name) => root + '/' + name,
    mkdir() {},
    exists: (path) => files.has(path),
    read: (path) => JSON.parse(files.get(path)!),
    write: (path, value) => files.set(path, JSON.stringify(value)),
  }
  const reopen = () => new Store('projects', storage)
  const store = reopen()
  const production = new ProductionSession(store)
  const session = {
    store,
    production,
    extractOnly: false,
    media(): never {
      throw new Error('No media')
    },
  }
  async function run(tool: string, args: Record<string, unknown> = {}) {
    const parsed = (templateTools[tool] ?? editorTools[tool]).schema.parse(args) as Record<
      string,
      unknown
    >
    const result = await executeEditorTool(session, { tool, args }, parsed, new AbortController().signal)
    assert.ok(result)
    return result.data
  }
  const version = () =>
    storage.read<{ version: number }>('projects/' + store.project.id + '.json').version
  return { store, production, reopen, version, run }
}

test('assistant resolves legacy IDs, targets a single track and preserves both layers through undo', async () => {
  const { store, run, reopen, version } = fixture()
  const offered = toolDefinitions(editorTools).map((tool) => tool.name)
  for (const name of ['add_track', 'remove_track', 'update_track', 'reorder_track', 'set_beat_track'])
    assert.ok(offered.includes(name))
  await run('add_title', { text: 'Base', start: 0, duration: 5 })
  const legacy = (await run('get_timeline')) as Timeline
  assert.deepEqual(
    legacy.tracks?.map(({ id }) => id),
    ['title', 'video', 'audio'],
  )
  assert.equal(legacy.clips[0].trackId, 'title')
  assert.equal(version(), 1)
  assert.equal(reopen().project.timeline.tracks, undefined)

  const overlay = (await run('add_title', {
    text: 'Overlay',
    start: 1,
    duration: 1,
    newTrack: true,
  })) as Timeline
  const trackId = overlay.clips[1].trackId
  assert.ok(trackId)
  assert.equal(overlay.tracks?.[0].id, trackId)
  assert.equal(version(), 2)
  assert.deepEqual(await run('shift_track', { trackId, seconds: 1 }), {
    trackId,
    seconds: 1,
    affected: 1,
    clipCount: 1,
    duration: 5,
  })
  assert.deepEqual(
    store.project.timeline.clips.map((clip) => clip.start),
    [0, 2],
  )
  await assert.rejects(run('clear_track', { track: 'title' }), /trackId/)
  assert.deepEqual(await run('clear_track', { trackId }), {
    trackId,
    affected: 1,
    clipCount: 0,
    duration: 5,
  })
  await run('undo')
  assert.deepEqual(
    reopen().project.timeline.clips.map((clip) => clip.start),
    [0, 2],
  )
  await run('undo')
  await run('undo')
  assert.equal(version(), 2)
  assert.equal(reopen().project.timeline.tracks, undefined)
  const restored = reopen()
  restored.history('redo')
  assert.equal(restored.project.timeline.clips[1].trackId, trackId)
})

test('draft changes reveal track IDs, keep locked scenes intact and leave the live cut alone', async () => {
  const { store, run, version, production, reopen } = fixture()
  const live = store.project.timeline
  const draft = {
    story: 'Intro',
    templateId: candid.id,
    titles: [{ text: 'Intro', duration: 5, role: 'Opening', reason: 'Introduce the film.' }],
  }
  await run('draft_graphics', draft)
  const original = store.requireStory()
  lockScene(store, original.revision, original.timeline.clips[0].id, true)
  await assert.rejects(run('update_track', { trackId: 'title', hidden: true }), /locked scene/)
  const added = (await run('add_track', { type: 'title', name: 'Subtitle' })) as {
    tracks: Timeline['tracks']
  }
  const trackId = added.tracks?.find((track) => track.name === 'Subtitle')?.id
  assert.ok(trackId)
  await run('add_title', { text: 'Short', trackId, start: 1, duration: 1 })
  const { shots } = production.resume().data
  assert.deepEqual(
    shots.map((shot) => shot.trackId),
    ['title', trackId],
  )
  assert.ok(!feedback(production.project).some((issue) => issue.includes('after the last picture')))
  assert.equal(version(), 2)
  assert.equal(reopen().requireStory().timeline.clips[1].trackId, trackId)
  assert.equal(store.project.timeline, live)
  store.stage()
  assert.equal(version(), 1)
})

test('captured direction uses visible shots and titles, and independently audible sounds', () => {
  const { store } = fixture()
  store.putMedia([
    {
      id: 'source',
      name: 'Shot',
      path: 'shot.mp4',
      kind: 'video',
      width: 1920,
      height: 1080,
      fps: 30,
      duration: 10,
      hasAudio: true,
    },
  ])
  const apply = (tool: string, args: Record<string, unknown>) =>
    store.commit(edit(store.project, { tool, args }))
  apply('insert_clip', { mediaId: 'source' })
  apply('add_audio_track', { mediaId: 'source' })
  apply('add_title', { text: 'Hidden' })
  apply('update_track', { trackId: 'video', hidden: true })
  apply('update_track', { trackId: 'title', hidden: true })
  const hidden = captureDirection(store.project.timeline)
  assert.match(hidden.rhythm, /Adapt/)
  assert.match(hidden.text, /without titles/)
  assert.match(hidden.sound, /Balance/)
  apply('update_track', { trackId: 'video', muted: true })
  assert.match(captureDirection(store.project.timeline).sound, /soundtrack lead/)
  apply('update_track', { trackId: 'audio', muted: true })
  assert.match(captureDirection(store.project.timeline).sound, /Adapt/)
})

test('template saves keep partial answers separate from observed suggestions', async () => {
  const { store, run, reopen } = fixture()
  await run('add_title', { text: 'Intro', start: 0, duration: 5 })
  const name = 'Quiet scenes'
  await assert.rejects(run('save_template', { name }), /Story & selection.*Musical timing/)
  await run('set_direction', { story: 'Adapt to the new material.' })
  await run('set_direction', { opening: 'Show a wide shot.' })
  const draft = templateDirection(reopen().project.timeline)
  assert.equal(draft.story, 'Adapt to the new material.')
  assert.equal(draft.opening, 'Show a wide shot.')
  assert.equal(draft.rhythm, '')
  assert.equal(draft.text, '')
  await assert.rejects(run('save_template', { name }), /decisions: Musical timing/)
  assert.throws(
    () => store.saveDirection({ name, direction: captureDirection(store.project.timeline) }),
    /Musical timing/,
  )
  assert.equal(store.directions.length, 1)
  const { story, opening, ...remaining } = candid.direction
  await run('save_template', { name, direction: remaining })
  assert.deepEqual(store.directions[0].direction, { ...draft, ...remaining })
})
