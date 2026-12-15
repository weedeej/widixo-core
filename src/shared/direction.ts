import { z } from 'zod'
import type { Timeline, Project } from './model'

// Only these editable, generalized principles cross project boundaries. In
// particular, scene decisions and the evidence behind them are project data.
const rule = z.string().trim().min(1).max(500)
export const directionSchema = z.strictObject({
  story: rule,
  opening: rule,
  rhythm: rule,
  framing: rule,
  motion: rule,
  text: rule,
  sound: rule,
  ending: rule,
  avoid: rule,
})
export type Direction = z.infer<typeof directionSchema>
export const fields = {
  story: 'Story & selection',
  opening: 'Opening',
  rhythm: 'Musical timing',
  framing: 'Framing & photos',
  motion: 'Motion & transitions',
  text: 'Typography',
  sound: 'Sound design',
  ending: 'Ending',
  avoid: 'Avoid',
} satisfies Record<keyof Direction, string>
export interface CreativeTemplate {
  id: string
  name: string
  version: number
  direction: Direction
}
export const candid: CreativeTemplate = {
  id: 'candid',
  name: 'Cinematic memories',
  version: 1,
  direction: {
    story:
      'Build around interactions. Match a look, pose or gesture across shots. Keep the action and its reaction together.',
    opening:
      'Begin with a candid moment in progress. Reveal the wider setting on the first strong musical change. A distinctive detail can stand in for an interaction.',
    rhythm:
      'Follow phrases and shifts in energy. Let small runs of notes introduce related images, then hold the last one. Finish a reaction even if the cut misses a beat.',
    framing:
      'Protect faces and the full action. Pair complementary portraits as prints or split screens. Use a single strong shot when a pair adds little.',
    motion:
      'Ease into moving shots, accelerate through travel, then settle at natural speed for the payoff. Prefer matched cuts to decorative transitions.',
    text: 'Use a few expressive words in open space. Add a paper backing if contrast changes. Leave busy shots clean.',
    sound:
      'Lead with music. Briefly dip it under a meaningful laugh, voice or ambient accent if the recording is clean.',
    ending:
      'Return to an earlier detail with new meaning. If there is no callback, let the strongest completed action breathe. Fade picture and sound together.',
    avoid:
      'Repetitive footage, clipped reactions, private documents, arbitrary file order and constant effects.',
  },
}

// Old cuts only supply observable patterns. Unrecorded intent stays empty for
// the editor to fill in, instead of attributing a story to an arrangement of clips.
export function captureDirection(timeline: Timeline): Direction {
  if (timeline.direction) return { ...timeline.direction }
  const clips = timeline.clips
  const shots = clips.filter((c) => c.track === 'video')
  const audio = clips.some((c) => c.track === 'audio')
  const titles = clips.filter((c) => c.track === 'title')
  const median = shots.map((c) => c.duration).sort((a, b) => a - b)[Math.floor(shots.length / 2)]
  const auto = 'Adapt to the new material.'
  return {
    story: auto,
    opening: auto,
    ending: auto,
    rhythm: median
      ? 'Start with holds of about ' +
        Number(median.toFixed(2)) +
        ' seconds. Adjust for the action and musical phrasing.'
      : auto,
    framing: shots.some((c) => c.scene?.layout === 'prints')
      ? 'Arrange related portraits as overlapping prints when they reinforce each other.'
      : shots.some((c) => ['split', 'triptych'].includes(c.scene?.layout ?? ''))
        ? 'Pair related shots side by side where possible.'
        : auto,
    motion: [
      shots.some((c) => c.keyframes?.length) ? 'Use gentle changes in scale.' : '',
      shots.some((c) => c.ramp?.length) ? 'Vary speed to emphasize motion.' : '',
      shots.some((c) => c.transition) ? 'Use fades for a change of scene.' : 'Favor direct cuts.',
    ]
      .filter(Boolean)
      .join(' '),
    text: titles.length
      ? 'Use brief titles, keeping subjects visible.'
      : 'Let the images carry the story without titles when possible.',
    sound: audio
      ? shots.some((c) => c.volume > 0)
        ? 'Balance selected source sounds against a soundtrack.'
        : 'Let the soundtrack lead and mute camera sound.'
      : auto,
    avoid: 'Avoid repeating material without a story reason.',
  }
}

export function assertReusable(project: Project, values: string[]) {
  const normalize = (text: string) => text.toLowerCase().trim().replace(/\s+/g, ' ')
  const proposed = values.map(normalize)
  const copied = (text?: string, min = 10) => {
    if (!text) return false
    const detail = normalize(text)
    return detail.length >= min && proposed.some((value) => value.includes(detail))
  }
  if (
    project.media.some(
      (m) =>
        copied(m.id, 5) ||
        copied(m.path, 5) ||
        copied(m.name, 5) ||
        copied(m.context) ||
        m.transcript?.some((line) => copied(line.text, 20)),
    ) ||
    project.timeline.clips.some((clip) => copied(clip.decision?.reason, 20) || copied(clip.text, 20))
  )
    throw new Error(
      'Remove source names, links, identifiers and copied project details from reusable guidance.',
    )
  for (const text of values) {
    if (
      /(?:[a-z]:[\\/]|file:\/\/|https?:\/\/|\b\d{1,2}:\d{2}(?::\d{2})?\b|\b[\w.-]+\.(?:mov|mp4|jpg|jpeg|png|webp|wav|mp3)\b)/i.test(
        text.replace(/\b(?:9:16|10:16|2:39|4:5|16:10|16:9|21:9)\b/g, ''),
      )
    )
      throw new Error('Remove source names, links, identifiers and timecodes from reusable guidance.')
  }
}
