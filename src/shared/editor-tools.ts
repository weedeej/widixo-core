import { z } from 'zod'
import type { EditorView } from './bridge'
import {
  assertReusable,
  templateDirection,
  captureLibraries,
  directionSchema,
  requiredLibrariesSchema,
  type Direction,
} from './direction'
import {
  durationOf,
  trackIdOf,
  tracksOf,
  type Clip,
  type Command,
  type Media,
  type Timeline,
} from './model'
import { edit, editSchemas, editTools, evaluateSync, validateTimeline } from './edit'
import { editableTrack } from './edit/operation'
import { scoreSchema } from './synth/score'
import { contextTools, type SourceContext } from './perception/context'
import { graphicsTools, productionTools, type ProductionSession } from './production-session'
import { reconcileCuts } from './production'
import type { Store } from './store'

const id = z.string().min(1)
const name = z.string().trim().min(1).max(80)
const source = { mediaId: id }
const trackEdits = new Set(['clear_track', 'shift_track', 'close_track_gaps', 'set_track_volume'])
export const trackInstructions = `Tracks are listed top to bottom. Use get_timeline to resolve trackId from the current cut or draft. Several tracks can share a type. Use the exact ID for insertions, moves and whole-track edits. Clips may overlap across tracks. Ripple only affects the target track. The top visible video plays under all visible titles. Sound mixes from every unmuted video and audio track, even when its picture is hidden or covered. Respect locks. Use newTrack on an insertion for a separate layer. Empty extra tracks stay available by ID and appear in the editor once populated. Use set_beat_track to choose the beat reference.`

function describeClip(clip: Clip) {
  return { ...clip, trackId: trackIdOf(clip) }
}

// Resolve implicit legacy IDs for the assistant without migrating saved edits or undo history.
export function timelineForAssistant(timeline: Timeline) {
  return { ...timeline, tracks: tracksOf(timeline), clips: timeline.clips.map(describeClip) }
}

