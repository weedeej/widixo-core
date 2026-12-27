import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeVideoAt,
  titleLayout,
  trackIdOf,
  tracksOf,
  visibleTracks,
  type Clip,
  type Project,
} from '../model'
import {
  beatTimes,
  beatTrackOf,
  edit,
  editSchemas,
  editTools,
  evaluateSync,
  toOtio,
  validateTimeline,
} from './index'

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

function run(project: Project, tool: string, args: Record<string, unknown>) {
  project.timeline = edit(project, { tool, args })
}

test('only original tracks remain visible when additional tracks empty, including after reload', () => {
  const p = fixture()
  const visible = () => visibleTracks(p.timeline).map((t) => t.id)
  const original = ['title', 'video', 'audio']
  assert.deepEqual(visible(), original)
  for (const type of original) {
    run(p, 'add_track', { type, name: 'Extra ' + type })
    assert.deepEqual(visible(), original)
    const id = tracksOf(p.timeline).find((t) => t.name === 'Extra ' + type)!.id
    const clipId = p.timeline.clips.find((c) => c.track === type)!.id
    run(p, 'move_clip', { clipId, trackId: id, start: 1 })
    assert.equal(visible().includes(id), true)
    run(p, 'clear_track', { trackId: type })
    assert.equal(visible().includes(type), true)
    run(p, 'clear_track', { trackId: id })
    assert.deepEqual(visible(), original)
  }
  p.timeline = JSON.parse(JSON.stringify(p.timeline))
  assert.equal(p.timeline.clips.length, 0)
  assert.deepEqual(visible(), original)
  const audio = tracksOf(p.timeline).find((t) => t.name === 'Extra audio')!
  run(p, 'add_audio_track', { mediaId: 'source', trackId: audio.id })
  assert.deepEqual(visible(), [...original, audio.id])
  run(p, 'remove_track', { trackId: audio.id })
  assert.deepEqual(visible(), original)
  assert.throws(() => run(p, 'remove_track', { trackId: 'video' }), /original/)
})

test('overlapping video follows stack order through cuts, visibility changes and reusing a vacant row', () => {
  const p = fixture()
  const insert = { mediaId: 'source', start: 2, duration: 1, newTrack: true }
  run(p, 'insert_clip', insert)
  const cutaway = p.timeline.clips.at(-1)!
  const trackId = trackIdOf(cutaway)
  assert.equal(activeVideoAt(p.timeline, 2)?.id, cutaway.id)
  assert.equal(activeVideoAt(p.timeline, 3)?.id, 'v1')
  assert.deepEqual(
    evaluateSync(p).cuts.map((c) => c.time),
    [1, 2, 3, 9],
  )
  const reveal = evaluateSync(p).cuts.find((c) => c.time === 3)!
  assert.equal(reveal.clipId, cutaway.id)
  assert.equal(reveal.edge, 'end')
  run(p, 'update_track', { trackId, hidden: true })
  assert.equal(activeVideoAt(p.timeline, 2)?.id, 'v1')
  run(p, 'update_track', { trackId, hidden: false })
  run(p, 'reorder_track', { trackId, targetId: 'video' })
  assert.equal(activeVideoAt(p.timeline, 2)?.id, 'v1')
  run(p, 'clear_track', { trackId })
  run(p, 'insert_clip', insert)
  assert.equal(activeVideoAt(p.timeline, 2)?.id, p.timeline.clips.at(-1)!.id)
  assert.equal(visibleTracks(p.timeline).filter((t) => t.type === 'video').length, 2)
})

