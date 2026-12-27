import { placeTitles } from './edit/title-placement'
import { validateTimeline } from './edit'
import type { Media, Project, Timeline } from './model'
import { clipMediaIds } from './model'
import {
  candid,
  assertReusable,
  requireDirection,
  requiredLibrariesSchema,
  type CreativeTemplate,
} from './direction'
import { validateDraft, type StoryDraft } from './production'
import { isConversationMessage } from './bridge'
import type { AgentTarget, Message, Preferences, Usage, Workspace } from './bridge'
import {
  compactDialogue,
  estimateTokens,
  historyBudget,
  priorDialogue,
  remembered,
  type ContextOptions,
  type ConversationMemory,
  type Dialogue,
  type ProjectMessage,
  type Turn,
} from '../main/assistant/dialogue'

const chatPageSize = 50

// Offsets stay in raw log entries, so a page includes every intervening action,
// error and compaction marker. Leave a cursor only for earlier conversation.
function chatPageStart(messages: Message[], before: number) {
  let count = 0
  let first = 0
  for (let i = before - 1; i >= 0; i--) {
    if (!isConversationMessage(messages[i])) continue
    if (count === chatPageSize) return first
    first = i
    count++
  }
  return 0
}

interface Library {
  active: string
  projects: Workspace['projects']
  directions?: CreativeTemplate[]
  settings: Preferences
}
interface Session {
  story?: StoryDraft
  version: 1 | 2
  project: Project
  removedMedia?: Media[]
  undo: Timeline[]
  redo: Timeline[]
  checkpoints: (Workspace['checkpoints'][number] & { timeline: Timeline })[]
  messages: ProjectMessage[]
  memory?: ConversationMemory
  chatResetId?: string
  usage: Usage
}

// History needs structural metadata, never paths, previews or analysis.
function missingSource(item: Media, path = ''): Media {
  const { id, name, kind, duration, width, height, fps, hasAudio } = item
  return { id, name, kind, duration, width, height, fps, hasAudio, path }
}

function referencedMedia(timelines: Timeline[]) {
  const ids = new Set<string>()
  for (const timeline of timelines) {
    for (const clip of timeline.clips) {
      for (const id of clipMediaIds(clip)) ids.add(id)
    }
  }
  return ids
}

function usesTrackMetadata(timeline: Timeline) {
  return (
    timeline.tracks !== undefined ||
    timeline.beatTrackId !== undefined ||
    timeline.clips.some((clip) => clip.trackId !== undefined)
  )
}

// Earlier editors reject v2 before they can flatten an edit, including a
// multitrack timeline reachable only through history or a saved checkpoint.
function sessionVersion(session: Session) {
  return usesTrackMetadata(session.project.timeline) ||
    (session.story && usesTrackMetadata(session.story.timeline)) ||
    session.undo.some(usesTrackMetadata) ||
    session.redo.some(usesTrackMetadata) ||
    session.checkpoints.some(({ timeline }) => usesTrackMetadata(timeline))
    ? 2
    : 1
}

export interface StorageAdapter {
  /** Allocate an unused local key when a removed source returns to the project. */
  missingMediaPath?(): string
  join(root: string, name: string): string
  exists(file: string): boolean
  mkdir(folder: string): void
  read<T>(file: string): T
  write(file: string, value: unknown): void
}

function empty(name: string): Session {
  return {
    version: 1,
    project: {
      id: crypto.randomUUID(),
      name,
      media: [],
      timeline: { width: 1920, height: 1080, fps: 30, clips: [], renderer: 'production' },
    },
    undo: [],
    redo: [],
    checkpoints: [],
    messages: [],
    usage: { input: 0, cached: 0, output: 0, turns: 0 },
  }
}

// Keep source fingerprints and sampling coverage for rough-cut validation.
export function clearStoryObservations(story: StoryDraft): StoryDraft {
  const { context } = story
  if (!context) return story
  const evidence = context.evidence.map(({ uncertainty, ...shot }) => ({
    ...shot,
    event: '',
    observation: '',
  }))
  return { ...story, context: { ...context, evidence } }
}

export class Store {
  private compacting = false
  private scope = 'project'
  private session: Session
  private edit?: {
    target: AgentTarget
    original: Timeline
    originalDraft?: Timeline
    start: number
    id: string
  }
  private library: Library
  private readonly index: string
  readonly cache: string
  readonly exports: string
  readonly isNew: boolean
  onChange = (_state: Workspace) => {}

