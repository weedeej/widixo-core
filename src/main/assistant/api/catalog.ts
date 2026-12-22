import { z } from 'zod'
import type { EditorView } from '../../../shared/bridge'
import type { Direction } from '../../../shared/direction'
import { discoveryTools } from '../../../shared/discovery'
import {
  editorTools,
  tool,
  toolDefinitions,
  type Result,
  type ToolCatalog,
} from '../../../shared/editor-tools'
import type { Command, Media } from '../../../shared/model'
import { httpRequestTool } from '../../../shared/http-request'
import { contextTools, type SourceContext } from '../../../shared/perception/context'
import { covered } from '../../../shared/perception/coverage'
import type { ProductionSession } from '../../../shared/production-session'
import type { inspectNative } from './analysis'

// API providers get the same closed set of editor actions on either runtime.
// Runtime adapters own files, rendering, approvals and decoding samples.
export interface ApiTools {
  readonly production: ProductionSession
  context?: SourceContext
  suggestion?: Direction
  show?: (view: EditorView) => void
  allowSheets: boolean
  inspect?: (
    media: Media,
    range: { sourceIn: number; duration: number },
    audioOnly: boolean,
  ) => ReturnType<typeof inspectNative>
  processing?: () => void
  media(id: string): Media
  frames(media: Media, times: number[], signal: AbortSignal): Promise<string[]>
  startAgent(): void
  execute(command: Command, signal: AbortSignal, progress?: (fraction: number) => void): Promise<Result>
}

export const catalog: ToolCatalog = {
  ...editorTools,
  http_request: httpRequestTool,
  ...discoveryTools,
  detect_scenes: tool('Estimate visual cuts in source seconds.', { mediaId: z.string().min(1) }),
  analyze_motion: tool('Estimate visual motion over time.', { mediaId: z.string().min(1) }),
  inspect_frames: {
    ...editorTools.inspect_frames,
    description: 'See up to six source frames in timestamp order. Use time 0 for photos.',
  },
  survey_sources: {
    ...contextTools.survey_sources,
    description:
      'See the next five unexamined visual sources. Each sheet number corresponds to one image. Repeat until remaining is zero before a new film.',
  },
  inspect_ranges: {
    description:
      'Inspect one video interval and its lead-in and follow-through in original source seconds. Each sheet number corresponds to one image. Use shorter ranges for large sources.',
    schema: contextTools.inspect_ranges.schema.extend({
      ranges: contextTools.inspect_ranges.schema.shape.ranges.max(1),
    }),
  },
  inspect_audio: {
    description:
      'Listen to this audio or video excerpt, including dialogue and background sounds. Use original source seconds.',
    schema: contextTools.inspect_ranges.schema.shape.ranges.element,
  },
  render_preview: tool('Render a preview on this device. Optional start time and duration in seconds.', {
    time: z.number().nonnegative().optional(),
    duration: z.number().positive().optional(),
  }),
  export_otio: tool(
    'Export the timeline as OpenTimelineIO on this device only on explicit user request.',
  ),
  render_final: tool('Export the timeline as a movie on this device only on explicit user request.'),
  lock_scene: tool('Lock or unlock one shot of the current rough cut on request.', {
    revision: z.uuid().optional(),
    id: z.string().min(1),
    locked: z.boolean(),
  }),
}

export function dynamicTools(extractOnly = false) {
  return toolDefinitions(catalog, extractOnly)
}

export async function inspectSample(
  tools: ApiTools,
  key: string,
  args: Record<string, any>,
  signal: AbortSignal,
  progress: (fraction: number) => void,
): Promise<Result | undefined> {
  if (!tools.context || !tools.inspect) throw new Error('This action requires a media assistant.')
  const audioOnly = key === 'inspect_audio'
  const { mediaId, sourceIn, duration } = audioOnly ? args : args.ranges[0]
  const media = tools.media(mediaId)
  if (
    (audioOnly ? !media.hasAudio : media.kind !== 'video') ||
    sourceIn + duration > media.duration + 1e-7
  )
    throw new Error('Choose an available stream and interval within the original source.')
  const native = await tools.inspect(media, { sourceIn, duration }, audioOnly)
  signal.throwIfAborted()
  if (tools.media(mediaId).path !== media.path) throw new Error('The source changed. Inspect again.')
  const data = { mediaId, sourceIn, duration, native }
  if (native) {
    // Count only exact source timestamps that made the complete round trip.
    // Deliver the receipt once the editing model receives the observation.
    const receipt = audioOnly
      ? undefined
      : await tools.context.delivery(native.times.map((time) => ({ mediaId, time })))
    if (
      audioOnly ||
      !tools.allowSheets ||
      covered(media, sourceIn, sourceIn + duration, native.times).length
    )
      return { data, ...receipt }
    // A sparse read can answer a question without covering a whole shot.
    // Supply deterministic evidence for the gaps before allowing placement.
    const inspected = await tools.context.inspect(contextTools.inspect_ranges.schema.parse(args), signal)
    return {
      images: inspected.images,
      data: { ...inspected.data, native },
      delivered() {
        inspected.delivered()
        receipt?.delivered()
      },
    }
  }
  if (!audioOnly && !tools.allowSheets)
    throw new Error('This provider could not inspect the requested video interval.')
  tools.processing?.()
  if (audioOnly) {
    const music = await tools.execute({ tool: 'analyze_music', args: { mediaId } }, signal, progress)
    return {
      data: {
        mediaId,
        music: music.data,
        note: 'Native listening unavailable. These measurements describe musical timing for the source.',
      },
    }
  }
}