test('moves, ripple, split and bulk edits stay on one track and locks protect both ends of a move', () => {
  const p = fixture()
  run(p, 'add_track', { type: 'video', clipId: 'v2', name: 'Cutaways' })
  const trackId = trackIdOf(p.timeline.clips[0])
  const primary = p.timeline.clips.find((c) => c.id === 'v1')
  run(p, 'move_clip', { clipId: 'v2', start: 1 })
  run(p, 'insert_clip', { mediaId: 'source', trackId, start: 1, duration: 1, ripple: true })
  run(p, 'split_clip', { clipId: 'v2', time: 3 })
  run(p, 'shift_track', { trackId, seconds: 1 })
  run(p, 'set_track_volume', { trackId, volume: 0.5 })
  run(p, 'update_track', { trackId, muted: true, locked: true })
  assert.deepEqual(
    p.timeline.clips.find((c) => c.id === 'v1'),
    primary,
  )
  assert.deepEqual(
    p.timeline.clips.filter((c) => trackIdOf(c) === trackId).map((c) => [c.start, c.volume]),
    [
      [3, 0.5],
      [4, 0.5],
      [2, 0.5],
    ],
  )
  const before = structuredClone(p)
  assert.throws(() => run(p, 'clear_track', { track: 'video' }), /trackId/)
  assert.throws(() => run(p, 'move_clip', { clipId: 'v1', start: 8, trackId }), /locked/)
  assert.throws(() => run(p, 'move_clip', { clipId: 'v2', start: 8, trackId: 'video' }), /locked/)
  assert.throws(() => run(p, 'clear_timeline', {}), /Unlock/)
  assert.throws(() => run(p, 'remove_track', { trackId }), /locked/)
  assert.throws(() => run(p, 'apply_effect', { clipId: 'v2', effect: 'blur' }), /locked/)
  assert.deepEqual(p, before)
  run(p, 'update_track', { trackId, locked: false, muted: false })
  assert.throws(() => run(p, 'move_clip', { clipId: 'v2', start: 1, trackId: 'video' }), /overlaps/)
  assert.throws(() => run(p, 'reorder_clip', { clipId: 'v2', targetId: 'v1' }), /same track/)
  assert.throws(() => run(p, 'move_clip', { clipId: 'v2', start: 8, trackId: 'audio' }), /video track/)
  run(p, 'close_track_gaps', { trackId })
  assert.deepEqual(
    p.timeline.clips.find((c) => c.id === 'v1'),
    primary,
  )
  assert.equal(p.timeline.clips.find((c) => c.id === 'v2')?.start, 1)
})

test('beat markers follow one soundtrack and never leak in from a muted or competing track', () => {
  const p = fixture()
  p.media[0].music = {
    bpm: 60,
    beats: [0.5, 1.5],
    downbeats: [0.5],
    energy: [],
    sections: [],
    confidence: 1,
  }
  run(p, 'add_audio_track', { mediaId: 'source', start: 1, newTrack: true })
  const trackId = trackIdOf(p.timeline.clips.at(-1)!)
  assert.deepEqual(beatTimes(p), [0.5, 1.5, 5.5, 6.5])
  run(p, 'set_beat_track', { trackId })
  assert.equal(beatTrackOf(p)?.id, trackId)
  assert.deepEqual(beatTimes(p), [1.5, 2.5])
  assert.deepEqual(beatTimes(p, true), [1.5])
  run(p, 'update_track', { trackId, muted: true })
  assert.deepEqual(beatTimes(p), [])
  run(p, 'clear_track', { trackId })
  assert.equal(beatTrackOf(p)?.id, 'audio')
  assert.throws(() => run(p, 'set_beat_track', { trackId: 'title' }), /beat track/)
})

test('new overlapping titles take an unoccupied visible position and respect manual placement', () => {
  const p = fixture()
  const original = p.timeline.clips.filter((c) => c.track === 'title')
  const args = { text: 'Heading', start: 1, duration: 2, newTrack: true }
  run(p, 'add_title', args)
  const lower = p.timeline.clips.at(-1)!
  assert.equal(lower.position, 'bottom')
  run(p, 'add_title', args)
  const upper = p.timeline.clips.at(-1)!
  assert.equal(upper.position, 'top')
  run(p, 'update_track', { trackId: lower.trackId, hidden: true })
  run(p, 'add_title', args)
  assert.equal(p.timeline.clips.at(-1)!.position, 'bottom')
  run(p, 'add_title', { ...args, position: 'center' })
  assert.equal(p.timeline.clips.at(-1)!.position, 'center')
  run(p, 'add_title', { ...args, start: 3 })
  assert.equal(p.timeline.clips.at(-1)!.position, undefined)
  run(p, 'update_title', { clipId: upper.id, position: 'center' })
  assert.equal(p.timeline.clips.find((c) => c.id === upper.id)?.position, 'center')
  assert.deepEqual(
    p.timeline.clips.filter((c) => original.some((t) => t.id === c.id)),
    original,
  )
})

