import type { Command, Project, Timeline } from './model'
import type { ModelCapabilities } from './capabilities'

export interface Message {
  role: 'user' | 'assistant' | 'tool' | 'error'
  text: string
  /** Local acknowledgement for the composer that submitted this message. */
  requestId?: string
  /** Host-only, validated selections. Chat text alone cannot grant a tool. */
  extensions?: import('./extensions').Reference[]
  compacted?: boolean
  detail?: string
  file?: string
}
export function isConversationMessage(message: Message) {
  return (
    (message.role === 'user' || message.role === 'assistant') &&
    !message.compacted &&
    !!message.text.trim()
  )
}
export interface Tokens {
  input: number
  cached: number
  output: number
}
export interface Usage extends Tokens {
  turns: number
  lastTurn?: Tokens & { toolCalls: number }
}
export interface DocumentState {
  project: Project
  messages: Message[]
  messageOffset?: number
  compacting?: boolean
  usage: Usage
  canUndo: boolean
  canRedo: boolean
  checkpoints: { id: string; name: string; date: number }[]
}
export interface Preferences {
  tourDone: boolean
  apiEditLimits?: import('./cloud-provider').ApiEditLimits
  hostAccess?: 'ask' | 'full'
  shareAudio?: boolean
  shareVideo?: boolean
  model: string
  effort?: string
  serviceTier?: string
  linked: boolean
}
export type AgentTarget = 'project' | 'story' | 'empty'
export interface Workspace extends DocumentState {
  /** Only present during an assistant edit. The original is sent once the cut diverges. */
  agent?: {
    target: AgentTarget
    original?: Timeline
    activityStart: number
    /** Stable for this edit once the agent has changed the cut being previewed. */
    previewId?: string
  }
  directions: import('./direction').CreativeTemplate[]
  story?: import('./production').StoryDraft
  projects: { id: string; name: string }[]
  settings: Preferences
  missing: string[]
}
export type TimelineTab = 'timeline' | 'agent'

/** Resolve the same cut in the editor and on the host, without accepting a storyboard. */
export function timelineFor(
  { project, agent, story }: Pick<Workspace, 'project' | 'agent' | 'story'>,
  tab: TimelineTab,
) {
  if (tab === 'timeline') return agent?.original ?? project.timeline
  if (agent?.target === 'project') return project.timeline
  if (agent?.target === 'empty') {
    const { width, height, fps } = project.timeline
    return { width, height, fps, clips: [] } satisfies Timeline
  }
  return story?.timeline
}
export interface WorkshopStatus {
  runtime: 'host'
  node: boolean
  bash: boolean
  python: boolean
  ready: boolean
  detail: string
  version: string
  cpus: number
  memoryGB: number
  freeMemoryGB: number
  freeGB: number
}
export interface Provider {
  /** Available on Desktop while Codex is selected, independently of CLI authentication. */
  codexStatus?: 'missing' | 'signedOut' | 'connected' | 'error' | 'unlinked'
  codexChatGPT?: boolean
  /** A saved API connection selected on this device. Never contains credentials. */
  apiId?: string
  /** The desktop account has granted access to the Web provider vault. */
  accountProviders?: boolean
  connected: boolean
  label: string
  models: string[]
  defaultModel?: string
  activeModel?: string
  capabilities?: Record<string, ModelCapabilities>
  options?: ModelOptions[]
  limits?: { percent: number; minutes: number; resetsAt?: number }[]
}
export interface Choice {
  id: string
  name: string
  description?: string
}
export interface ModelOptions {
  model: string
  efforts: Choice[]
  tiers: Choice[]
  defaultEffort?: string
  defaultTier?: string
}
export function optionsFor(provider: Provider, model: string) {
  return provider.options?.find((entry) => entry.model === (model || provider.defaultModel))
}
export type Inference = Pick<Preferences, 'model' | 'effort' | 'serviceTier'>