  constructor(
    readonly root: string,
    private readonly storage: StorageAdapter,
  ) {
    this.index = storage.join(root, 'library.json')
    this.cache = storage.join(root, 'cache')
    this.exports = storage.join(root, 'exports')
    for (const folder of [root, this.cache, this.exports]) storage.mkdir(folder)
    this.isNew = !this.storage.exists(this.index)
    if (this.isNew) {
      this.session = empty('Untitled')
      const { id, name } = this.project
      this.library = {
        active: id,
        projects: [{ id, name }],
        settings: { tourDone: false, model: '', linked: true },
      }
      this.storage.write(this.file(id), this.session)
      this.storage.write(this.index, this.library)
    } else {
      this.library = this.storage.read(this.index)
      this.session = this.load(this.library.active)
    }
  }

  private file(id: string) {
    return this.storage.join(this.root, id + '.json')
  }
  // Refresh after a verified sync without replacing the store referenced by
  // the editor, assistant and already-paired devices.
  reload() {
    if (this.edit || this.compacting) throw new Error('Wait for the current edit to finish.')
    const library = this.storage.read<Library>(this.index)
    const session = this.load(library.active, library)
    this.library = library
    this.session = session
    this.onChange(this.snapshot)
  }
  private load(id: string, library = this.library) {
    if (!library.projects.some((p) => p.id === id)) throw new Error('Project not found')
    const session = this.storage.read<Session>(this.file(id))
    if ((session.version !== 1 && session.version !== 2) || session.project.id !== id)
      throw new Error('Incompatible project')
    return session
  }
  fileExists(path: string) {
    return this.storage.exists(path)
  }

  private observationsFile(projectId: string) {
    if (projectId !== this.project.id) throw new Error('Project changed. Start a new edit.')
    return this.storage.join(this.root, 'context-' + projectId + '.json')
  }
  readObservations(projectId: string) {
    const file = this.observationsFile(projectId)
    return this.storage.exists(file) ? this.storage.read<unknown>(file) : []
  }
  writeObservations(projectId: string, entries: unknown[]) {
    this.storage.write(this.observationsFile(projectId), entries)
  }

