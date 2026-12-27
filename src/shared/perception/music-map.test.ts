import assert from 'node:assert/strict'
import test from 'node:test'
import { beatTimes, edit, evaluateSync } from '../edit'
import { currentMusic, type Media, type Music, type Project } from '../model'
import { storyboard } from '../production'
import { sampleRate } from './audio'
import { measureAudio } from './music'
import { cuePage, strongest, tempoMap } from './music-map'

test('a late tempo change preserves triple accents across windows and the last partial window', () => {
  const hits = Array.from({ length: 162 }, (_, i) => ({
    frame: i < 120 ? i * 60 : 7200 + (i - 120) * 40,
    weight: i % 3 ? 0.25 : 1,
  }))
  const music: Music = {
    bpm: 100,
    confidence: 0.8,
    beats: [],
    downbeats: [],
    sections: [],
    energy: [],
  }
  const tempo = tempoMap(music, 88.8, hits)
  assert.equal(tempo.find((region) => region.start === 72)?.bpm, 150)
  assert.equal(music.meter, 3)
  assert.deepEqual(music.downbeats.slice(-3), [85.2, 86.4, 87.6])
  assert.equal(music.beats.at(-1), 88.4)
})

const song: Media = {
  id: 'song',
  name: 'Music',
  path: 'song.wav',
  kind: 'audio',
  hasAudio: true,
  width: 0,
  height: 0,
  fps: 0,
  duration: 80,
}

test('a measured grid without clear accents survives persistence and a legacy recording is reanalyzed', async () => {
  const { music } = await measureAudio(song, async (media, sample) => {
    for (let i = 0; i < media.duration * sampleRate; i++)
      sample(i % (sampleRate / 2) < sampleRate / 100 ? 1 : 0, i)
  })
  const persisted = JSON.parse(JSON.stringify({ ...song, music }))
  assert.equal(currentMusic(persisted)?.beats.at(-1), 79.5)
  assert.equal(currentMusic(persisted)?.meter, undefined)
  delete persisted.music.analysis
  persisted.music.downbeats = music.beats.filter((_, i) => i % 4 === 0)
  assert.equal(currentMusic(persisted), undefined)
  persisted.context = 'Widixo instrumental · electronic'
  assert.equal(currentMusic(persisted)?.meter, 4)
})

test('local analysis follows a late accent shift through the final cut on a trimmed soundtrack', async () => {
  // Triple pulse. The quieter ending shifts its accents by one beat.
  const { music, hits } = await measureAudio(song, async (media, sample) => {
    for (let i = 0; i < media.duration * sampleRate; i++) {
      const beat = Math.floor(i / (sampleRate / 2))
      const late = beat >= 120
      const level = (beat % 3 === (late ? 1 : 0) ? 1 : 0.25) * (late ? 0.08 : 1)
      sample(i % (sampleRate / 2) < sampleRate / 100 ? level : 0, i)
    }
  })
  const tempo = tempoMap(music, song.duration, hits)
  const cues = cuePage(
    song,
    {
      music,
      tempo,
      engine: 'Widixo',
      accents: strongest(hits),
      cached: false,
    },
    58,
  )
  assert.equal(cues.meter, 3)
  assert.equal(cues.sections.at(-1)?.start, 60)
  assert.equal(cues.sections.at(-1)?.end, 80)
  assert.equal(music.beats.at(-1), 79.5)
  assert.deepEqual(music.downbeats.slice(-3), [75.5, 77, 78.5])

  const project: Project = {
    id: 'project',
    name: 'Music edit',
    media: [
      { ...song, music },
      {
        id: 'shot',
        name: 'Shot',
        path: 'shot.mp4',
        kind: 'video',
        hasAudio: false,
        width: 1280,
        height: 720,
        fps: 30,
        duration: 80,
      },
    ],
    timeline: { width: 1280, height: 720, fps: 30, clips: [] },
  }
  const shot = { mediaId: 'shot', reason: 'Follow the accents', role: 'scene' }
  project.timeline = storyboard(project, {
    music: { mediaId: song.id, sourceIn: 56 },
    direction: {
      story: 'Music edit',
      opening: 'Wide',
      rhythm: 'On accents',
      framing: 'Center',
      motion: 'Still',
      text: 'None',
      sound: 'Music',
      ending: 'Cut',
      avoid: 'Fades',
    },
    shots: [
      { ...shot, duration: 4.1, endOn: 'section' },
      { ...shot, duration: 18.5, endOn: 'downbeat' },
      { ...shot, duration: 0.8 },
      { ...shot, duration: 0.6 },
    ],
  }).timeline
  assert.equal(beatTimes(project, true).at(-1), 22.5)
  const last = project.timeline.clips.filter((clip) => clip.track === 'video').at(-1)!
  project.timeline = edit(project, { tool: 'snap_to_beat', args: { clipId: last.id } })
  assert.deepEqual(
    evaluateSync(project).cuts.map((cut) => cut.time),
    [4, 22.5, 23.5],
  )
})
