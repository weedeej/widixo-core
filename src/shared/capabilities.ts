import { openAI, openRouter, supportsHosting } from './cloud-provider'
import type { Media } from './model'

export type Support = 'supported' | 'unsupported' | 'unknown'

export interface ModelCapabilities {
  toolCalling: Support
  structuredOutputs: Support
  vision: Support
  audioInput: Support
  videoInput: Support
  videoReadClient: Support
  videoReadServer: Support
  codexVideoUnderstanding: Support
}

export interface CapabilityRoute {
  model: string
  baseUrl?: string
  upstream?: string
  metadata?: unknown
  codex?: boolean
  /** Effective connector and tools available for this account and thread. */
  videoPlugin?: boolean
}

const yes = 'supported'
const no = 'unsupported'
const unconfirmed = 'unknown'
const support = (value: unknown): Support => (value === true ? yes : value === false ? no : unconfirmed)

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function list(value: unknown) {
  if (Array.isArray(value) && value.length && value.every((s) => typeof s === 'string' && s))
    return new Set<string>(value)
}

function capability(value: unknown, fallback: Support): Support {
  return typeof value === 'boolean' ? support(value) : fallback
}

// Only the exact provider route may supply model-specific defaults. A custom
// OpenAI-compatible endpoint can use any alias and expose a different API.
export function detectCapabilities(route: CapabilityRoute): ModelCapabilities {
  const { model, codex, videoPlugin } = route
  const base = route.baseUrl?.replace(/\/+$/, '')
  const data = record(route.metadata)
  const architecture = record(data.architecture)
  const declared = list(architecture.input_modalities ?? data.input_modalities ?? data.inputModalities)
  const inputs = ['text', 'image', 'audio', 'video'].some((kind) => declared?.has(kind))
    ? declared
    : undefined
  const features = record(data.capabilities)
  const flags = record(data.model_info ?? data)
  const params = list(data.supported_parameters)
  const local = list(data.capabilities)
  const native = record(data.native_tools)
  const videoRead = record(native.video_read)
  const input = (name: string) => support(inputs?.has(name))
  const caps: ModelCapabilities = {
    toolCalling: capability(
      features.tools ?? flags.supports_function_calling,
      support((params ?? local)?.has('tools')),
    ),
    structuredOutputs: capability(
      features.structured_outputs,
      support(params?.has('structured_outputs')),
    ),
    vision: capability(
      features.vision ?? flags.supports_vision,
      local?.has('vision') ? yes : input('image'),
    ),
    audioInput: capability(features.audio ?? flags.supports_audio_input, input('audio')),
    videoInput: capability(features.video ?? flags.supports_video_input, input('video')),
    videoReadClient: capability(features.video_read_client, support(videoRead.client)),
    videoReadServer: capability(features.video_read_server, support(videoRead.server)),
    codexVideoUnderstanding: no,
  }

  const astra = 'gpt-6.3-astra'
  if (codex) {
    // app-server accepts dynamic functions, not Responses video_read items.
    // Connector discovery alone does not establish a model's eligibility.
    const eligible = model === astra || caps.videoInput === yes
    caps.codexVideoUnderstanding =
      eligible && caps.vision !== no
        ? support(videoPlugin)
        : caps.audioInput === no || (videoPlugin === false && inputs)
          ? no
          : unconfirmed
    caps.videoReadClient = no
    caps.videoReadServer = no
    caps.videoInput = no
    return caps
  }

  const router = base === openRouter
  const direct = base === openAI
  const hosted = !!base && supportsHosting(base, 'video', model)
  const kov = base === 'https://kovapi.com/v1'
  const upstream = route.upstream?.toLowerCase()
  // https://openrouter.ai/docs/cookbook/video-understanding/read-video-frames-and-audio
  // https://developers.openai.com/api/docs/guides/tools-video-understanding
  // Neither a generic "tools" flag nor an empty native_tools map describes client reads.
  // Keep unrecognized IDs unknown, even if this provider has other known routes.
  if (direct && model === 'gpt-6.2-astra' && caps.audioInput === unconfirmed) caps.audioInput = no
  if (model === (router ? 'openai/' + astra : astra) && (router || hosted || kov)) {
    const allowed = !upstream || upstream === 'openai'
    if (caps.vision === unconfirmed) caps.vision = yes
    if (caps.toolCalling === unconfirmed) caps.toolCalling = yes
    if (caps.structuredOutputs === unconfirmed) caps.structuredOutputs = yes
    if (!allowed) caps.audioInput = no
    else if (caps.audioInput === unconfirmed) caps.audioInput = yes
    caps.videoInput = no
    caps.videoReadClient = support(
      allowed && features.video_read_client !== false && videoRead.client !== false,
    )
    caps.videoReadServer = support(
      allowed && hosted && features.video_read_server !== false && videoRead.server !== false,
    )
  }
  return caps
}

// One instance per active credential/configuration. Never reuse on reconnect,
// and never put credentials, raw catalog entries or error text in public state.
export class CapabilityCache {
  private catalog = new Map<string, ModelCapabilities>()
  private observations = new Map<string, Partial<ModelCapabilities>>()

  private key(route: CapabilityRoute) {
    return JSON.stringify([route.baseUrl, route.upstream, route.codex, route.videoPlugin, route.model])
  }

  get(route: CapabilityRoute): ModelCapabilities {
    const key = this.key(route)
    if (route.metadata !== undefined) this.catalog.set(key, detectCapabilities(route))
    return { ...(this.catalog.get(key) ?? detectCapabilities(route)), ...this.observations.get(key) }
  }

  learn(route: CapabilityRoute, changes: Partial<ModelCapabilities>): ModelCapabilities {
    const key = this.key(route)
    this.observations.set(key, { ...this.observations.get(key), ...changes })
    return this.get(route)
  }
}