export function tool(description: string, shape: z.ZodRawShape = {}) {
  return { description, schema: z.strictObject(shape) }
}
export type ToolCatalog = Record<string, { description: string; schema: z.ZodType }>
export const editorTools: ToolCatalog = {
  ...contextTools,
  ...productionTools,
  inspect_media: tool('List project sources and context. Pass mediaId to see full cached analysis.', {
    mediaId: id.optional(),
  }),
  inspect_frames: tool('See a labeled storyboard, optionally at up to six timestamps in seconds.', {
    ...source,
    times: z.array(z.number().nonnegative()).min(1).max(6).optional(),
  }),
  generate_music: {
    description:
      'Compose a local instrumental WAV in Media. Pass the music description as prompt. Use musical judgment to translate the mood and scene into style, bpm, meter (beats per bar), key, mode and intensity. Preserve explicit user settings, including zero intensity. Controls override prompt cues. Key and mode default to auto. Use add_audio_track with the returned mediaId.',
    schema: scoreSchema,
  },
  analyze_music: tool(
    'Estimate tempo, beats, downbeats, energy, frequency bands, transients and sections.',
    source,
  ),
  detect_beats: tool('Get detected beats in source seconds.', source),
  detect_downbeats: tool('Get estimated downbeats in source seconds.', source),
  get_timeline: tool(
    'Read tracks in top-to-bottom order, their IDs, names and settings, all clips with trackId, canvas, duration and saved checkpoint IDs.',
  ),
  evaluate_sync: tool('Measure edit timing against the analyzed music track.'),
  validate_timeline: tool('Check layout, sources, times and effects.'),
  render_frame: tool('See the actual composite frame at timeline time.', {
    time: z.number().nonnegative(),
  }),
  undo: tool('Undo the previous timeline operation.'),
  redo: tool('Redo one undone operation.'),
  checkpoint: tool('Keep a named restorable copy of the timeline.', { name }),
  restore_checkpoint: tool('Restore a saved checkpoint.', { id }),
  list_templates: tool('List reusable creative direction templates.'),
  search_templates: tool('Find creative templates by name.', { query: name }),
  inspect_template: tool('Read the creative rules of a saved template.', { templateId: id }),
  save_template: tool(
    'Save the current cut’s reusable creative decisions as a new template when requested. Include only supplied decisions. Ask about missing choices.',
    { name, direction: directionSchema.partial().optional() },
  ),
  rename_project: tool('Rename the current project on user request.', { name }),
  show_editor: tool(
    'Show the requested Widixo view, seek, inspect a clip or select ordered library media. Never open settings or external applications.',
    {
      panel: z.enum(['assistant', 'library', 'inspector', 'timeline']).optional(),
      dialog: z.enum(['story', 'history', 'canvas', 'export', 'discover']).optional(),
      time: z.number().nonnegative().optional(),
      clipId: id.optional(),
      mediaIds: z.array(id).max(2000).optional(),
    },
  ),
}
for (const [key, schema] of Object.entries(editSchemas)) {
  editorTools[key] = { schema, description: (editTools as Record<string, string>)[key] }
}
// Desktop and its paired clients opt in. The standalone browser keeps the
// shared save tool and never advertises the host's library support.
export const templateTools: ToolCatalog = {
  ...graphicsTools,
  save_template: tool(
    'Create a reusable template on request. Include supplied decisions or use recorded direction. Ask about missing choices. Include required libraries by npm name and exact version. Omit requiredLibraries to inherit the cut’s pins, or use [] for none.',
    {
      name,
      direction: directionSchema.partial().optional(),
      requiredLibraries: requiredLibrariesSchema.optional(),
    },
  ),
  update_template: tool(
    'On request, edit a saved template in place. Inspect it first and send its templateId, current version and only the fields to change. Omitted fields stay intact. requiredLibraries replaces the full list of exact npm pins, [] clears it. Save a copy of built-in templates instead.',
    {
      templateId: id,
      version: z.int().positive(),
      name: name.optional(),
      direction: directionSchema.partial().optional(),
      requiredLibraries: requiredLibrariesSchema.optional(),
    },
  ),
}
export const extraction = new Set([
  'inspect_media',
  'inspect_frames',
  'get_timeline',
  'render_frame',
  'evaluate_sync',
  'set_direction',
])
export function toolDefinitions(catalog: ToolCatalog, extractOnly = false) {
  return Object.entries(catalog)
    .filter(([key]) => !extractOnly || extraction.has(key))
    .map(([name, { description, schema }]) => {
      const { $schema, ...inputSchema } = z.toJSONSchema(schema, { io: 'input' })
      return { type: 'function', name, description, inputSchema }
    })
}
export function mediaSummary(m: Media) {
  return {
    id: m.id,
    name: m.name,
    kind: m.kind,
    duration: m.duration,
    width: m.width,
    height: m.height,
    fps: m.fps,
    hasAudio: m.hasAudio,
    context: m.context,
    bpm: m.music?.bpm,
    scenes: m.scenes?.length,
    hasTranscript: !!m.transcript,
  }
}

export interface Result {
  data: unknown
  images?: string[]
  file?: string
  delivered?: () => void
}

