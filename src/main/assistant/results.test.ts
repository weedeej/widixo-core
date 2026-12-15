import test from 'node:test'
import assert from 'node:assert/strict'
import { Results, feedback } from './results'

test('long analysis results keep their structure and the agent can read the last sample', () => {
  const results = new Results()
  const bands = Array.from({ length: 1024 }, (_, i) => ({ bass: 0.4, mid: 0.2, high: i / 1024 }))
  const response = JSON.parse(
    results.format({ bpm: 120, bands, sections: [{ label: 'high', start: 9, end: 30 }] }),
  )
  assert.equal(response.bpm, 120)
  assert.equal(response.sections[0].start, 9)
  const { resultId, path } = response.bands
  const page = results.read({ resultId, path, offset: 1020 })
  assert.deepEqual(page.items, bands.slice(-4))
  assert.equal(page.next, null)
})

test('media errors do not send private directory names to the editing model', () => {
  for (const error of [
    'ENOENT: open C:\\Private\\clip.mp4',
    'ffmpeg failed: /home/Private/clip',
    'Error opening /Private/movie.mov',
  ]) {
    assert.doesNotMatch(feedback(new Error(error)), /Private/)
  }
  assert.match(feedback(new Error('Shot overlaps another video clip')), /overlaps/)
})
