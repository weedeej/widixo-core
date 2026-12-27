import assert from 'node:assert/strict'
import { test } from 'node:test'
import { executeHttpRequest } from '../../../shared/http-request'
import { ProductionSession } from '../../../shared/production-session'
import { Store } from '../../../shared/store'
import { MediaReplacement } from '../media-replacement'
import { assistApi, type ApiOptions } from './assistant'
import { availableTools } from './assistant-tools'

test('only an opted-in editing assistant offers HTTP requests, including text-only models', () => {
  const offersHttp = (extract: boolean, enabled?: boolean) =>
    availableTools(false, extract, false, false, false, false, undefined, enabled).some(
      ({ function: tool }) => tool.name === 'http_request',
    )
  assert.equal(offersHttp(false), false)
  assert.equal(offersHttp(false, true), true)
  assert.equal(offersHttp(true, true), false)
})

function fixture(
  signal: AbortSignal,
  complete: ApiOptions['complete'],
  {
    approve = async () => true,
    respond = async () => {
      throw new Error('private diagnostic')
    },
    fullAccess,
    httpWavImport,
    replacement,
    emit = () => {},
  }: {
    approve?: () => Promise<boolean>
    respond?: () => Promise<Response>
    fullAccess?: boolean
    httpWavImport?: boolean
    replacement?: MediaReplacement
    emit?: ApiOptions['emit']
  } = {},
) {
  const store = new Store('test', {
    join: (root, file) => root + '/' + file,
    exists: () => false,
    mkdir() {},
    read() {
      throw new Error('No saved project')
    },
    write() {},
  })
  const sent: string[] = []
  const edit = (prompt = 'Generate narration and check the timeline.', activeSignal = signal) =>
    assistApi({
      store,
      signal: activeSignal,
      args: { prompt },
      httpRequests: true,
      fullAccess,
      httpWavImport,
      vision: false,
      replacement,
      emit,
      async acceptStory() {
        assert.fail('No draft to approve')
      },
      createTools() {
        return {
          production: new ProductionSession(store),
          allowSheets: false,
          startAgent() {},
          media() {
            throw new Error('No media')
          },
          async frames() {
            throw new Error('No frames')
          },
          async execute({ tool, args }, signal) {
            if (tool === 'get_timeline') return { data: store.project.timeline }
            assert.equal(tool, 'http_request')
            return executeHttpRequest(args, signal, approve, async (url) => {
              sent.push(url)
              return respond()
            })
          },
        }
      },
      complete,
    })
  return { edit, sent, store }
}

const post = { url: 'https://example.test/tts', method: 'POST', body: 'private narration' }
function call(id: string, name = 'http_request', args: object = post) {
  return { id, type: 'function', function: { name, arguments: JSON.stringify(args) } }
}

for (const scenario of ['approved', 'declined', 'model URL']) {
  test(`a sign-in challenge prompts only for user links and checks replacement approval (${scenario})`, async (t) => {
    const original = 'https://example.test/review'
    const address = 'https://public.test/review'
    const replacement = new MediaReplacement()
    const prompts: unknown[] = []
    let approvals = 0
    const steps = [
      { tool_calls: [call('review', 'http_request', { method: 'GET', url: original })] },
      { content: 'Review checked.' },
    ]
    let reply = ''
    const { edit, sent } = fixture(
      t.signal,
      async ({ messages }) => {
        reply = JSON.stringify((messages as unknown[]).at(-1))
        const message = steps.shift()
        assert.ok(message)
        return { choices: [{ message }] }
      },
      {
        replacement,
        emit(event) {
          if (event.type !== 'progress' || !event.value?.mediaLink) return
          const { id, kind } = event.value.mediaLink
          prompts.push(kind)
          replacement.answer({ id, url: address })
        },
        approve: async () => ++approvals === 1 || scenario !== 'declined',
        respond: async () =>
          approvals === 1 ? new Response(null, { status: 401 }) : new Response('public review'),
      },
    )
    await edit(scenario === 'model URL' ? 'Check the review.' : `Check ${original}.`)
    assert.deepEqual(prompts, scenario === 'model URL' ? [] : ['web'])
    assert.equal(approvals, scenario === 'model URL' ? 1 : 2)
    assert.deepEqual(sent, scenario === 'approved' ? [original, address] : [original])
    assert.match(reply, scenario === 'approved' ? /public review/ : scenario === 'declined' ? /declined/i : /401/)
    assert.doesNotMatch(reply, /public\.test/)
  })
}

