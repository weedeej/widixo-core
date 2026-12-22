import assert from 'node:assert/strict'
import test from 'node:test'
import { Store } from '../../shared/store'
import { estimateTokens } from './dialogue'

function project() {
  const files = new Map<string, string>()
  const open = () =>
    new Store('local', {
      exists: (file) => files.has(file),
      mkdir() {},
      join: (_root, file) => file,
      read: (file) => JSON.parse(files.get(file)!),
      write: (file, value) => {
        files.set(file, JSON.stringify(value))
      },
    })
  return open
}

test('a compacted conversation keeps the original transcript and reuses its summary across restarts', async () => {
  const open = project()
  const store = open()
  store.beginTurn('Make a family film')
  store.log({ role: 'assistant', text: 'A rough cut is ready.' })
  store.beginTurn('Keep the toast but remove the speech.')
  store.log({ role: 'assistant', text: 'Edit log '.repeat(400) })
  store.beginTurn('Keep the credits.')
  const history = store.beginTurn('Continue')
  const prompts: string[] = []
  const budget = 500
  const compact = await store.contextFor(history, {
    budget,
    summarize: async (prompt) => {
      assert.ok(store.snapshot.compacting)
      prompts.push(prompt)
      return 'Family film. Keep the toast, remove the speech.'
    },
  })
  assert.ok(prompts.length > 1)
  assert.ok(prompts.every((p) => estimateTokens(p) <= budget))
  assert.match(prompts[0], /Keep the toast/)
  assert.match(prompts[1], /remove the speech/)
  assert.ok(estimateTokens(compact) <= budget)
  assert.equal(compact.at(-1)?.text, 'Keep the credits.')
  assert.ok(!store.snapshot.compacting)
  const reopened = open()
  assert.equal(reopened.messages.filter((m) => m.compacted).length, 1)
  assert.equal(reopened.messages[3].text, 'Edit log '.repeat(400))
  const next = await reopened.contextFor(reopened.beginTurn('Again'), {
    budget,
    summarize: async () => assert.fail('Already summarized'),
  })
  assert.match(next[0].text, /Keep the toast/)
  assert.equal(next.at(-1)?.text, 'Continue')
  reopened.clearChat()
  assert.deepEqual(open().beginTurn('Start over'), [])
})

test('failed compaction keeps the transcript and never reports success', async () => {
  const store = project()()
  store.beginTurn('Opening scene. '.repeat(200))
  const history = store.beginTurn('Please continue')
  await assert.rejects(
    store.contextFor(history, {
      budget: 400,
      summarize: async () => {
        throw new Error('Cancelled')
      },
    }),
    /Cancelled/,
  )
  assert.equal(store.snapshot.compacting, false)
  assert.equal(store.messages.length, 2)
  assert.equal(store.messages[0].text, 'Opening scene. '.repeat(200))
})

test('an interrupted HTTP action preserves existing summary boundaries and omits private error details', async () => {
  const open = project()
  const store = open()
  store.beginTurn('Create a narrated tutorial. '.repeat(200))
  await store.contextFor(store.beginTurn('Generate narration.'), {
    budget: 400,
    summarize: async () => 'Tutorial with narration.',
  })
  store.log({ role: 'assistant', text: 'Preparing the narration.' })
  store.log({
    role: 'error',
    text: 'http request',
    detail: 'Failed at https://example.test/private with secret response text',
  })
  store.log({ role: 'error', text: 'Stopped' })
  const resumed = open()
  const context = await resumed.contextFor(resumed.beginTurn('Continue'), {
    summarize: async () => assert.fail('Keep the existing summary'),
  })
  assert.match(context[0].text, /Tutorial with narration/)
  assert.deepEqual(
    context.slice(1).map((entry) => entry.text),
    ['Generate narration.', 'Preparing the narration.'],
  )
  assert.match(context.at(-1)?.httpStatus ?? '', /previous HTTP request failed/i)
  assert.doesNotMatch(JSON.stringify(context), /example.test|secret response/)
})
