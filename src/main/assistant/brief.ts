import { z } from 'zod'
import type { BriefQuestion, Event } from '../../shared/bridge'
import type { Store } from '../../shared/store'

const answers = z.strictObject({
  id: z.uuid(),
  answers: z.array(z.string().trim().max(800)).length(5),
})

// A brief is tied to one turn, even when a client reconnects or puts it aside.
export class CreativeBrief {
  private pending?: { id: string; finish: (choices: string[]) => void }
  constructor(protected readonly store: Store) {}

  async ask(items: BriefQuestion[], signal: AbortSignal, emit: (event: Event) => void) {
    signal.throwIfAborted()
    const id = crypto.randomUUID()
    const responses = await new Promise<string[]>((resolve, reject) => {
      const abort = () => {
        this.pending = undefined
        reject(signal.reason)
      }
      signal.addEventListener('abort', abort, { once: true })
      this.pending = {
        id,
        finish: (choices) => {
          signal.removeEventListener('abort', abort)
          resolve(choices)
        },
      }
      emit({
        type: 'progress',
        value: { label: 'Waiting for your direction', brief: { id, questions: items } },
      })
    })
    signal.throwIfAborted()
    const chosen = items.flatMap(({ question }, i) =>
      responses[i] ? [question + '\n' + responses[i]] : [],
    )
    const summary = chosen.length ? chosen.join('\n\n') : 'Use your judgment for the five questions.'
    this.store.log({ role: 'user', text: summary })
    emit({ type: 'progress', value: { label: 'Preparing your edit' } })
    return summary
  }

  answer(raw: unknown) {
    const input = answers.parse(raw)
    const pending = this.pending
    if (!pending || input.id !== pending.id) throw new Error('These questions have already closed.')
    this.pending = undefined
    pending.finish(input.answers)
    return true
  }
}