test('after an uncertain HTTP failure another tool can run without replaying the POST', async (t) => {
  const replies = new Map<string, string>()
  const steps = [
    { tool_calls: [call('send')] },
    { tool_calls: [call('retry'), call('timeline', 'get_timeline', {})] },
    { content: 'The timeline is empty. Narration could not be confirmed.' },
  ]
  const { edit, sent, store } = fixture(t.signal, async ({ messages }) => {
    for (const entry of messages as { role: string; tool_call_id: string; content: string }[])
      if (entry.role === 'tool') replies.set(entry.tool_call_id, entry.content)
    const message = steps.shift()
    assert.ok(message)
    return { choices: [{ message }] }
  })
  await edit()
  assert.match(replies.get('send')!, /may have reached the server/)
  assert.deepEqual(JSON.parse(replies.get('timeline')!), store.project.timeline)
  assert.equal(store.messages.at(-1)?.role, 'assistant')
  assert.doesNotMatch(
    JSON.stringify(store.messages),
    /example.test|private narration|private diagnostic/,
  )
  assert.deepEqual(sent, [post.url])
  assert.match(replies.get('retry')!, /not sent|blocked|skipped/i)
})

for (const mix of ['alone', 'with an unchanged timeline read']) {
  test(`a provider repeating a failed HTTP request ${mix} stops with an actionable error`, async (t) => {
    const { edit, sent, store } = fixture(t.signal, async () => {
      const actions = [call(crypto.randomUUID())]
      if (mix !== 'alone') actions.push(call(crypto.randomUUID(), 'get_timeline', {}))
      return { choices: [{ message: { tool_calls: actions } }] }
    })
    await assert.rejects(edit(), /blocked a repeated HTTP request/i)
    assert.deepEqual(sent, [post.url])
    const errors = store.messages.filter((m) => m.role === 'error')
    assert.equal(errors.length, 1)
    assert.match(errors[0].detail!, /may have reached the server/)
  })
}

test('a rejected payload can be corrected before continuing the edit', async (t) => {
  const steps = [
    { tool_calls: [call('send')] },
    { tool_calls: [call('fixed', 'http_request', { ...post, body: '{"text":"private narration"}' })] },
    { content: 'Accepted.' },
  ]
  const replies = new Map<string, string>()
  let rejected = false
  const { edit, sent, store } = fixture(
    t.signal,
    async ({ messages }) => {
      for (const entry of messages as { role: string; tool_call_id: string; content: string }[])
        if (entry.role === 'tool') replies.set(entry.tool_call_id, entry.content)
      return { choices: [{ message: steps.shift() }] }
    },
    {
      async respond() {
        if (rejected) return new Response('accepted')
        rejected = true
        return new Response('Missing text', { status: 422 })
      },
    },
  )
  await edit()
  assert.match(JSON.parse(replies.get('send')!).guidance, /correct/i)
  assert.equal(JSON.parse(replies.get('fixed')!).ok, true)
  assert.deepEqual(sent, [post.url, post.url])
  assert.doesNotMatch(JSON.stringify(store.messages), /private narration|Missing text/)
})

test('a 503 blocks a changed write but retries a separate status read automatically', async (t) => {
  const headers = [
    { name: 'Content-Type', value: 'application/json' },
    { name: 'Accept', value: 'audio/wav' },
  ]
  const first = { ...post, headers, body: '{"text":"first","volume":1}' }
  const changed = {
    ...post,
    url: 'https://EXAMPLE.test:443/tts',
    headers: headers.toReversed(),
    body: '{"volume":1,"text":"revised"}',
  }
  const status = { method: 'GET', url: 'https://example.test/status' }
  const steps = [
    { tool_calls: [call('send', 'http_request', first), call('retry', 'http_request', changed)] },
    { tool_calls: [call('status', 'http_request', status)] },
    { content: 'The service rejected the narration.' },
  ]
  const replies = new Map<string, string>()
  const { edit, sent, store } = fixture(
    t.signal,
    async ({ messages }) => {
      for (const entry of messages as { role: string; tool_call_id: string; content: string }[])
        if (entry.role === 'tool') replies.set(entry.tool_call_id, entry.content)
      return { choices: [{ message: steps.shift() }] }
    },
    { respond: async () => new Response('private error body', { status: 503 }) },
  )
  await edit()
  const response = JSON.parse(replies.get('send')!)
  assert.equal(response.status, 503)
  assert.equal(response.ok, false)
  assert.equal(response.body, 'private error body')
  assert.deepEqual(sent, [post.url, status.url, status.url])
  assert.match(JSON.parse(replies.get('status')!).guidance, /workaround/i)
  assert.match(replies.get('retry')!, /blocked/i)
  assert.ok(store.messages.some((m) => m.role === 'error' && m.text === 'http request'))
  assert.doesNotMatch(JSON.stringify(store.messages), /private error body|example.test|revised/)
})

