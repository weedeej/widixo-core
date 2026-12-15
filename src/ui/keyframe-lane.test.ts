import assert from 'node:assert/strict'
import test from 'node:test'
import type { Clip } from '../shared/model'
import { keyframeLane } from './keyframe-lane'

const clip: Clip = {
  id: 'first',
  track: 'video',
  start: 2,
  duration: 3,
  sourceIn: 9,
  speed: 2,
  volume: 1,
  keyframes: [
    { time: 0, zoom: 1 },
    { time: 1, zoom: 1.5 },
    { time: 3, zoom: 2 },
  ],
}

test('keyframes use timeline seconds and previews follow moves but stay anchored during trims', () => {
  const layout = (start: number, duration: number) =>
    keyframeLane([clip], 80, 24, { id: clip.id, start, duration })
  const moved = layout(4, 3)
  assert.deepEqual(moved.spans, [{ id: 'first', left: 320, width: 240 }])
  assert.deepEqual(
    moved.groups.flat().map((p) => p.left),
    [320, 400, 560],
  )
  assert.deepEqual(
    layout(3, 2)
      .groups.flat()
      .map((p) => p.time),
    [3, 5],
  )
  assert.deepEqual(
    layout(2, 1)
      .groups.flat()
      .map((p) => p.time),
    [2, 3],
  )
  assert.deepEqual(
    layout(1, 4)
      .groups.flat()
      .map((p) => p.time),
    [2, 3, 5],
  )
})

test('zoom separates dense keyframes and both sides of a shared cut remain selectable', () => {
  const clips = [{ ...clip, id: 'next', start: 5 }, clip]
  const close = keyframeLane(clips, 20, 32)
  assert.deepEqual(
    close.groups.map((g) => g.length),
    [2, 3, 1],
  )
  const expanded = keyframeLane(clips, 100, 32)
  assert.deepEqual(
    expanded.groups.map((g) => g.length),
    [1, 1, 2, 1, 1],
  )
  assert.deepEqual(
    expanded.groups[2].map((p) => [p.clip.id, p.time, p.zoom]),
    [
      ['first', 5, 2],
      ['next', 5, 1],
    ],
  )
})
