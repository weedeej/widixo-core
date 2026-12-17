import test from 'node:test'
import assert from 'node:assert/strict'
import { previewBuffer } from './preview-buffer'

test('monitor requests the next file before playback reaches it and reuses a pending render', () => {
  const first = { file: 'a', start: 0, length: 13 }
  const second = { file: 'b', start: 13, length: 19 }
  const total = 63.5
  assert.deepEqual(previewBuffer([first], 1, total), { current: first, request: 13 })
  assert.deepEqual(previewBuffer([first], 13, total), { current: undefined, request: 13 })
  assert.deepEqual(previewBuffer([first, second], 12, total), { current: first, request: undefined })
  for (const time of [13, 29.99, 30, 30.01])
    assert.deepEqual(previewBuffer([first, second], time, total), { current: second, request: 32 })
  assert.deepEqual(previewBuffer([first, second], 60, total), { current: undefined, request: 60 })
})

test('a full reviewed movie stays mounted through seeks and the end of the timeline', () => {
  const review = { file: 'review', start: 0, length: 93.125 }
  for (const time of [0, 30, 60, review.length, 12])
    assert.deepEqual(previewBuffer([review], time, review.length), {
      current: review,
      request: undefined,
    })
})
