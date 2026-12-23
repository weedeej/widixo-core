import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Clip, Timeline } from '../model'
import { audibleTracks, visibleTitles, visualSegments } from './render-plan'

const clip = (
  id: string,
  trackId: string,
  start: number,
  duration: number,
  track: Clip['track'] = 'video',
): Clip => ({ id, track, trackId, start, duration, sourceIn: 0, volume: 1, speed: 1 })

test('stacking follows row order, resumes a covered shot and leaves genuine gaps', () => {
  const timeline: Timeline = {
    width: 160,
    height: 90,
    fps: 30,
    tracks: [
      { id: 'title', name: 'Title', type: 'title' },
      { id: 'hidden', name: 'Hidden', type: 'video', hidden: true },
      { id: 'cutaways', name: 'Cutaways', type: 'video', muted: true },
      { id: 'video', name: 'Original', type: 'video' },
      { id: 'audio', name: 'Audio', type: 'audio' },
    ],
    clips: [
      clip('under', 'video', 1, 5),
      clip('last', 'video', 7, 1),
      clip('hidden', 'hidden', 0, 9),
      clip('second', 'cutaways', 3, 1),
      clip('first', 'cutaways', 2, 1),
    ],
  }
  const picture = () =>
    visualSegments(timeline, 1.5, 7.5).map(({ clip, start, end }) => [clip.id, start, end])
  assert.deepEqual(picture(), [
    ['under', 1.5, 2],
    ['first', 2, 3],
    ['second', 3, 4],
    ['under', 4, 6],
    ['last', 7, 7.5],
  ])
  const tracks = timeline.tracks!
  ;[tracks[2], tracks[3]] = [tracks[3], tracks[2]]
  assert.deepEqual(picture(), [
    ['under', 1.5, 6],
    ['last', 7, 7.5],
  ])
})

test('title paint order and audible tracks respect independent visibility and mute states', () => {
  const timeline: Timeline = {
    width: 160,
    height: 90,
    fps: 30,
    tracks: [
      { id: 'title', name: 'Title', type: 'title' },
      { id: 'caption', name: 'Caption', type: 'title' },
      { id: 'notes', name: 'Notes', type: 'title', hidden: true },
      { id: 'cutaways', name: 'Cutaways', type: 'video', muted: true },
      { id: 'video', name: 'Video', type: 'video', hidden: true },
      { id: 'audio', name: 'Dialogue', type: 'audio' },
      { id: 'music', name: 'Music', type: 'audio' },
      { id: 'scratch', name: 'Scratch', type: 'audio', muted: true },
    ],
    clips: [
      clip('title', 'title', 0, 2, 'title'),
      clip('notes', 'notes', 0, 2, 'title'),
      clip('caption', 'caption', 1, 1, 'title'),
      clip('cut', 'cutaways', 0, 2),
      clip('interview', 'video', 0, 2),
      clip('later', 'audio', 1, 1, 'audio'),
      clip('earlier', 'audio', 0, 1, 'audio'),
      clip('music', 'music', 0, 2, 'audio'),
      clip('scratch', 'scratch', 0, 2, 'audio'),
    ],
  }
  assert.deepEqual(
    visibleTitles(timeline).map((c) => c.id),
    ['caption', 'title'],
  )
  assert.deepEqual(
    audibleTracks(timeline).map((row) => row.map((c) => c.id)),
    [['interview'], ['earlier', 'later'], ['music']],
  )
})
