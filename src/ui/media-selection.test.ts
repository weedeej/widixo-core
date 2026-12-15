import assert from 'node:assert/strict'
import test from 'node:test'
import { pickMedia, toggleVisible } from './media-selection'

test('media picks keep click order through searches and renumber after removal', () => {
  const all = ['a', 'b', 'c', 'd']
  const first = pickMedia([], all, 'c')
  const second = pickMedia(first, all, 'a')
  const third = pickMedia(second, ['d'], 'd')
  assert.deepEqual(third, ['c', 'a', 'd'])
  const remaining = pickMedia(third, ['a', 'b'], 'a')
  assert.deepEqual(remaining, ['c', 'd'])
  assert.deepEqual(pickMedia(remaining, all, 'a'), ['c', 'd', 'a'])
  assert.deepEqual(pickMedia(remaining, all, 'missing'), remaining)
  assert.deepEqual(second, ['c', 'a'])
})

test('shift selection follows the gesture and select all only toggles visible sources', () => {
  const all = ['a', 'b', 'c', 'd']
  assert.deepEqual(pickMedia(['b', 'd'], all, 'a', true), ['b', 'd', 'c', 'a'])
  assert.deepEqual(pickMedia(['a'], all, 'c', true), ['a', 'b', 'c'])
  assert.deepEqual(pickMedia(['a'], ['b', 'd'], 'd', true), ['a', 'd'])
  const selected = toggleVisible(['d', 'b'], ['a', 'b', 'c'])
  assert.deepEqual(selected, ['d', 'b', 'a', 'c'])
  assert.deepEqual(toggleVisible(selected, ['a', 'c']), ['d', 'b'])
  assert.deepEqual(toggleVisible(selected, all), [])
})
