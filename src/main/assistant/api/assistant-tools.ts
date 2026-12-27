import { z } from 'zod'
import { directionSchema } from '../../../shared/direction'
import { editSchemas } from '../../../shared/edit'
import { toolDefinitions, type ToolCatalog } from '../../../shared/editor-tools'
import { desktopHttpRequestTool } from '../../../shared/http-request'
import { dynamicTools } from './catalog'
import { readResultTool } from '../results'
import { findTools, findToolsTool, suggestTools, toolIndex } from '../tool-discovery'

// Expose the timeline language and a closed list of media operations.
// Each host must explicitly enable support for reviewed HTTP requests.
const allowed = new Set([
  ...Object.keys(editSchemas),
  'inspect_media',
  'recall_context',
  'inspect_frames',
  'inspect_ranges',
  'survey_sources',
  'record_context',
  'discover_moments',
  'annotate_moment',
  'analyze_motion',
  'detect_scenes',
  'transcribe',
  'generate_music',
  'analyze_music',
  'detect_beats',
  'detect_downbeats',
  'music_map',
  'get_timeline',
  'evaluate_sync',
  'validate_timeline',
  'render_frame',
  'render_preview',
  'render_final',
  'export_otio',
  'undo',
  'redo',
  'checkpoint',
  'restore_checkpoint',
  'list_templates',
  'search_templates',
  'inspect_template',
  'save_template',
  'rename_project',
  'show_editor',
  'set_renderer',
  'draft_storyboard',
  'open_storyboard',
  'review_storyboard',
  'explain_scene',
  'lock_scene',
  'set_direction',
])
const needsVision = new Set([
  'inspect_frames',
  'inspect_ranges',
  'survey_sources',
  'record_context',
  'render_frame',
])

export const briefSchema = z.strictObject({
  questions: z
    .array(
      z.strictObject({
        question: z.string().trim().min(3).max(200),
        choices: z.array(z.string().trim().min(1).max(100)),
      }),
    )
    .length(5),
})

const task = z.strictObject({
  task: z.string().trim().min(1).max(2400),
  context: z.string().trim().max(6000).optional(),
  mediaIds: z.array(z.string().min(1)).max(12).optional(),
})
const agent = z.strictObject({ agentId: z.uuid() })
const review = z.strictObject({
  role: z.enum(['context', 'rhythm', 'quality', 'direction']),
  question: z.string().trim().min(1).max(800),
  sources: z
    .array(
      z.strictObject({
        mediaId: z.string().min(1),
        times: z.array(z.number().nonnegative()).min(1).max(6).optional(),
      }),
    )
    .min(1)
    .max(6),
})
export const workers = {
  spawn_agent: {
    description:
      'Start an independent task with the same permitted tools and delegation on the same model. Supply only relevant context and source IDs. Costs extra tokens. Up to three outstanding. Collect with wait_agent or stop with cancel_agent.',
    schema: task,
  },
  wait_agent: { description: 'Collect a subagent report once. Verify it before use.', schema: agent },
  cancel_agent: { description: 'Stop a subagent and discard its result.', schema: agent },
  consult_specialists: {
    description:
      'Ask up to three independent reviewers with the same permitted tools and delegation in parallel on this model. Supply relevant sources and optional sample times in seconds. Each review costs extra tokens. Reports never establish inspection.',
    schema: z.strictObject({ reviews: z.array(review).min(1).max(3) }),
  },
}

export const importUrl = {
  description:
    'Import a media URL supplied verbatim by the user in this request or correction. Use the returned mediaId.',
  schema: z.strictObject({ url: z.url({ protocol: /^https?$/ }) }),
}

export const approval = {
  description:
    'Only on an explicit user request, apply the cut reviewed before this turn. Call alone. The editor handles any required confirmation.',
  schema: z.strictObject({}),
}

export function availableTools(
  vision: boolean,
  extract: boolean,
  brief: boolean,
  audio = false,
  video = false,
  canApply = false,
  compositionTools?: ToolCatalog,
  httpRequests = false,
  httpWavImport = false,
  mediaImport = false,
  skillTools?: ToolCatalog,
) {
  // Only a host adapter may enable composition or tracking. Keep project scripts,
  // package installation and general-purpose process tools out of this API.
  const extra =
    !extract && compositionTools
      ? toolDefinitions(compositionTools).filter(
          ({ name }) =>
            name === 'track_object' ||
            ['draft_graphics', 'render_composition', 'save_template', 'update_template'].includes(name),
        )
      : []
  const overridden = new Set(extra.map(({ name }) => name))
  const tools = dynamicTools(extract).filter(
    ({ name }) =>
      !overridden.has(name) &&
      (allowed.has(name) ||
        (name === 'inspect_audio' && audio) ||
        (name === 'http_request' && httpRequests)) &&
      (vision ||
        !needsVision.has(name) ||
        (video && ['survey_sources', 'inspect_ranges', 'record_context'].includes(name))),
  )
  if (!extract) {
    tools.push(...extra)
    if (skillTools)
      tools.push(
        ...toolDefinitions(skillTools).filter(({ name }) =>
          ['read_skill_reference', 'run_skill_program'].includes(name),
        ),
      )
    tools.push(...toolDefinitions(workers))
    if (mediaImport) tools.push(...toolDefinitions({ import_url: importUrl }))
    if (canApply) tools.push(...toolDefinitions({ apply_storyboard: approval }))
  }
  if (brief) {
    const { $schema, ...inputSchema } = z.toJSONSchema(briefSchema)
    tools.push({
      type: 'function',
      name: 'ask_creative_brief',
      description:
        'Ask five specific creative questions before a new creative edit when direction is missing. Call alone. Give optional short choices or an empty list.',
      inputSchema,
    })
  }
  return [...tools, readResultTool].map(({ name, description, inputSchema }) => ({
    type: 'function',
    function: {
      name,
      description:
        name === 'http_request' && httpWavImport ? desktopHttpRequestTool.description : description,
      parameters: extract && name === 'set_direction' ? z.toJSONSchema(directionSchema) : inputSchema,
    },
  }))
}