// Only learn from explicit feature rejections. An unsupported codec, malformed
// payload, quota, policy block, timeout or unavailable route proves nothing
// about the underlying model. Never surface a provider's error text.
export function unsupportedFeature(status: number, error: unknown): keyof ModelCapabilities | undefined {
  if (status !== 400 && status !== 422) return
  const cause = record(error).error ?? error
  const { message, code, param } = record(cause)
  const text = typeof cause === 'string' ? cause : message
  const reason = typeof text === 'string' ? text.toLowerCase() : ''
  if (
    /\b(?:quota|policy|privacy|billing|armor|permission|workspace|region|rate limit|execution)\b/.test(
      reason,
    )
  )
    return
  // Match the rejected feature itself, never its mere presence in a diagnostic
  // such as "unsupported video frame rate" or "video_read.crop not supported".
  const normalized = reason.replace(/['"\x60]/g, '').trim()
  const rejected =
    normalized.match(
      /(?:^unsupported (?:(?:parameter|tool|modality|feature|content type):? )?|\bdoes(?:nt| not) support )(.+?)(?:[.,:]?$| (?:on|with|for) (?:this|the) model\b)/,
    )?.[1] ??
    normalized.match(
      /^(?:the )?(.+?) (?:(?:is|are) )?(?:unsupported|not supported|only supported (?:by|on) (?:some|certain) models)\b/,
    )?.[1]
  const structured =
    typeof code === 'string' &&
    [
      'unsupported_parameter',
      'unsupported_modality',
      'unsupported_tool',
      'unsupported_feature',
    ].includes(code)
  const feature = structured && typeof param === 'string' ? param.toLowerCase() : rejected
  if (!feature) return
  if (
    /^(?:video_read(?: tool)?|input_video_reference|client video reads \(video_read, openai gpt-6\.3 astra responses only\))$/.test(
      feature,
    )
  )
    return 'videoReadClient'
  if (/^(?:input_audio|audio_url|audio(?: inputs?)?)$/.test(feature)) return 'audioInput'
  if (/^(?:video_url|input_video|videos?|video inputs?)$/.test(feature)) return 'videoInput'
  if (/^(?:input_image|image_url|vision|images?|image inputs?)$/.test(feature)) return 'vision'
  if (/^(?:structured outputs?|response_format|json_schema)$/.test(feature)) return 'structuredOutputs'
  if (/^(?:tools|function calling|tool calling)$/.test(feature)) return 'toolCalling'
}

export interface MediaPermissions {
  vision: boolean
  audio?: boolean
  /** Whole-file permission is independent of legacy sample permissions. */
  originals?: boolean
  hostedVideoBytes?: number
  hostedAudio?: boolean
  /** The app may encode already authorized visual samples as a silent clip. */
  sampledVideo?: boolean
  /** Explicit permission to share this original with the Codex connector. */
  video?: boolean
}

export type MediaStrategy =
  'hosted' | 'video_read' | 'video_input' | 'codex_video' | 'frames_audio' | 'frames' | 'audio' | 'text'

export function mediaStrategy(
  caps: ModelCapabilities | undefined,
  kind: Media['kind'],
  permissions: MediaPermissions,
): MediaStrategy {
  const audio = permissions.audio === true && caps?.audioInput === yes
  const visual = permissions.vision && caps?.vision !== no
  if (kind === 'audio') {
    if (!audio) return 'text'
    return permissions.originals && permissions.hostedAudio ? 'hosted' : 'audio'
  }
  if (kind === 'image') return visual ? 'frames' : 'text'
  if (permissions.vision) {
    if (
      permissions.originals &&
      permissions.audio &&
      (permissions.hostedVideoBytes ?? 0) > 0 &&
      caps?.videoReadServer === yes
    )
      return 'hosted'
    if (caps?.videoReadClient === yes) return 'video_read'
    if (permissions.sampledVideo && caps?.videoInput === yes) return 'video_input'
    if (permissions.video && caps?.codexVideoUnderstanding === yes) return 'codex_video'
  }
  if (visual) return audio ? 'frames_audio' : 'frames'
  return audio ? 'audio' : 'text'
}

export function needsNativeWarning(caps?: ModelCapabilities) {
  if (!caps) return false
  return (
    caps.audioInput === no ||
    (caps.videoInput === no &&
      caps.videoReadClient === no &&
      caps.videoReadServer === no &&
      caps.codexVideoUnderstanding === no)
  )
}

type AnalysisMode = 'native' | 'media processing'
export function analysisLabel(name: string, mode: AnalysisMode) {
  return 'Analyzing ' + name + ' via ' + mode
}

const analysisTools = new Set([
  'inspect_frames',
  'inspect_ranges',
  'inspect_audio',
  'survey_sources',
  'discover_moments',
  'analyze_music',
  'music_map',
  'detect_beats',
  'detect_downbeats',
  'detect_scenes',
  'analyze_motion',
  'track_object',
  'transcribe',
])

export function mediaAction(
  tool: string,
  args: Record<string, unknown>,
  pool: readonly Pick<Media, 'name' | 'id'>[],
  mode: AnalysisMode = 'media processing',
) {
  if (!analysisTools.has(tool)) return
  const ids = Array.isArray(args.ranges)
    ? args.ranges.map((r) => record(r).mediaId)
    : Array.isArray(args.mediaIds)
      ? args.mediaIds
      : [args.mediaId]
  const id = ids.every((value) => value === ids[0]) ? ids[0] : undefined
  const item = id ? pool.find((m) => m.id === id) : pool.length === 1 ? pool[0] : undefined
  return analysisLabel(item?.name || 'media', mode)
}