export function changeModel(provider: Provider, prefs: Inference, model: string) {
  const choices = optionsFor(provider, model)
  return {
    model,
    effort: choices?.efforts.some((c) => c.id === prefs.effort) ? prefs.effort : '',
    serviceTier:
      prefs.serviceTier === 'default' || choices?.tiers.some((c) => c.id === prefs.serviceTier)
        ? prefs.serviceTier
        : '',
  }
}
export interface BriefQuestion {
  question: string
  choices: string[]
}
export type Progress = {
  label: string
  apiUsage?: Tokens & { toolCalls: number; rounds: number }
  kind?: 'export'
  fraction?: number
  steerId?: string
  mediaLink?: { id: string; kind?: 'media' | 'web' }
  brief?: { id: string; questions: BriefQuestion[]; template?: boolean }
}
export interface EditorView {
  projectId: string
  panel?: 'assistant' | 'library' | 'inspector' | 'timeline'
  dialog?: 'story' | 'history' | 'canvas' | 'export' | 'discover'
  time?: number
  clipId?: string
  mediaIds?: string[]
}
export interface HttpApproval {
  key: string
  origin?: string
}
export interface HostApproval {
  id: string
  title: string
  detail: string
  /** Accepting saves the reviewed MCP tool definition on the host. */
  mcpToolUpdate?: boolean
  /** Only HTTP requests can be remembered. Derived from the validated origin by the host. */
  httpOriginKey?: string
  httpOrigin?: string
}
export interface DesktopAccountState {
  email?: string
  welcome?: boolean
  saving?: boolean
  pending?: boolean
  conflict?: boolean
  error?: string
  expired?: boolean
}
export interface AssistantStatus {
  id: string
  project: string
  status: 'Working' | 'Input' | 'Done'
}

export type Event =
  | { type: 'assistant_status'; value: AssistantStatus | null }
  | { type: 'desktop_account'; value: DesktopAccountState }
  | { type: 'extensions_changed'; value: null }
  | { type: 'host_approval'; value: HostApproval | null }
  | { type: 'view'; value: EditorView }
  | { type: 'state'; value: Workspace }
  | { type: 'progress'; value: Progress | null }
  | { type: 'delta'; value: string }
  | { type: 'provider'; value: Provider }
export interface RenderResult {
  file: string
  timeline?: Timeline
}
export interface Desktop {
  cloud?: boolean
  asset?: (path: string) => string | undefined
  mobile?: boolean
  invoke: (tool: string, args?: Command['args']) => Promise<any>
  drop: (files: File[]) => Promise<void>
  listen: (callback: (event: Event) => void) => () => void
  window: (action: 'minimize' | 'maximize' | 'close') => void
}
declare global {
  interface Window {
    widixo: Desktop
  }
}
export const mediaExtensions = [
  'mov',
  'mp4',
  'mkv',
  'webm',
  'avi',
  'm4v',
  'mpeg',
  'mpg',
  'ts',
  'mts',
  'm2ts',
  'mxf',
  'wmv',
  'flv',
  '3gp',
  'ogv',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'bmp',
  'gif',
  'tif',
  'tiff',
  'avif',
  'heic',
  'wav',
  'mp3',
  'm4a',
  'aif',
  'aiff',
  'aac',
  'opus',
  'ogg',
  'flac',
  'wma',
]
export function asset(path?: string) {
  if (window.widixo.asset) return path ? window.widixo.asset(path) : undefined
  if (window.widixo.mobile || window.widixo.cloud) return path ? '/media/' + path : undefined
  return path ? 'cutline://local/?path=' + encodeURIComponent(path) : undefined
}

export interface CompanionStatus {
  interfaces: { label: string; ip: string }[]
  address?: string
  pending?: { code: string; name: string }
  connected?: string
  canRemember: boolean
  trusted: { id: string; name: string }[]
  activeId?: string
  startup?: { ip: string; label: string; web?: boolean }
  webAvailable?: boolean
  web?: { url: string; externalUrl?: string; fingerprint: string; expires: string; persisted: boolean }
  warning?: string
}
