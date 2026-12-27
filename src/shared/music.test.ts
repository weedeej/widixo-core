import assert from 'node:assert/strict'
import test from 'node:test'
import { musicSettings } from './music'

const suggest = (prompt: string) => musicSettings({ prompt })

test('pace responds to phrasing, degree and negation relative to the style', () => {
  assert.deepEqual(suggest('unhurried lo-fi'), suggest('slow lofi'))
  for (const style of ['funk', 'lo-fi']) {
    const tempos = ['slow', 'not too fast', '', 'a little faster', 'brisk', 'very fast'].map(
      (pace) => suggest(pace + ' ' + style).bpm,
    )
    assert.ok(
      tempos.every((tempo, i) => !i || tempo > tempos[i - 1]),
      String(tempos),
    )
  }
})

test('mixed directions combine dynamics, instruments and mood', () => {
  const mixed = suggest('slow but powerful strings, hopeful without being dark')
  const plain = suggest('strings')
  assert.equal(mixed.style, 'cinematic')
  assert.equal(mixed.mode, 'major')
  assert.ok(mixed.bpm < plain.bpm)
  assert.ok(mixed.intensity > plain.intensity)
  assert.equal(suggest('slap bass without synths').style, 'funk')
  assert.equal(suggest('piano with a strong electronic beat').style, 'electronic')
  assert.ok(suggest('very gentle').intensity < suggest('slightly gentle').intensity)
})

test('explicit prompt settings take precedence over cues and controls take precedence over both', () => {
  const prompt = 'brisk at 97 BPM, dark ambient in D♭ major, 7/8, intensity 25%'
  assert.deepEqual(suggest(prompt), {
    style: 'cinematic',
    bpm: 97,
    mode: 'major',
    key: 'C#',
    meter: 7,
    intensity: 0.25,
  })
  const manual = { style: 'lofi', bpm: 84, key: 'D', mode: 'minor', intensity: 0, meter: 5 } as const
  assert.deepEqual(musicSettings({ prompt, ...manual }), manual)
})

test('natural tempo and key phrases leave gentle energy intact', () => {
  const result = suggest('gentle energy in F# at 103 beats a minute')
  assert.equal(result.key, 'F#')
  assert.equal(result.bpm, 103)
  assert.equal(result.intensity, suggest('gentle').intensity)
  assert.equal(suggest('Epic trailer in a different style').key, 'B')
})
