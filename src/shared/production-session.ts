import { z } from 'zod'
import { assertReusable, directionSchema, templateDirection, type Direction } from './direction'
import { durationOf, trackIdOf, tracksOf, type Timeline, type Project, type Media } from './model'
import {
  assertUnlocked,
  graphicsSchema,
  planSchema,
  shotNotes,
  scenes,
  storyboard,
  type GraphicsPlan,
  type StoryContext,
  type Selection,
  type StoryPlan,
} from './production'
import { evaluateSync, visibleTitles, visualSegments } from './edit'
import type { Store } from './store'

// Host opt-in. The standalone editor continues to offer footage-based
// storyboards only.
export const graphicsTools = {
  draft_graphics: {
    description:
      'Start a separate editable title sequence from a prompt and a selected template or templateId, without footage. Supply the story and consecutive title cards with durations and optional fadeIn in seconds, then review_storyboard. Use draft_storyboard for rendered compositions and other media.',
    schema: graphicsSchema,
  },
}
export const productionTools = {
  draft_storyboard: {
    description:
      'Start a separate rough cut after survey and record_context. Supply story (this project’s narrative), roles and reasons connecting the chosen source ranges. Use a creative template or creative direction. Optional endOn snaps within 250 ms.',
    schema: planSchema,
  },
  open_storyboard: {
    description:
      'Resume the project rough cut. Later edits, checks and frames in this turn target the draft. Locked scenes stay fixed.',
    schema: z.strictObject({}),
  },
  review_storyboard: {
    description:
      'Render and check the complete rough cut. Inspect its preview before handing it to the user for approval.',
    schema: z.strictObject({ revision: z.string().min(1).optional() }),
  },
  set_direction: {
    description:
      'Record or update supplied creative principles. Leave unanswered choices open. These stay local until the user saves a creative template.',
    schema: directionSchema.partial(),
  },
  explain_scene: {
    description: 'Record the project-specific narrative role and reason for a shot.',
    schema: z.strictObject({
      clipId: z.string().min(1),
      role: z.string().trim().min(1).max(80),
      reason: z.string().trim().min(1).max(500),
    }),
  },
}

export function selectPool(store: Store, selection?: Selection, pinned = false) {
  if (!selection) return store.project.media
  const template = store.directions.find((t) => t.id === selection.templateId)
  if (!pinned && (!template || template.version !== selection.version))
    throw new Error('The creative template changed. Choose it again.')
  if (!selection.mediaIds.length) return []
  const available = new Map(store.project.media.map((m) => [m.id, m]))
  const order = new Set(selection.mediaIds)
  const pool = [...order].flatMap((id) => available.get(id) ?? [])
  if (!pool.some((m) => m.kind !== 'audio') || (!pinned && pool.length !== order.size))
    throw new Error('Choose available project footage.')
  return pool
}

export function lockScene(store: Store, revision: string, id: string, locked: boolean) {
  const draft = structuredClone(store.requireStory(revision))
  const shot = scenes(draft.timeline).find((s) => s.id === id)
  if (!shot) throw new Error('Scene not found.')
  shot.decision ??= { role: 'Shot', reason: 'Selected in the editor.' }
  shot.decision.locked = locked
  store.stage({ ...draft, revision: crypto.randomUUID() })
}

export function feedback(project: Project) {
  const issues: string[] = []
  const { timeline } = project
  const ordered = scenes(timeline)
  const visible = new Set(
    ordered[0]?.track === 'video'
      ? visualSegments(timeline, 0, durationOf(timeline)).map(({ clip }) => clip)
      : visibleTitles(timeline),
  )
  const ratio = timeline.width / timeline.height
  let end = 0
  for (const [index, c] of ordered.entries()) {
    if (!visible.has(c)) continue
    const label = 'Scene ' + (index + 1)
    if (c.start - end > 1 / timeline.fps) issues.push(label + ' follows a gap.')
    if (c.duration < 0.25) issues.push(label + ' lasts less than a quarter second.')
    end = Math.max(end, c.start + c.duration)
    const source = project.media.find((m) => m.id === c.mediaId)
    if (source && !c.scene && Math.abs(Math.log(source.width / source.height / ratio)) > 0.65)
      issues.push(label + ' has a large change in aspect ratio. Check the framing.')
    if (!c.decision) issues.push(label + ' has no editorial note after the last change.')
  }
  if (durationOf(timeline) - end > 1 / timeline.fps)
    issues.push('The timeline continues after the last picture.')
  const sync = evaluateSync(project)
  if (sync.score !== null)
    issues.push(
      sync.cuts.filter((c) => c.onBeat).length + ' of ' + sync.cuts.length + ' cuts land near a beat.',
    )
  return issues
}