// Native and browser assistants edit exactly the same timeline, history,
// template and storyboard model. Media I/O stays in the runtime adapters.
export async function executeEditorTool(
  session: {
    store: Store
    production: ProductionSession
    extractOnly: boolean
    context?: SourceContext
    suggestion?: Direction
    show?: (value: EditorView) => void
    media(id: string): Media
  },
  command: Command,
  a: Record<string, any>,
  signal: AbortSignal,
): Promise<Result | undefined> {
  const { store, production, context } = session
  const { project } = production
  const key = command.tool
  if (Object.hasOwn(contextTools, key)) {
    if (!context) throw new Error('Context discovery requires an active editing assistant.')
    switch (key) {
      case 'survey_sources':
        return context.survey(signal)
      case 'inspect_ranges':
        return context.inspect(contextTools.inspect_ranges.schema.parse(a), signal)
      case 'record_context':
        return context.record(contextTools.record_context.schema.parse(a))
      case 'recall_context':
        return context.recall(contextTools.recall_context.schema.parse(a))
    }
  }
  if (
    (production.active || production.selection) &&
    [
      'undo',
      'redo',
      'restore_checkpoint',
      'render_final',
      'export_otio',
      'apply_storyboard',
      'generate_music',
    ].includes(key)
  )
    throw new Error('The project is protected while preparing a rough cut. Finish the review first.')
  const commit = async (t: Timeline) => {
    const evidence = await context?.check(
      t,
      project.timeline,
      production.active ? store.story?.context : undefined,
    )
    signal.throwIfAborted()
    production.commit(t, evidence)
    if (production.active) {
      // A film may have hundreds of shots. A single overlay should cost
      // only its own result, including new IDs needed for later adjustments.
      const previous = new Map(project.timeline.clips.map((c) => [c.id, c]))
      const changed = t.clips.filter((c) => JSON.stringify(previous.get(c.id)) !== JSON.stringify(c))
      const remaining = new Set(t.clips.map((c) => c.id))
      const removed = [...previous.keys()].filter((id) => !remaining.has(id))
      return {
        data: {
          revision: store.requireStory().revision,
          duration: durationOf(t),
          changed: changed.map(describeClip),
          removed,
          ...(JSON.stringify(t.tracks) !== JSON.stringify(project.timeline.tracks) && {
            tracks: tracksOf(t),
          }),
          ...(t.beatTrackId !== project.timeline.beatTrackId && { beatTrackId: t.beatTrackId ?? null }),
        },
      }
    }
    return { data: { ...timelineForAssistant(t), duration: durationOf(t) } }
  }
  if (Object.hasOwn(editSchemas, key)) {
    const timeline = edit(project, command)
    reconcileCuts(project.timeline, timeline)
    if (!trackEdits.has(key)) return commit(timeline)
    // Keep a whole-track edit to one history entry and one small tool result.
    const trackId = a.trackId ?? a.track
    const remaining = new Map(
      timeline.clips.filter((c) => trackIdOf(c) === trackId).map((c) => [c.id, c]),
    )
    const affected = project.timeline.clips.filter((c) => {
      if (trackIdOf(c) !== trackId) return false
      const next = remaining.get(c.id)
      return !next || next.start !== c.start || next.volume !== c.volume
    }).length
    production.commit(timeline)
    return { data: { ...a, affected, clipCount: remaining.size, duration: durationOf(timeline) } }
  }
  switch (key) {
    case 'show_editor': {
      if (!session.show) throw new Error('The editor is not connected.')
      const clip = store.project.timeline.clips.find((c) => c.id === a.clipId)
      if (a.clipId && !clip) throw new Error('Choose a clip on the live timeline.')
      const ids = new Set(store.project.media.map((m) => m.id))
      const selected = a.mediaIds as string[] | undefined
      if (
        selected?.some((id) => !ids.has(id)) ||
        (selected && new Set(selected).size !== selected.length)
      )
        throw new Error('Choose available media without duplicates.')
      if (a.dialog === 'story') store.requireStory()
      session.show({
        projectId: store.project.id,
        panel: a.panel ?? (clip ? 'inspector' : selected ? 'library' : undefined),
        dialog: a.dialog,
        time: a.time ?? clip?.start,
        clipId: a.clipId,
        mediaIds: selected,
      })
      return { data: { shown: true } }
    }
    case 'save_template': {
      if (!a.direction && !project.timeline.clips.length)
        throw new Error('Choose a cut with clips to save.')
      const direction = templateDirection(project.timeline, a.direction)
      if (production.active) assertReusable(project, [a.name, ...Object.values(direction)])
      const templateId = store.saveDirection({
        name: a.name,
        direction,
        requiredLibraries: a.requiredLibraries ?? captureLibraries(project),
      })
      return { data: { id: templateId, name: a.name, version: 1 } }
    }
    case 'update_template': {
      const current = store.directions.find((template) => template.id === a.templateId)
      if (!current) throw new Error('Unknown creative template.')
      if (!a.name && !Object.keys(a.direction ?? {}).length && !a.requiredLibraries)
        throw new Error('Provide a name, direction changes or required libraries to update.')
      const name = a.name ?? current.name
      const direction: Direction = { ...current.direction, ...a.direction }
      if (production.active) assertReusable(project, [name, ...Object.values(direction)])
      const id = store.saveDirection({
        id: current.id,
        version: a.version,
        name,
        direction,
        requiredLibraries: a.requiredLibraries,
      })
      return { data: { id, name, version: current.version + 1 } }
    }
    case 'rename_project':
      store.rename(a.name)
      return { data: { name: a.name } }
    case 'set_renderer':
      if (a.renderer === 'quick' && project.timeline.clips.some((c) => c.scene || c.envelope?.length))
        throw new Error('Layered scenes and volume automation require Production.')
      return commit({ ...project.timeline, renderer: a.renderer })
    case 'draft_graphics': {
      const plan = graphicsTools.draft_graphics.schema.parse(a)
      const draft = production.prepareGraphics(plan)
      if (context) draft.context = await context.plan(draft.timeline, plan.story)
      signal.throwIfAborted()
      store.stage(draft)
      return production.resume()
    }
    case 'draft_storyboard': {
      const plan = productionTools.draft_storyboard.schema.parse(a)
      if (!context) return production.plan(plan)
      const draft = production.prepare(plan)
      draft.context = await context.plan(draft.timeline, plan.story)
      signal.throwIfAborted()
      store.stage(draft)
      return production.resume()
    }
    case 'open_storyboard':
      return production.resume()
    case 'set_direction':
      if (session.extractOnly) {
        const proposal = directionSchema.parse(a)
        assertReusable(store.project, Object.values(proposal))
        session.suggestion = proposal
        return { data: { suggested: true } }
      }
      return production.direction(a)
    case 'explain_scene': {
      const t = structuredClone(project.timeline)
      const c = t.clips.find((c) => c.id === a.clipId && c.track === 'video')
      if (!c) throw new Error('Choose an existing video shot.')
      editableTrack(t, trackIdOf(c))
      c.decision = { role: a.role, reason: a.reason }
      production.commit(t)
      return { data: c.decision }
    }
    case 'inspect_media': {
      if (!a.mediaId) return { data: production.pool.map(mediaSummary) }
      // A browser source may also carry local annotation metadata and storage
      // keys. Only send intended source fields and cached measurements.
      const media = session.media(a.mediaId)
      const { music, motion, transcript, scenes } = media
      return { data: { ...mediaSummary(media), music, motion, transcript, scenes } }
    }
    case 'get_timeline':
      return {
        data: {
          ...timelineForAssistant(project.timeline),
          duration: durationOf(project.timeline),
          checkpoints: production.selection || production.active ? [] : store.snapshot.checkpoints,
        },
      }
    case 'validate_timeline':
      return { data: { errors: validateTimeline(project), offline: store.snapshot.missing } }
    case 'evaluate_sync':
      return { data: evaluateSync(project) }
    case 'undo':
    case 'redo':
      store.history(key)
      return { data: timelineForAssistant(store.project.timeline) }
    case 'checkpoint':
      return { data: { id: store.checkpoint(a.name) } }
    case 'restore_checkpoint':
      store.restore(a.id)
      return { data: timelineForAssistant(store.project.timeline) }
    case 'search_templates':
    case 'list_templates':
      return {
        data: store.directions
          .filter((t) => !a.query || t.name.toLowerCase().includes(a.query.toLowerCase()))
          .map(({ id, name, version, requiredLibraries }) => ({
            id,
            name,
            version,
            kind: 'creative',
            ...(requiredLibraries && { requiredLibraries }),
          })),
      }
    case 'inspect_template': {
      const template = store.directions.find((t) => t.id === a.templateId)
      if (!template) throw new Error('Unknown creative template.')
      return { data: template }
    }
  }
}
