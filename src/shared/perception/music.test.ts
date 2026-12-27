import assert from 'node:assert/strict'
import test from 'node:test'
import type { Media } from '../model'
import { sampleRate } from './audio'
import { measureAudio } from './music'

async function analyze(duration: number, pulse: (frame: number) => number) {
  const media: Media = {
    id: 'click',
    name: 'click',
    path: '',
    kind: 'audio',
    duration,
    width: 0,
    height: 0,
    fps: 0,
    hasAudio: true,
  }
  const { music } = await measureAudio(media, async (_, sample) => {
    for (let i = 0; i < duration * sampleRate; i++) {
      const frame = Math.floor((i * 100) / sampleRate)
      sample(pulse(frame) * Math.sin((2 * Math.PI * 100 * i) / sampleRate), i)
    }
  })
  return music
}

test('three-beat accents retain their pickup across analysis windows', async () => {
  const music = await analyze(18, (frame) => (frame % 50 ? 0 : frame % 150 === 50 ? 1 : 0.4))
  assert.equal(music.meter, 3)
  assert.deepEqual(
    music.downbeats,
    Array.from({ length: 12 }, (_, i) => 0.5 + 1.5 * i),
  )
})

test('uniform attacks establish a pulse without inventing a meter', async () => {
  const music = await analyze(8, (frame) => (frame % 50 ? 0 : 1))
  assert.equal(music.beats.length, 16)
  assert.equal(music.meter, undefined)
  assert.deepEqual(music.downbeats, [])
})

test('late changes of grouping follow the new accents at unchanged tempo', async () => {
  const music = await analyze(63, (frame) => {
    if (frame % 50) return 0
    return frame % (frame < 4800 ? 150 : 250) === 0 ? 1 : 0.4
  })
  assert.equal(music.meter, undefined)
  assert.deepEqual(music.downbeats.slice(-6), [50, 52.5, 55, 57.5, 60, 62.5])
})

test('the final passage contributes its own beats, downbeats and energy section', async () => {
  const music = await analyze(64, (frame) => {
    if (frame < 4800) return frame % 50 ? 0 : frame % 150 ? 0.04 : 0.1
    return frame % 40 ? 0 : frame % 120 ? 0.4 : 1
  })
  assert.equal(music.meter, 3)
  assert.deepEqual(music.beats.slice(-4), [62.4, 62.8, 63.2, 63.6])
  assert.deepEqual(music.downbeats.slice(-3), [61.2, 62.4, 63.6])
  assert.equal(music.sections.at(-1)?.start, 48)
  assert.equal(music.sections.at(-1)?.end, 64)
})