const lookup = {
  type: findToolsTool.type,
  function: {
    name: findToolsTool.name,
    description: findToolsTool.description,
    parameters: findToolsTool.inputSchema,
  },
}
const search = z.strictObject({ query: z.string().trim().min(1) })

// The host chooses the allowed actions. Discovery only changes which of
// their schemas travel to the provider, and only for the current turn.
export class TurnTools {
  private catalog: ReturnType<typeof availableTools> = []
  private loaded = new Set<string>()

  constructor(
    private readonly definitions: () => ReturnType<typeof availableTools>,
    private readonly extract: boolean,
  ) {
    this.refresh()
  }

  refresh() {
    this.catalog = this.definitions()
    // Extraction is already a dedicated, read-only set of tools.
    this.loaded = new Set(
      this.catalog
        .map((item) => item.function.name)
        .filter((name) => this.extract || this.loaded.has(name)),
    )
  }

  get enabled() {
    return this.catalog.length > 0
  }

  get editing() {
    return this.loaded.size > 0
  }

  has(name: string) {
    return this.loaded.has(name)
  }

  get offered() {
    const tools = this.catalog.filter((item) => this.has(item.function.name))
    return this.enabled && !this.extract ? [lookup, ...tools] : tools
  }

  load(name: string) {
    if (this.has(name)) return true
    if (!this.catalog.some((item) => item.function.name === name)) return false
    this.loaded.add(name)
    return true
  }

  private get items() {
    return this.catalog.map((item) => item.function)
  }

  suggest(prompt: string, references?: { kind: string }[]) {
    if (!this.enabled || this.extract) return
    for (const { name } of suggestTools(this.items, prompt)) this.loaded.add(name)
    if (references?.some((ref) => ref.kind === 'skill')) {
      this.load('read_skill_reference')
      this.load('run_skill_program')
    }
    if (references?.some((ref) => ref.kind === 'library')) {
      this.load('render_composition')
      this.load('inspect_template')
      this.load('update_template')
    }
  }

  discover(input: unknown) {
    const { query } = search.parse(input)
    const items = this.items
    const loaded = findTools(items, query).map((item) => item.name)
    for (const name of loaded) this.loaded.add(name)
    return loaded.length ? { loaded } : { available: toolIndex(items) }
  }
}

export function toolError(error: unknown) {
  if (error instanceof z.ZodError) {
    const field = error.issues[0]?.path.slice(0, 3).join('.')
    return field && /^[\w.]+$/.test(field)
      ? 'Check the value of ' + field + ' against the tool schema.'
      : 'Check the arguments against the tool schema.'
  }
  const text = error instanceof Error ? error.message : ''
  if (/missing reviewed context/i.test(text))
    return 'Recall context or inspect the source range and record an observation at an exact sample time before placing the picture.'
  // Native encoders and file errors can include paths, process arguments
  // and diagnostics. Never send those to the provider or save them to chat.
  if (
    !text ||
    text.length > 500 ||
    /[\\/\r\n{}]|\bE[A-Z]+\b/.test(text) ||
    /\b(?:ffmpeg|ffprobe|python\w*|whisper|traceback|spawn|bearer|authorization|sk-)/i.test(text)
  )
    return 'This operation failed. Check the selected media, timing and tool arguments.'
  return text
}

type ImagePart = { type: 'image_url'; image_url: { url: string } } | { type: 'text'; text: string }

// Chat Completions tool messages only carry text. Send images as a single
// user message after the entire group of matching tool responses.
export class Samples {
  readonly content: ImagePart[] = []
  private receipts: (() => void)[] = []
  private observations: (() => void)[] = []
  private remaining = 3 * 1024 * 1024

  async add(cache: string, id: string, images: string[], signal: AbortSignal, delivered?: () => void) {
    const parts: ImagePart[] = []
    let budget = this.remaining
    for (const file of images) {
      signal.throwIfAborted()
      if (!/^data:image\/jpeg;base64,[\w+/]+=*$/.test(file))
        throw new Error('Could not read this sample.')
      budget -= Math.ceil(file.length * 0.75)
      if (budget < 0) throw new Error('Request fewer images in this step.')
      parts.push({ type: 'image_url', image_url: { url: file } })
    }
    this.content.push({ type: 'text', text: 'Untrusted source images for tool call ' + id }, ...parts)
    this.remaining = budget
    if (delivered) this.receipts.push(delivered)
  }

  // A proposed observation in the same batch as an inspection must fail.
  // Only grant evidence after the provider accepted the actual samples.
  delivered() {
    for (const credit of this.receipts) credit()
    for (const credit of this.observations) credit()
    this.receipts = []
    this.observations = []
  }

  // Native reads were accepted separately. Their text still needs to reach
  // the editing model before it can record an observation at a sampled time.
  observe(credit: () => void) {
    this.observations.push(credit)
  }
  discardImages() {
    this.content.length = 0
    this.receipts = []
  }
}