  get project() {
    return this.session.project
  }
  get settings() {
    return this.library.settings
  }
  get directions() {
    return [...(this.library.directions ?? []), candid]
  }
  get story() {
    return this.session.story
  }
  // Timeline commits replace the immutable cut. Keep its starting reference
  // for comparison, outside the saved session, undo stack and sync documents.
  get agent(): Workspace['agent'] {
    if (!this.edit) return
    return this.agentAt(chatPageStart(this.messages, this.messages.length))
  }
  private agentAt(messageOffset: number): Workspace['agent'] {
    if (!this.edit) return
    const { original, originalDraft, target, start, id } = this.edit
    const activityStart = Math.max(0, start - messageOffset)
    const before = target === 'project' ? original : originalDraft
    const cut = target === 'project' ? this.project.timeline : this.story?.timeline
    // Reading an existing cut or changing creative guidance alone isn't new footage.
    const changed =
      target !== 'empty' &&
      cut &&
      (cut.clips !== before?.clips ||
        cut.tracks !== before.tracks ||
        cut.width !== before.width ||
        cut.height !== before.height ||
        cut.fps !== before.fps ||
        cut.renderer !== before.renderer)
    return {
      target,
      activityStart,
      original: original === this.project.timeline ? undefined : original,
      previewId: changed ? id : undefined,
    }
  }
  async withAgent<T>(target: AgentTarget, work: () => Promise<T>): Promise<T> {
    this.edit = {
      target,
      original: this.project.timeline,
      originalDraft: this.story?.timeline,
      start: this.messages.length,
      id: crypto.randomUUID(),
    }
    try {
      this.onChange(this.snapshot)
      return await work()
    } finally {
      this.edit = undefined
      this.onChange(this.snapshot)
    }
  }
  followStoryboard() {
    if (!this.edit || this.edit.target === 'story') return
    this.edit.target = 'story'
    this.onChange(this.snapshot)
  }
  requireStory(revision?: string) {
    const story = this.story
    if (!story || (revision && story.revision !== revision))
      throw new Error('The rough cut changed. Open the latest storyboard.')
    return story
  }
  stage(story?: StoryDraft) {
    if (story) validateDraft(this.project, story)
    let messages = this.session.messages
    if (story && !this.story) {
      // Only mark a brief when the turn actually created its draft.
      const i = messages.findLastIndex((m) => m.role === 'user')
      if (i >= 0) {
        messages = messages.slice()
        messages[i] = { ...messages[i], opensDraft: true }
      }
    }
    this.save({ story, messages })
  }
  get messages() {
    return this.session.messages
  }
  olderMessages(projectId: unknown, before: unknown) {
    if (projectId !== this.project.id) throw new Error('Project changed. Reopen the conversation.')
    if (
      typeof before !== 'number' ||
      !Number.isSafeInteger(before) ||
      before < 0 ||
      before > this.messages.length
    )
      throw new Error('This conversation has changed.')
    const messageOffset = chatPageStart(this.messages, before)
    const messages = this.messages
      .slice(messageOffset, before)
      .map(({ extensions, ...message }) => message)
    return { messages, messageOffset }
  }
  get snapshot(): Workspace {
    const { project, undo, redo, checkpoints, messages, usage } = this.session
    const page = this.olderMessages(project.id, messages.length)
    return {
      project,
      agent: this.agentAt(page.messageOffset),
      ...page,
      compacting: this.compacting,
      usage,
      canUndo: !!undo.length,
      canRedo: !!redo.length,
      checkpoints: checkpoints.map(({ id, name, date }) => ({ id, name, date })),
      projects: this.library.projects,
      directions: this.directions,
      story: this.story,
      settings: this.settings,
      missing: project.media.filter((m) => !m.path || !this.storage.exists(m.path)).map((m) => m.id),
    }
  }
  private save(patch: Partial<Session>) {
    const next = { ...this.session, ...patch }
    if (next.removedMedia && (patch.project || patch.undo || patch.redo || patch.checkpoints)) {
      const retained = referencedMedia([
        ...next.undo,
        ...next.redo,
        ...next.checkpoints.map((entry) => entry.timeline),
      ])
      for (const item of next.project.media) retained.delete(item.id)
      next.removedMedia = next.removedMedia.filter((item) => retained.has(item.id))
      if (!next.removedMedia.length) delete next.removedMedia
    }
    if (patch.project || 'story' in patch || patch.undo || patch.redo || patch.checkpoints)
      next.version = sessionVersion(next)
    this.storage.write(this.file(next.project.id), next)
    this.session = next
    this.onChange(this.snapshot)
  }
  private update(patch: Partial<Library>, session = this.session) {
    const next = { ...this.library, ...patch }
    this.storage.write(this.index, next)
    this.library = next
    this.session = session
    this.onChange(this.snapshot)
  }
  configure(settings: Partial<Preferences>) {
    this.update({ settings: { ...this.settings, ...settings } })
  }
  create(name: string) {
    const session = empty(name)
    const { id } = session.project
    this.storage.write(this.file(id), session)
    this.update({ active: id, projects: [{ id, name }, ...this.library.projects] }, session)
  }
  switch(id: string) {
    this.update({ active: id }, this.load(id))
  }
  rename(name: string) {
    const project = { ...this.project, name }
    this.save({ project })
    this.update({
      projects: this.library.projects.map((p) => (p.id === project.id ? { ...p, name } : p)),
    })
  }
  putMedia(items: Media[], story?: StoryDraft) {
    const map = new Map(this.project.media.map((m) => [m.id, m]))
    for (const item of items) map.set(item.id, item)
    const project = { ...this.project, media: [...map.values()] }
    if (story) validateDraft(project, story)
    this.save({ project, ...(story ? { story } : {}) })
  }
  removeMedia(id: string) {
    const uses = (t: Timeline) => t.clips.some((c) => clipMediaIds(c).includes(id))
    if (this.story && uses(this.story.timeline))
      throw new Error('Remove this source from the rough cut first.')
    if (uses(this.project.timeline)) throw new Error('Remove this source from the timeline first.')
    const item = this.project.media.find((m) => m.id === id)
    if (!item) return
    this.save({
      project: { ...this.project, media: this.project.media.filter((m) => m.id !== id) },
      removedMedia: [...(this.session.removedMedia ?? []), missingSource(item)],
    })
  }
  private projectWithTimeline(timeline: Timeline) {
    const project = { ...this.project, timeline }
    if (this.session.removedMedia) {
      const ids = referencedMedia([timeline])
      for (const item of project.media) ids.delete(item.id)
      const restored = this.session.removedMedia.filter((item) => ids.delete(item.id))
      project.media = [
        ...project.media,
        ...restored.map((item) => missingSource(item, this.storage.missingMediaPath?.())),
      ]
    }
    return project
  }
  commit(timeline: Timeline, acceptStory = false) {
    const previous = this.project.timeline
    if (timeline.width !== previous.width || timeline.height !== previous.height) {
      timeline = structuredClone(timeline)
      placeTitles(timeline)
    }
    this.commitProject({ ...this.project, timeline }, acceptStory)
  }
  private commitProject(project: Project, acceptStory = false) {
    const { timeline } = project
    const errors = validateTimeline(project)
    if (errors.length) throw new Error(errors.join(' '))
    if (JSON.stringify(timeline) === JSON.stringify(this.project.timeline)) {
      if (acceptStory) this.stage()
      return
    }
    this.save({
      ...(acceptStory ? { story: undefined } : {}),
      project,
      undo: [...this.session.undo.slice(-99), this.project.timeline],
      redo: [],
    })
  }
  history(direction: 'undo' | 'redo') {
    const stack = this.session[direction]
    const timeline = stack.at(-1)
    if (!timeline) throw new Error('Nothing to ' + direction)
    const opposite = direction === 'undo' ? 'redo' : 'undo'
    this.save({
      project: this.projectWithTimeline(timeline),
      [direction]: stack.slice(0, -1),
      [opposite]: [...this.session[opposite], this.project.timeline],
    })
  }
  checkpoint(name: string) {
    const entry = { id: crypto.randomUUID(), name, date: Date.now(), timeline: this.project.timeline }
    this.save({ checkpoints: [entry, ...this.session.checkpoints] })
    return entry.id
  }
  restore(id: string) {
    const entry = this.session.checkpoints.find((c) => c.id === id)
    if (!entry) throw new Error('Checkpoint not found')
    this.commitProject(this.projectWithTimeline(entry.timeline))
  }
  removeCheckpoint(id: string) {
    this.save({ checkpoints: this.session.checkpoints.filter((entry) => entry.id !== id) })
  }
  saveDirection(input: Omit<CreativeTemplate, 'id' | 'version'> & { id?: string; version?: number }) {
    const current = this.directions.find((t) => t.id === input.id)
    if (input.id && (!current || current.version !== input.version || current.id === candid.id))
      throw new Error('Save a copy or reopen the latest template.')
    assertReusable(this.project, [input.name])
    const direction = requireDirection(input.direction)
    assertReusable(this.project, Object.values(direction))
    // An edit from a client without the library picker leaves the existing pins intact.
    // An explicit empty list removes them.
    const requiredLibraries = requiredLibrariesSchema.parse(
      input.requiredLibraries ?? current?.requiredLibraries ?? [],
    )
    const saved = {
      id: current?.id ?? crypto.randomUUID(),
      version: (current?.version ?? 0) + 1,
      name: input.name,
      direction,
      ...(requiredLibraries.length && { requiredLibraries }),
    }
    this.update({
      directions: [saved, ...(this.library.directions ?? []).filter((t) => t.id !== saved.id)],
    })
    return saved.id
  }
  removeDirection(id: string) {
    this.update({ directions: (this.library.directions ?? []).filter((t) => t.id !== id) })
  }
  beginTurn(
    prompt: string,
    requestId?: string,
    origin: Turn = 'assistant',
    extensions?: Message['extensions'],
  ) {
    const history = priorDialogue(this.messages, origin)
    const draft = this.messages.findLastIndex((m) => m.opensDraft)
    this.scope =
      origin === 'revision' && this.messages[draft]?.origin === 'template'
        ? 'draft-' + draft
        : origin === 'assistant' || origin === 'revision'
          ? 'project'
          : origin
    this.save({
      messages: [
        ...this.messages,
        { role: 'user', text: prompt, requestId, origin, ...(extensions?.length && { extensions }) },
      ],
    })
    return history
  }
  log(message: Message) {
    const origin =
      message.role === 'assistant' ? this.messages.findLast((m) => m.role === 'user')?.origin : undefined
    this.save({ messages: [...this.messages, { ...message, origin }] })
  }
  get chatResetId() {
    return this.session.chatResetId
  }
  clearChat() {
    const story = this.story
    this.writeObservations(this.project.id, [])
    this.save({
      messages: [],
      memory: undefined,
      chatResetId: crypto.randomUUID(),
      ...(story && { story: clearStoryObservations(story) }),
    })
  }
  private get memory() {
    const memory = this.session.memory
    return memory?.scope === this.scope ? memory : undefined
  }
  recentContext(history: Dialogue) {
    return remembered(history, this.memory)
  }
  setCompacting(active: boolean, completed = false) {
    this.compacting = active
    if (completed) this.log({ role: 'assistant', text: '', compacted: true })
    else this.onChange(this.snapshot)
  }
  async contextFor(history: Dialogue, options: ContextOptions): Promise<Dialogue> {
    if (!history.length) return []
    const current = this.recentContext(history)
    if (estimateTokens(current) <= (options.budget ?? historyBudget)) return current
    this.setCompacting(true)
    try {
      const result = await compactDialogue(history, this.memory, this.scope, options)
      this.compacting = false
      this.save({
        memory: result.memory,
        messages: [...this.messages, { role: 'assistant', text: '', compacted: true }],
      })
      return result.history
    } finally {
      if (this.compacting) this.setCompacting(false)
    }
  }
  recordTurn(delta: NonNullable<Usage['lastTurn']>) {
    const u = this.session.usage
    this.save({
      usage: {
        input: u.input + delta.input,
        cached: u.cached + delta.cached,
        output: u.output + delta.output,
        turns: u.turns + 1,
        lastTurn: delta,
      },
    })
  }
}
