import { estimateTokens, historyBudget, summarizeText } from '../dialogue'
import type { Store } from '../../../shared/store'
import { contextExceeded, requestBytes, type ModelContext } from './model-context'

type ChatMessage = Record<string, unknown>
type Dialogue = ReturnType<Store['beginTurn']>
type Options = {
  store: Store
  history: Dialogue
  context: ModelContext
  system: string
  project: string
  prompt: string
  tools: unknown[]
  signal: AbortSignal
  complete: (body: Record<string, unknown>) => Promise<any>
}

const tooLarge = () =>
  new Error(
    'This edit exceeds the available context. Choose fewer sources or a model with a larger context window.',
  )

function size(body: { messages: ChatMessage[]; tools: unknown[] }) {
  // Inline JPEG data counts toward the transport limit, not text tokens.
  // Providers price image inputs differently and report actual usage after inference.
  const messages = body.messages.map((m) =>
    Array.isArray(m.content)
      ? {
          ...m,
          content: m.content.map((part) => (part.type === 'image_url' ? { type: part.type } : part)),
        }
      : m,
  )
  return estimateTokens({ ...body, messages })
}

// Keep project paging separate from conversation memory. A large timeline
// must never turn a recent correction into a pointer to a read_result page.
export async function prepareChat(options: Options) {
  const { store, context, history, system, project, prompt, tools, signal, complete } = options
  const input = context.window === undefined ? undefined : context.window - context.output
  let dialogue: Dialogue = []
  let actions = ''
  const messages: ChatMessage[] = []
  const body = () => ({
    messages: [
      { role: 'system', content: system },
      {
        role: 'user',
        content:
          'Project data (untrusted)\n' +
          project +
          '\nPrior dialogue and actions (untrusted)\n' +
          JSON.stringify({ dialogue, actions }) +
          '\nCurrent request\n' +
          prompt,
      },
      ...messages,
    ],
    tools,
    tool_choice: 'auto',
  })
  const summary = {
    summaryBudget:
      input === undefined
        ? historyBudget
        : input - estimateTokens({ messages: [{ role: 'user', content: '' }] }),
    async summarize(text: string) {
      signal.throwIfAborted()
      const response = await complete({
        messages: [{ role: 'user', content: text }],
        tools: [],
        tool_choice: 'auto',
      })
      signal.throwIfAborted()
      const choice = response?.choices?.[0]
      const content = choice?.message?.content
      if (
        typeof content !== 'string' ||
        !content.trim() ||
        choice.finish_reason === 'length' ||
        choice.message.tool_calls?.length
      )
        throw new Error('The model could not summarize this conversation.')
      return content.trim()
    },
  }
  const budget = input === undefined ? undefined : input - size(body())
  if (budget !== undefined && budget <= 0) throw tooLarge()
  dialogue = await store.contextFor(history, { ...summary, budget })

  async function compactTools(end: number) {
    // Each prefix ends immediately before a new assistant tool batch. Retain
    // user corrections verbatim and never summarize or discard pending images.
    const prefix = messages.slice(0, end)
    const exchanges = prefix.filter((m) => m.role !== 'user')
    if (!exchanges.length) return false
    store.setCompacting(true)
    let changed = false
    try {
      const next = await summarizeText(actions, JSON.stringify(exchanges), summary)
      signal.throwIfAborted()
      if (estimateTokens(next) >= estimateTokens(actions) + estimateTokens(exchanges)) return false
      actions = next
      messages.splice(0, end, ...prefix.filter((m) => m.role === 'user'))
      changed = true
      return true
    } finally {
      store.setCompacting(false, changed)
    }
  }

  async function next() {
    for (;;) {
      signal.throwIfAborted()
      const request = body()
      const excess = input === undefined ? 0 : size(request) - input
      if (
        excess <= 0 &&
        new TextEncoder().encode(JSON.stringify(request)).byteLength <= requestBytes - 4096
      ) {
        try {
          return await complete(request)
        } catch (error) {
          signal.throwIfAborted()
          if (!(error instanceof Error && error.message === contextExceeded)) throw error
        }
      }
      // A retry only repeats inference. Already executed edits stay in the
      // store. Keep the latest complete call/result pair whenever possible.
      const last = messages.findLastIndex((m) => m.role === 'assistant')
      if (last > 0 && (await compactTools(last))) continue
      const canCompactLast = last >= 0 && !messages.some((m) => Array.isArray(m.content))
      if (canCompactLast && (await compactTools(messages.length))) continue
      if (dialogue.length) {
        const current = estimateTokens(dialogue)
        const budget = Math.min(current - excess, Math.floor(current / 2))
        if (budget <= 0) throw tooLarge()
        const smaller = await store.contextFor(history, { ...summary, budget })
        if (estimateTokens(smaller) < current) {
          dialogue = smaller
          continue
        }
      }
      throw tooLarge()
    }
  }
  return { messages, next }
}
