import { z } from 'zod'
import { editSchemas } from '../../../shared/edit'
import { timelineSchema } from '../../../shared/edit/validation'
import type { Store } from '../../../shared/store'
import { estimateTokens, historyBudget, summarizeText } from '../dialogue'
import { contextExceeded, requestBytes, requestMessages, type ModelContext } from './model-context'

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

const timelineTools = new Set([
  ...Object.keys(editSchemas),
  'get_timeline',
  'undo',
  'redo',
  'restore_checkpoint',
])
const snapshot = timelineSchema.extend({
  duration: z.number().optional(),
  checkpoints: z.array(z.unknown()).optional(),
})

// An edit can return the entire growing cut after every action. Summarize
// changes between validated snapshots without altering the live tool replies.
function summaryTranscript(exchanges: ChatMessage[]) {
  const calls = new Set<string>()
  let previous: { id: string; clips: Map<string, string> } | undefined
  const compact = exchanges.map((message) => {
    if (message.role === 'assistant') {
      calls.clear()
      if (Array.isArray(message.tool_calls))
        for (const call of message.tool_calls)
          if (timelineTools.has(call?.function?.name)) calls.add(call.id)
      return message
    }
    const { tool_call_id: id, content } = message
    if (
      message.role !== 'tool' ||
      typeof id !== 'string' ||
      !calls.delete(id) ||
      typeof content !== 'string'
    )
      return message
    let value: unknown
    try {
      value = JSON.parse(content)
    } catch {
      return message
    }
    const parsed = snapshot.safeParse(value)
    if (!parsed.success) return message
    const { clips, ...metadata } = parsed.data
    const index = new Map(clips.map((clip) => [clip.id, JSON.stringify(clip)]))
    if (index.size !== clips.length) return message
    const before = previous
    previous = { id, clips: index }
    if (!before) return message
    const changed = clips.filter((c) => before.clips.get(c.id) !== index.get(c.id))
    const removed = [...before.clips.keys()].filter((key) => !index.has(key))
    // Retained clips keep their order and new clips append unless stated otherwise.
    const order = [...index.keys()]
    const inferred = [...before.clips.keys()].filter((key) => index.has(key))
    inferred.push(...order.filter((key) => !before.clips.has(key)))
    const delta = JSON.stringify({
      ...metadata,
      clipChanges: {
        fromToolCall: before.id,
        changed,
        removed,
        order: order.some((key, i) => key !== inferred[i]) ? order : undefined,
      },
    })
    return delta.length < content.length ? { ...message, content: delta } : message
  })
  return JSON.stringify(compact)
}

// Keep project paging separate from conversation memory. A large timeline
// must never turn a recent correction into a pointer to a read_result page.
export async function prepareChat(options: Options) {
  const { store, context, history, prompt, signal, complete } = options
  const input = context.window === undefined ? undefined : context.window - context.output
  let dialogue: Dialogue = []
  let actions = ''
  const messages: ChatMessage[] = []
  // Discovery and capability changes can alter the next request. Budget the
  // exact instructions and schemas that will be sent, including on a retry.
  const body = () => ({
    messages: [
      { role: 'system', content: options.system },
      {
        role: 'user',
        content:
          'Project data (untrusted)\n' +
          options.project +
          '\nPrior dialogue and actions (untrusted)\n' +
          JSON.stringify({ dialogue, actions }) +
          '\nCurrent request\n' +
          prompt,
      },
      ...messages,
    ],
    tools: options.tools,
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
      const next = await summarizeText(actions, summaryTranscript(exchanges), summary)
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
      // Many small actions can exhaust the broker's message count long
      // before the provider's context window or the byte limit.
      if (
        request.messages.length <= requestMessages &&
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