export class ProductionSession {
  active = false
  workspace: string
  constructor(
    readonly store: Store,
    public selection?: Selection,
    private readonly scope: (selection?: Selection) => string = () => 'project',
  ) {
    selectPool(store, selection)
    this.workspace = this.scope(selection)
  }
  // A template starts with a fixed source pool. Only host-created media can
  // extend it. A new asset does not edit the live cut or grant visual credit.
  addGenerated(media: Media) {
    const draft = this.active ? this.store.requireStory() : undefined
    const selected = draft?.selection ?? this.selection
    const selection = selected && { ...selected, mediaIds: [...selected.mediaIds, media.id] }
    this.store.putMedia(
      [media],
      draft && selection
        ? { ...draft, selection, review: undefined, revision: crypto.randomUUID() }
        : undefined,
    )
    if (this.selection && selection) this.selection = selection
  }
  get project() {
    const { store } = this
    if (this.active)
      return { ...store.project, media: this.pool, timeline: store.requireStory().timeline }
    if (!this.selection) return store.project
    const { width, height, fps } = store.project.timeline
    return { ...store.project, media: this.pool, timeline: { width, height, fps, clips: [] } } as Project
  }
  get pool() {
    return selectPool(
      this.store,
      this.active ? this.store.story?.selection : this.selection,
      this.active,
    )
  }
  commit(timeline: Timeline, context?: StoryContext) {
    if (!this.active) {
      if (this.selection) throw new Error('Start a storyboard first. The live edit is protected.')
      return this.store.commit(timeline)
    }
    const draft = this.store.requireStory()
    assertUnlocked(draft.timeline, timeline)
    this.store.stage({
      ...draft,
      timeline,
      context: context ?? draft.context,
      review: undefined,
      revision: crypto.randomUUID(),
    })
  }
  plan(plan: StoryPlan) {
    this.store.stage(this.prepare(plan))
    return this.resume()
  }
  prepare(plan: StoryPlan) {
    return this.prepareDraft(plan)
  }
  prepareGraphics(plan: GraphicsPlan) {
    if (this.pool.length)
      throw new Error('Use draft_storyboard for selected footage or generated media.')
    return this.prepareDraft(plan)
  }
  private prepareDraft(plan: StoryPlan | GraphicsPlan) {
    const { store } = this
    if (store.story && !this.active)
      throw new Error('A rough cut exists. Open it for revision or ask the editor to discard it.')
    const pinned = this.active ? store.story : undefined
    const selection = pinned?.selection ?? this.selection
    if (store.story?.timeline.clips.some((c) => c.decision?.locked))
      throw new Error('Open the storyboard and edit unlocked scenes individually.')
    if (store.story && tracksOf(store.story.timeline).some((track) => track.locked))
      throw new Error('Open the storyboard and edit unlocked tracks individually.')
    const templateId = selection?.templateId ?? plan.templateId
    const template = store.directions.find((t) => t.id === templateId)
    if (templateId && !template && !pinned?.selection)
      throw new Error('Choose a creative template from the library.')
    if ('direction' in plan && plan.direction && !selection)
      assertReusable(store.project, Object.values(plan.direction))
    const pool =
      selection ??
      (template
        ? {
            templateId: template.id,
            version: template.version,
            mediaIds: store.project.media.map((m) => m.id),
          }
        : undefined)
    const draft = storyboard(
      store.project,
      selection && 'direction' in plan ? { ...plan, direction: undefined } : plan,
      template,
      pool,
      pinned?.selection ? pinned.timeline : undefined,
    )
    draft.workspace = this.workspace
    return draft
  }
  resume() {
    const draft = this.store.requireStory()
    if (this.selection && JSON.stringify(draft.selection) !== JSON.stringify(this.selection))
      throw new Error('Start a storyboard for the selected template and media.')
    selectPool(this.store, draft.selection, true)
    this.workspace = draft.workspace ?? this.scope(draft.selection)
    this.active = true
    this.store.followStoryboard()
    return {
      data: {
        revision: draft.revision,
        tracks: tracksOf(draft.timeline),
        beatTrackId: draft.timeline.beatTrackId,
        shots: shotNotes(draft.timeline),
        soundtrack: draft.timeline.clips
          .filter((c) => c.track === 'audio')
          .map((c) => ({ ...c, trackId: trackIdOf(c) })),
        duration: durationOf(draft.timeline),
        direction: draft.timeline.direction,
        requiredLibraries: draft.timeline.requiredLibraries,
        story: draft.context?.story,
      },
    }
  }
  direction(values: Partial<Direction>) {
    const current = this.project.timeline
    const direction = templateDirection(current, values)
    assertReusable(this.store.project, Object.values(direction))
    this.commit({ ...current, direction })
    return { data: direction }
  }
}
