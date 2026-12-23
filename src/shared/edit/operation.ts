import { z } from 'zod'
import { trackIdOf, tracksOf, type Project, type Timeline, type Track } from '../model'

export function command<S extends z.ZodRawShape>(
  shape: S,
  description: string,
  apply: (project: Project, args: z.infer<z.ZodObject<S>>) => void,
) {
  return schemaCommand(z.strictObject(shape), description, apply)
}

export function schemaCommand<S extends z.ZodObject>(
  schema: S,
  description: string,
  apply: (project: Project, args: z.infer<S>) => void,
) {
  return {
    schema,
    description: `(${Object.keys(schema.shape).join(', ')}) ${description}`,
    run: (project: Project, args: unknown) => apply(project, schema.parse(args)),
  }
}

export function findTrack(timeline: Timeline, id: string, type?: Track) {
  const track = tracksOf(timeline).find((t) => t.id === id)
  if (!track) throw new Error(`Unknown track ${id}`)
  if (type && track.type !== type) throw new Error(`Choose a ${type} track`)
  return track
}

export function editableTrack(timeline: Timeline, id: string, type?: Track) {
  const track = findTrack(timeline, id, type)
  if (track.locked) throw new Error(`${track.name} is locked. Unlock it before editing.`)
  return track
}

export function findClip(project: Project, id: string, track?: Track) {
  const clip = project.timeline.clips.find((c) => c.id === id)
  if (!clip) throw new Error(`Unknown clip ${id}`)
  if (track && clip.track !== track) throw new Error(`Choose a ${track} clip`)
  editableTrack(project.timeline, trackIdOf(clip), clip.track)
  return clip
}
