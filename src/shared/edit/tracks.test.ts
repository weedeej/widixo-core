import assert from 'node:assert/strict'
import test from 'node:test'
import type { Clip, Project } from '../model'
import { edit, editSchemas, editTools, validateTimeline } from './index'

function fixture(): Project {
  const base = { duration: 2, speed: 1, sourceIn: 0, volume: 1 }
  const shot = { ...base, mediaId: 'source', track: 'video' as const, sourceIn: 3 }
  const sound = { ...base, mediaId: 'source', track: 'audio' as const }
  const title = { ...base, track: 'title' as const, text: 'Test' }
  return {
    id: 'demo',
    name: 'Demo',
    media: [
      {
        id: 'source',
        name: 'Shot',
        path: 'shot.mp4',
        kind: 'video',
        width: 1280,
        height: 720,
        fps: 30,
        hasAudio: true,
        duration: 15,
      },
    ],
    timeline: {
      width: 1280,
      height: 720,
      fps: 30,
      // Stored order can differ from playback order after moving clips.
      clips: [
        { ...shot, id: 'v2', start: 9, volume: 0.6, keyframes: [{ time: 1, zoom: 2 }] },
        { ...sound, id: 'a1', start: 0, volume: 0.5 },
        { ...title, id: 't2', start: 6 },
        { ...shot, id: 'v1', start: 1, duration: 3, ramp: [{ time: 2, speed: 2 }] },
        { ...sound, id: 'a2', start: 5 },
        { ...title, id: 't1', start: 1 },
      ],
    },
  }
}

function check(tool: string, args: Record<string, unknown>, expected: (clips: Clip[]) => Clip[]) {
  const project = fixture()
  const original = structuredClone(project)
  const result = edit(project, { tool, args })
  assert.deepEqual(project, original)
  assert.deepEqual(result, { ...original.timeline, clips: expected(original.timeline.clips) })
  assert.deepEqual(validateTimeline({ ...project, timeline: result }), [])
  return { ...project, timeline: result }
}

test('clear_track removes only the named track and preserves media and the other clips', () => {
  for (const track of ['video', 'audio', 'title']) {
    const cleared = check('clear_track', { track }, (clips) => clips.filter((c) => c.track !== track))
    assert.deepEqual(edit(cleared, { tool: 'clear_track', args: { track } }), cleared.timeline)
  }
})

test('shift_track keeps gaps and clip-local automation and rejects the whole shift past zero', () => {
  for (const seconds of [-1, 1.5]) {
    check('shift_track', { track: 'video', seconds }, (clips) =>
      clips.map((c) => (c.track === 'video' ? { ...c, start: c.start + seconds } : c)),
    )
  }
  const project = fixture()
  assert.throws(
    () => edit(project, { tool: 'shift_track', args: { track: 'video', seconds: -1.1 } }),
    /before the timeline starts/,
  )
  assert.deepEqual(project, fixture())
})

test('close_track_gaps respects playback order and optionally keeps the first start time', () => {
  for (const args of [{ track: 'video' }, { track: 'video', preserveLeadingGap: true }]) {
    const start = args.preserveLeadingGap ? 1 : 0
    const packed = check('close_track_gaps', args, (clips) =>
      clips.map((c) => (c.track === 'video' ? { ...c, start: c.id === 'v1' ? start : start + 3 } : c)),
    )
    assert.deepEqual(edit(packed, { tool: 'close_track_gaps', args }), packed.timeline)
  }
})

test('set_track_volume sets absolute camera or soundtrack levels independently', () => {
  for (const args of [
    { track: 'video', volume: 0 },
    { track: 'audio', volume: 1.5 },
  ]) {
    check('set_track_volume', args, (clips) =>
      clips.map((c) => (c.track === args.track ? { ...c, volume: args.volume } : c)),
    )
  }
})

test('bulk edit schemas require an explicit valid target, reject extra keys and allow empty tracks', () => {
  const empty = fixture()
  empty.timeline.clips = []
  for (const [tool, rest] of Object.entries({
    clear_track: {},
    shift_track: { seconds: -3 },
    close_track_gaps: { preserveLeadingGap: true },
    set_track_volume: { volume: 1 },
  })) {
    assert.ok(editTools[tool])
    const schema = editSchemas[tool]
    assert.equal(schema.safeParse(rest).success, false)
    assert.equal(schema.safeParse({ ...rest, track: 'all' }).success, false)
    assert.equal(schema.safeParse({ ...rest, track: 'audio', unknown: true }).success, false)
    assert.deepEqual(edit(empty, { tool, args: { ...rest, track: 'audio' } }), empty.timeline)
  }
  for (const args of [
    { track: 'title', volume: 0 },
    { track: 'video', volume: 4.1 },
  ]) {
    assert.equal(editSchemas.set_track_volume.safeParse(args).success, false)
  }
})
