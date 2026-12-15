import { z } from 'zod'
import type { Project, Track } from '../model'

export function command<S extends z.ZodRawShape>(
  shape: S,
  description: string,
  apply: (project: Project, args: z.infer<z.ZodObject<S>>) => void,
) {
  const schema = z.strictObject(shape)
  return {
    schema,
    description: `(${Object.keys(shape).join(', ')}) ${description}`,
    run: (project: Project, args: unknown) => apply(project, schema.parse(args)),
  }
}

export function findClip(project: Project, id: string, track?: Track) {
  const clip = project.timeline.clips.find((c) => c.id === id)
  if (!clip) throw new Error(`Unknown clip ${id}`)
  if (track && clip.track !== track) throw new Error(`Choose a ${track} clip`)
  return clip
}