test('continuing a stopped edit tells the provider about the uncertain HTTP result without replaying private data', async (t) => {
  const interrupted = new AbortController()
  let prior = ''
  const { edit, store } = fixture(t.signal, async ({ messages }) => {
    const chat = messages as { role: string; content: string }[]
    if (interrupted.signal.aborted) {
      prior = chat.find((m) => m.role === 'user')!.content
      return { choices: [{ message: { content: 'The narration remains unverified.' } }] }
    }
    if (chat.some((m) => m.role === 'tool')) interrupted.abort()
    return { choices: [{ message: { tool_calls: [call('send')] } }] }
  })
  await assert.rejects(edit('Generate narration.', interrupted.signal), { name: 'AbortError' })
  store.log({ role: 'error', text: 'Stopped' })
  await edit('Continue')
  assert.match(prior, /may have reached the server/)
  assert.match(prior, /continue is not permission to retry/i)
  assert.doesNotMatch(prior, /example.test|private narration|private diagnostic/)
  assert.equal(store.messages[0].text, 'Generate narration.')
  await edit('Describe the timeline')
  assert.doesNotMatch(prior, /may have reached the server/)
})

test('declining an HTTP request suppresses further prompts for it until another edit', async (t) => {
  let reviews = 0
  const { edit, sent } = fixture(
    t.signal,
    async () => ({ choices: [{ message: { tool_calls: [call(crypto.randomUUID())] } }] }),
    {
      async approve() {
        reviews++
        return false
      },
    },
  )
  await assert.rejects(edit(), /blocked a repeated HTTP request/i)
  assert.equal(reviews, 1)
  await assert.rejects(edit('Retry the request.'), /blocked a repeated HTTP request/i)
  assert.equal(reviews, 2)
  assert.deepEqual(sent, [])
})

test('correcting invalid arguments and making separate successful requests remain possible', async (t) => {
  const invalid = { ...post, headers: [{ name: 'Cookie', value: 'private header' }] }
  const other = { ...post, body: 'Another paragraph' }
  const steps = [
    { tool_calls: [call('invalid', 'http_request', invalid)] },
    { tool_calls: [call('corrected'), call('separate', 'http_request', other)] },
    { content: 'Both paragraphs are ready.' },
  ]
  const { edit, sent, store } = fixture(
    t.signal,
    async () => ({ choices: [{ message: steps.shift() }] }),
    { respond: async () => new Response('ready') },
  )
  await edit()
  assert.deepEqual(sent, [post.url, post.url])
  assert.equal(store.messages.at(-1)?.role, 'assistant')
  assert.doesNotMatch(JSON.stringify(store.messages), /private header/)
})

for (const malformed of ['{"url":', JSON.stringify({ ...post, method: 'GET' })]) {
  test(`repeating malformed HTTP ${malformed.endsWith(':') ? 'JSON' : 'fields'} stops without sending`, async (t) => {
    const { edit, sent, store } = fixture(t.signal, async () => {
      const request = call(crypto.randomUUID())
      request.function.arguments = malformed
      return { choices: [{ message: { tool_calls: [request] } }] }
    })
    await assert.rejects(edit(), /blocked a repeated HTTP request/i)
    assert.deepEqual(sent, [])
    assert.doesNotMatch(JSON.stringify(store.messages), /example.test|private narration/)
  })
}

test('Web reports an omitted binary response and does not repeat the request', async (t) => {
  const { edit, sent, store } = fixture(
    t.signal,
    async ({ messages }) => {
      const result = (messages as { role: string; content: string }[]).find((m) => m.role === 'tool')
      if (result) {
        assert.match(result.content, /No file was saved/)
        assert.doesNotMatch(result.content, /private audio/)
      }
      return { choices: [{ message: { tool_calls: [call(crypto.randomUUID())] } }] }
    },
    { respond: async () => new Response('private audio', { headers: { 'Content-Type': 'audio/wav' } }) },
  )
  await assert.rejects(edit(), /blocked a repeated HTTP request/i)
  assert.deepEqual(sent, [post.url])
  assert.doesNotMatch(JSON.stringify(store.messages), /private audio/)
})

test('the provider gets the current host’s permission and WAV capabilities', async (t) => {
  for (const host of [{}, { httpWavImport: true }, { httpWavImport: true, fullAccess: true }]) {
    const { edit } = fixture(
      t.signal,
      async ({ messages, tools }) => {
        const system = (messages as { role: string; content: string }[]).find(
          (m) => m.role === 'system',
        )!
        const actions = tools as { function: { name: string; description: string } }[]
        const http = actions.find((item) => item.function.name === 'http_request')!.function
        if (host.fullAccess) {
          assert.match(system.content, /do not ask for permission/i)
          assert.doesNotMatch(system.content, /confirm the destination/i)
        } else assert.match(system.content, /confirm the destination/i)
        if (host.httpWavImport) {
          assert.match(http.description, /audio\/wav.*mediaId/)
          assert.doesNotMatch(http.description, /only text responses/i)
        } else {
          assert.match(http.description, /only text responses/i)
          assert.doesNotMatch(http.description, /mediaId/)
        }
        return { choices: [{ message: { content: 'Ready.' } }] }
      },
      host,
    )
    await edit()
  }
})
