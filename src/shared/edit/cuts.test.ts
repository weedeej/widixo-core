import assert from 'node:assert/strict'
import test from 'node:test'
import type { Project } from '../model'
import { beatTimes, edit, evaluateSync, sourceTime, validateTimeline, zoomAt } from './index'

test('a ramp ripples the next shot, and splitting preserves source timing and zoom on both sides', () => {
  const project: Project = {
    id: 'edit',
    name: 'Demo',
    media: [
      {
        id: 'v',
        name: 'A',
        path: 'a.mp4',
        kind: 'video',
        hasAudio: true,
        width: 720,
        height: 480,
        fps: 30,
        duration: 20,
      },
    ],
    timeline: { width: 1280, height: 720, fps: 30, clips: [] },
  }
  project.timeline = edit(project, {
    tool: 'insert_clip',
    args: { mediaId: 'v', start: 1, sourceIn: 2, duration: 8 },
  })
  project.timeline = edit(project, { tool: 'insert_clip', args: { mediaId: 'v', duration: 2 } })
  const clipId = project.timeline.clips[0].id
  project.timeline = edit(project, {
    tool: 'add_speed_ramp',
    args: { clipId, points: [{ time: 2, speed: 2 }] },
  })
  project.timeline = edit(project, { tool: 'add_keyframe', args: { clipId, time: 5, zoom: 2 } })
  const [left, right, next] = edit(project, { tool: 'split_clip', args: { clipId, time: 4 } }).clips
  assert.equal(left.duration, 3)
  assert.equal(right.start, 4)
  assert.equal(right.sourceIn, 6)
  assert.equal(sourceTime(left, left.duration), right.sourceIn)
  assert.equal(sourceTime(right, right.duration), 10)
  assert.equal(zoomAt(left, left.duration), 1.6)
  assert.equal(zoomAt(right, 0), 1.6)
  assert.equal(zoomAt(right, right.duration), 2)
  assert.equal(next.start, 6)
  const trimmed = edit(project, { tool: 'trim_clip', args: { clipId, from: 3 } }).clips[0]
  assert.equal(trimmed.start, right.start)
  assert.equal(trimmed.sourceIn, right.sourceIn)
  assert.equal(zoomAt(trimmed, 0), zoomAt(right, 0))
  const extended = edit(project, {
    tool: 'trim_clip',
    args: { clipId, start: 0, duration: 6, sourceIn: 1 },
  }).clips[0]
  assert.equal(sourceTime(extended, 4), right.sourceIn)
  assert.equal(zoomAt(extended, 4), zoomAt(right, 0))
  assert.throws(
    () => edit(project, { tool: 'move_clip', args: { clipId: next.id, start: 3 } }),
    /overlaps/,
  )
  assert.throws(
    () => edit(project, { tool: 'trim_clip', args: { clipId, sourceIn: 18 } }),
    /past the end/,
  )
  assert.equal(project.timeline.clips.length, 2)
  assert.equal(project.timeline.clips[1].start, 6)
  const swapped = edit(project, { tool: 'reorder_clip', args: { clipId, targetId: next.id } })
  assert.equal(swapped.clips.find((c) => c.id === next.id)?.start, 1)
  assert.equal(swapped.clips.find((c) => c.id === clipId)?.start, 3)
  assert.deepEqual(validateTimeline({ ...project, timeline: swapped }), [])
})

test('snapping a cut follows beats from a trimmed, retimed soundtrack without running past source end', () => {
  const project: Project = {
    id: 'edit',
    name: 'Demo',
    media: [
      {
        id: 'song',
        name: 'Music',
        path: 's.wav',
        kind: 'audio',
        hasAudio: true,
        width: 0,
        height: 0,
        fps: 0,
        duration: 12,
        music: {
          bpm: 60,
          beats: [3, 4, 5, 6, 7, 8, 9, 10],
          downbeats: [3, 7],
          energy: [],
          sections: [],
          confidence: 1,
        },
      },
      {
        id: 'v',
        name: 'Shot',
        path: 'v.mp4',
        kind: 'video',
        hasAudio: false,
        width: 480,
        height: 720,
        fps: 30,
        duration: 2.85,
      },
    ],
    timeline: {
      width: 480,
      height: 720,
      fps: 30,
      clips: [
        {
          id: 'bed',
          track: 'audio',
          mediaId: 'song',
          start: 1,
          sourceIn: 4,
          duration: 4,
          volume: 0.8,
          speed: 2,
          ramp: [{ time: 1, speed: 1 }],
        },
        {
          id: 'a',
          track: 'video',
          mediaId: 'v',
          start: 0,
          sourceIn: 0,
          duration: 2.85,
          speed: 1,
          volume: 1,
        },
        {
          id: 'b',
          track: 'video',
          mediaId: 'v',
          start: 2.85,
          sourceIn: 0,
          duration: 1,
          speed: 1,
          volume: 1,
        },
      ],
    },
  }
  assert.deepEqual(beatTimes(project), [1, 1.5, 2, 3, 4, 5])
  assert.deepEqual(beatTimes(project, true), [3])
  assert.equal(evaluateSync(project).cuts[0].offsetMs, -150)
  project.timeline = edit(project, { tool: 'snap_to_beat', args: { clipId: 'b', downbeats: true } })
  assert.deepEqual(validateTimeline(project), [])
  assert.equal(evaluateSync(project).score, 1)
  assert.equal(project.timeline.clips[1].duration, 3)
  assert.equal(project.timeline.clips[2].start, 3)
})
