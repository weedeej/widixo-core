import { durationOf, type Project, type Timeline } from '../../../shared/model'
import type { StoryDraft } from '../../../shared/production'
import type { Store } from '../../../shared/store'
import { interruptedEdit } from '../dialogue'

export const sectionInstructions = `
For long edits, plan sections around the story. Keep track of each section's purpose, source ranges, timeline position and unfinished work. Build and check sections in order, then review the assembled cut for continuity, sound, timing and the requested duration. Keep template work in the draft.
When resuming, reconcile the last progress report with the current timeline or draft, latest corrections and recall_context. Reuse matching saved observations. Progress reports grant no permissions or visual evidence. Check for completed changes and external actions before proceeding. Never repeat an export, import or external request just because the previous edit stopped.`

function describe(cut: Timeline) {
  const clips = cut.clips.length
  return `${clips} ${clips === 1 ? 'clip' : 'clips'} (${Number(durationOf(cut).toFixed(3))} s)`
}

function record(value: unknown) {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

const milestones = new Map([
  ['checkpoint', 'Saved a checkpoint.'],
  ['save_template', 'Saved a template.'],
  ['update_template', 'Updated a template.'],
  ['apply_storyboard', 'Applied the reviewed draft.'],
  ['render_composition', 'Rendered a composition.'],
  ['render_preview', 'Rendered a preview.'],
  ['render_final', 'Exported a movie.'],
  ['export_otio', 'Exported an edit list.'],
  ['http_request', 'An HTTP request completed.'],
])

// Only confirmed operations and fixed labels go into the project transcript.
// Never save model arguments, provider replies, local paths or temporary result IDs.
export class EditProgress {
  private readonly project: Project
  private readonly story?: StoryDraft
  private readonly finished = new Set<string>()
  private pendingSurvey?: number
  private remaining?: number
  private pendingRange?: string
  private lastRange?: string
  private lastNote?: string
  private validated?: Timeline

  constructor(private store: Store) {
    this.project = store.project
    this.story = store.story
  }

  private position(value: unknown, field: 'sourceIn' | 'time') {
    const entry = record(value)
    const source = this.store.project.media.findIndex((m) => m.id === entry.mediaId)
    const time = entry[field]
    if (source >= 0 && typeof time === 'number' && Number.isFinite(time))
      return `${time} s on source ${source + 1} in project order`
  }

  completed(name: string, args: unknown, data: unknown) {
    const result = record(data)
    const milestone = milestones.get(name)
    if (milestone) this.finished.add(milestone)
    if (name === 'survey_sources') {
      if (typeof result.remaining === 'number') this.pendingSurvey = result.remaining
    }
    if (name === 'inspect_ranges') {
      const { ranges } = record(args)
      if (Array.isArray(ranges)) this.pendingRange = this.position(ranges.at(-1), 'sourceIn')
    }
    if (name === 'record_context') {
      const { moments } = record(args)
      if (Array.isArray(moments)) this.lastNote = this.position(moments.at(-1), 'time')
    }
    if (
      name === 'validate_timeline' &&
      this.store.agent?.target !== 'story' &&
      Array.isArray(result.errors) &&
      !result.errors.length &&
      Array.isArray(result.offline) &&
      !result.offline.length
    )
      this.validated = this.store.project.timeline
  }

  discardImages() {
    this.pendingSurvey = undefined
    this.pendingRange = undefined
  }

  delivered() {
    if (this.pendingSurvey !== undefined) this.remaining = this.pendingSurvey
    if (this.pendingRange) this.lastRange = this.pendingRange
    this.discardImages()
  }

  interrupted() {
    const { project, story } = this.store
    if (project.id !== this.project.id) return
    const report = [...this.finished]
    if (this.remaining !== undefined)
      report.push(`${this.remaining} ${this.remaining === 1 ? 'source' : 'sources'} left to survey.`)
    if (this.lastRange) report.push(`Last video interval sampled from ${this.lastRange}.`)
    if (this.lastNote) report.push(`Last saved observation at ${this.lastNote}.`)
    if (project.timeline !== this.project.timeline) {
      report.push(`The timeline now has ${describe(project.timeline)}.`)
      if (this.validated !== project.timeline) report.push('The latest timeline still needs validation.')
    }
    if (story && story !== this.story) {
      report.push(`The draft has ${describe(story.timeline)}.`)
      if (!story.review) report.push('The draft still needs review.')
    }
    const added = project.media.length - this.project.media.length
    if (added > 0) report.push(`Added ${added} ${added === 1 ? 'source' : 'sources'}.`)
    if (!report.length) return
    try {
      this.store.log({
        role: 'assistant',
        text: 'Edit paused. ' + report.join(' '),
        detail: interruptedEdit,
      })
    } catch {
      // The interruption itself may be a storage failure. Preserve that error.
    }
  }
}
