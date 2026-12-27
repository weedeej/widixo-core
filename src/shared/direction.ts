import { z } from 'zod'
import { libraryRequirementSchema, type LibraryRequirement } from './extensions'
import { clipMediaIds, durationOf, type Timeline, type Project } from './model'
import { audibleTracks, visibleTitles, visualSegments } from './edit/render-plan'

// Guidance can reference sources. The underlying media and shot evidence stay in the project.
const rule = z.string().trim().max(500)
const rules = (rule: z.ZodString) =>
  z.strictObject({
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
export const timelineDirectionSchema = rules(rule)
export const directionSchema = rules(rule.min(1))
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
export const requiredLibrariesSchema = z
  .array(libraryRequirementSchema)
  .refine(
    (libraries) => new Set(libraries.map((item) => item.name)).size === libraries.length,
    'Choose one version of each library.',
  )
export interface CreativeTemplate {
  id: string
  name: string
  version: number
  direction: Direction
  requiredLibraries?: LibraryRequirement[]
}

// Keep the template's original pins and those of compositions actually in the cut.
// Conflicting versions remain visible so the editor can choose which one to keep.
export function captureLibraries({ media, timeline }: Project): LibraryRequirement[] {
  const used = new Set(timeline.clips.flatMap(clipMediaIds))
  const pins = new Map<string, LibraryRequirement>()
  for (const pin of timeline.requiredLibraries ?? []) pins.set(pin.name + '@' + pin.version, pin)
  for (const item of media) {
    if (!used.has(item.id)) continue
    for (const pin of item.requiredLibraries ?? []) pins.set(pin.name + '@' + pin.version, pin)
  }
  return [...pins.values()]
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

const keys = directionSchema.keyof().options

export function missingDirection(direction: Partial<Direction>) {
  return keys.filter((key) => !direction[key]?.trim())
}

export function templateDirection(
  timeline: Pick<Timeline, 'direction'>,
  supplied: Partial<Direction> = {},
): Direction {
  const draft = { ...timeline.direction, ...supplied }
  return Object.fromEntries(keys.map((key) => [key, draft[key] ?? ''])) as Direction
}

export function requireDirection(direction: Partial<Direction>): Direction {
  const missing = missingDirection(direction)
  if (missing.length)
    throw new Error(
      'Ask for the missing creative decisions: ' + missing.map((key) => fields[key]).join(', ') + '.',
    )
  return directionSchema.parse(direction)
}

// Observations are suggestions only. Never use these to fill a template automatically.
export function captureDirection(timeline: Timeline): Direction {
  if (timeline.direction) return { ...timeline.direction }
  const segments = visualSegments(timeline, 0, durationOf(timeline))
  const shots = segments.map((segment) => segment.clip)
  const sound = audibleTracks(timeline)
    .flat()
    .filter((c) => c.volume > 0)
  const titles = visibleTitles(timeline)
  const median = segments.map(({ start, end }) => end - start).sort((a, b) => a - b)[
    Math.floor(shots.length / 2)
  ]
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
    sound: sound.some((c) => c.track === 'audio')
      ? sound.some((c) => c.track === 'video')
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
      (m) => copied(m.context) || m.transcript?.some((line) => copied(line.text, 20)),
    ) ||
    project.timeline.clips.some((clip) => copied(clip.decision?.reason, 20) || copied(clip.text, 20))
  )
    throw new Error(
      'Remove copied project notes, dialogue, shot reasons and titles from reusable guidance.',
    )
}