test('large multiline titles fit around manual text, reflow on resize and respect locks', () => {
  const p = fixture()
  const args = { start: 12, duration: 2, newTrack: true }
  run(p, 'add_title', { ...args, text: 'Middle', fontSize: 46, position: 'center' })
  const manual = p.timeline.clips.at(-1)!
  run(p, 'add_title', { ...args, text: 'Morning light\nAcross the valley', fontSize: 102 })
  run(p, 'add_title', { ...args, text: 'North\nSouth', fontSize: 102 })
  run(p, 'set_canvas', { width: 960, height: 540 })
  const blocks = p.timeline.clips.slice(-3).map((c) => titleLayout(c, p.timeline))
  assert.deepEqual(blocks[1].lines, ['Morning light', 'Across the valley'])
  const [upper, middle, lower] = blocks.sort((a, b) => a.top - b.top)
  assert.ok(upper.top > 0 && upper.top + upper.blockHeight <= middle.top)
  assert.ok(lower.top >= middle.top + middle.blockHeight && lower.top + lower.blockHeight < 540)
  assert.deepEqual(p.timeline.clips.at(-3), manual)
  const locked = p.timeline.clips.at(-1)!
  run(p, 'update_track', { trackId: locked.trackId, locked: true })
  run(p, 'update_title', { clipId: manual.id, position: 'bottom' })
  assert.deepEqual(p.timeline.clips.at(-1), locked)
  const editable = p.timeline.clips.at(-2)!
  run(p, 'update_title', { clipId: editable.id, position: 'top' })
  run(p, 'set_canvas', { width: 640, height: 720 })
  assert.equal(titleLayout(p.timeline.clips.at(-2)!, p.timeline).top, 72)
})

test('editing wrapped text repacks only concurrent automatic titles', () => {
  const p = fixture()
  run(p, 'set_canvas', { width: 640, height: 480 })
  const args = { start: 12, duration: 2, newTrack: true, fontSize: 90, text: 'North' }
  run(p, 'add_title', args)
  run(p, 'add_title', args)
  const earlier = p.timeline.clips.slice(-2)
  run(p, 'add_title', { ...args, start: 14 })
  run(p, 'add_title', { ...args, start: 14 })
  run(p, 'update_title', { clipId: p.timeline.clips.at(-1)!.id, text: 'WWWWWWWWWW' })
  const [a, b] = p.timeline.clips.slice(-2).map((c) => titleLayout(c, p.timeline))
  assert.equal(b.lines.length, 2)
  assert.ok(a.top + a.blockHeight <= b.top || b.top + b.blockHeight <= a.top)
  assert.deepEqual(p.timeline.clips.slice(-4, -2), earlier)
})

test('title wrapping respects graphemes, blank lines and font advances', () => {
  const canvas = { width: 640, height: 480 }
  const layout = (text: string) => titleLayout({ text, fontSize: 100 }, canvas).lines
  assert.deepEqual(layout('iiiiiiiiii'), ['iiiiiiiiii'])
  assert.deepEqual(layout('你好世界🌳👩‍💻\n\nHi'), ['你好世界🌳', '👩‍💻', '', 'Hi'])
})

test('OTIO separates simultaneous titles, shots and camera sound in bottom-up stack order', () => {
  const p = fixture()
  run(p, 'add_title', { text: 'Overlay', start: 1, newTrack: true })
  run(p, 'insert_clip', { mediaId: 'source', start: 1, newTrack: true })
  const trackId = trackIdOf(p.timeline.clips.at(-1)!)
  run(p, 'update_track', { trackId, name: 'Cutaways', muted: true })
  const rows = toOtio(p).tracks.children
  assert.deepEqual(
    rows.map((t) => t.name),
    ['Audio', 'Video audio', 'Cutaways audio', 'Video', 'Cutaways', 'Titles', 'Titles 2'],
  )
  assert.equal(rows[2].enabled, false)
  assert.equal(rows[4].enabled, true)
  assert.equal(rows[4].children[0].OTIO_SCHEMA, 'Gap.1')
  assert.equal(rows[4].children[1].OTIO_SCHEMA, 'Clip.2')
})

test('saved timelines reject duplicate or missing track IDs, incompatible clips and mixed track groups', () => {
  const p = fixture()
  const [title, video, audio] = tracksOf(p.timeline)
  for (const tracks of [
    [title, video, audio, audio],
    [title, audio],
    [video, title, audio],
  ]) {
    assert.ok(validateTimeline({ ...p, timeline: { ...p.timeline, tracks } }).length)
  }
  for (const trackId of ['unknown', 'audio']) {
    p.timeline.clips[0].trackId = trackId
    assert.ok(validateTimeline(p).length)
  }
})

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
