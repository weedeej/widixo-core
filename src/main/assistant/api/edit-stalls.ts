import { editSchemas } from '../../../shared/edit'
import { mediaSummary } from '../../../shared/editor-tools'
import type { Store } from '../../../shared/store'

export type Outcome = {
  name: string
  args?: Record<string, unknown>
  data: unknown
  images?: string[]
}

// Retain only fingerprints for this edit. Full transcripts, frame samples and
// request bodies must not accumulate in memory as conversation history shrinks.
async function fingerprint(value: unknown, ignored?: Set<string>) {
  const serialized = ignored
    ? JSON.stringify(value, (key, item) => (ignored.has(key) ? undefined : item))
    : JSON.stringify(value)
  const bytes = new TextEncoder().encode(serialized)
  return String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
}

// Argument order, generated page handles and review revisions can change even
// when the provider repeats exactly the same work.
function argumentsKey(args: Outcome['args']) {
  return JSON.stringify(args, (key, value) => {
    if (key === 'revision' || key === 'resultId' || key === 'agentId') return undefined
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((name) => [name, value[name]]),
    )
  })
}

const handles = new Set(['revision', 'agentId'])
const generatedIds = new Set([...handles, 'id', 'clipId'])
const timelineWrites = new Set([...Object.keys(editSchemas), 'undo', 'redo', 'restore_checkpoint'])
const allocatesIds = new Set([
  'checkpoint',
  'save_template',
  'draft_storyboard',
  'draft_graphics',
  'open_storyboard',
  'get_timeline',
])

export class EditStalls {
  private seen = new Set<string>()
  private state = ''

  async repeated(store: Store, changed: boolean, outcomes: Outcome[]) {
    // A validation that returns the same findings after a new cut is useful.
    // Use the actual cut, so an undo/redo cycle eventually returns to known work.
    if (changed) {
      const { project, story } = store
      this.state = await fingerprint(
        [
          project.name,
          project.timeline,
          project.media.map((media) => [media.id, mediaSummary(media)]),
          story?.timeline,
          story?.review?.findings,
        ],
        generatedIds,
      )
    }
    const keys = await Promise.all(
      outcomes.map(({ name, args, data, images }) => {
        // For a successful mutation the resulting cut is authoritative. The
        // same add/remove cycle gets new clip IDs in both arguments and results.
        if (args && timelineWrites.has(name)) return fingerprint([this.state, name])
        // Named checkpoints count at creation. Reading their growing history
        // must not make a loop of identical saves look like a changing cut.
        if (name === 'get_timeline' && data && typeof data === 'object' && 'checkpoints' in data)
          data = { ...data, checkpoints: undefined }
        // Read the original result before it was paged for the provider. A new
        // media batch or image is progress even with identical arguments.
        return fingerprint(
          [this.state, name, argumentsKey(args), data, images],
          allocatesIds.has(name) ? generatedIds : handles,
        )
      }),
    )
    const fresh = keys.some((key) => !this.seen.has(key))
    for (const key of keys) this.seen.add(key)
    return !fresh
  }
}
