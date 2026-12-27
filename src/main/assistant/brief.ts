import { z } from 'zod'
import type { BriefQuestion, Event } from '../../shared/bridge'
import {
  assertReusable,
  directionSchema,
  fields,
  missingDirection,
  templateDirection,
} from '../../shared/direction'
import type { Project } from '../../shared/model'
import type { Store } from '../../shared/store'

const answers = z.strictObject({
  id: z.uuid(),
  answers: z.array(z.string().trim()),
})

// A brief is tied to one turn, even when a client reconnects or puts it aside.
export class CreativeBrief {
  private pending?: { id: string; count: number; template: boolean; finish: (choices: string[]) => void }
  constructor(protected readonly store: Store) {}

  get waiting() {
    return !!this.pending
  }

  async completeTemplate(
    args: Record<string, unknown>,
    project: Project,
    signal: AbortSignal,
    emit: (event: Event) => void,
  ) {
    const name = z.string().trim().min(1).parse(args.name)
    const supplied = directionSchema.partial().optional().parse(args.direction)
    const direction = templateDirection(project.timeline, supplied)
    const values = [name, ...Object.values(direction)]
    assertReusable(this.store.project, values)
    if (project !== this.store.project) assertReusable(project, values)
    const missing = missingDirection(direction)
    if (!missing.length) return args
    const questions = missing.map((key) => ({ question: fields[key], choices: [] }))
    const responses = await this.collect(questions, signal, emit, true)
    missing.forEach((key, i) => {
      direction[key] = responses[i]
    })
    emit({ type: 'progress', value: { label: 'Saving template' } })
    return { ...args, direction }
  }

  private async collect(
    items: BriefQuestion[],
    signal: AbortSignal,
    emit: (event: Event) => void,
    template = false,
  ) {
    signal.throwIfAborted()
    if (this.pending) throw new Error('Answer the open questions first.')
    const id = crypto.randomUUID()
    const responses = await new Promise<string[]>((resolve, reject) => {
      const abort = () => {
        this.pending = undefined
        reject(signal.reason)
      }
      signal.addEventListener('abort', abort, { once: true })
      this.pending = {
        id,
        count: items.length,
        template,
        finish: (choices) => {
          signal.removeEventListener('abort', abort)
          resolve(choices)
        },
      }
      emit({
        type: 'progress',
        value: {
          label: 'Waiting for your direction',
          brief: { id, questions: items, ...(template && { template }) },
        },
      })
    })
    signal.throwIfAborted()
    return responses
  }

  async ask(items: BriefQuestion[], signal: AbortSignal, emit: (event: Event) => void) {
    const responses = await this.collect(items, signal, emit)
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
    if (input.answers.length !== pending.count) throw new Error('Check the number of answers.')
    if (pending.template) input.answers.forEach((answer) => directionSchema.shape.story.parse(answer))
    this.pending = undefined
    pending.finish(input.answers)
    return true
  }
}
