import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { MediaReplacement } from '../main/assistant/media-replacement'
import { executeHttpRequest, executeWithPublicAddress, HttpRequestGuard } from './http-request'

const request = { method: 'GET', url: 'https://example.org/status' }
const approve = async () => true
const noReview = async () => assert.fail('An invalid request reached approval')
const noSend = async () => assert.fail('A request left the editor')

test('user HTTP challenges resume with new origin approvals and guarded read retries', async (t) => {
  const guard = new HttpRequestGuard()
  const links = new MediaReplacement()
  const approved: (string | undefined)[] = []
  const addresses = ['https://other.example/private', 'https://public.example/ok']
  const responses = [
    new Response('private', { status: 401 }),
    new Response('private', { status: 403, headers: { 'WWW-Authenticate': 'Basic' } }),
    new Response('', { status: 503 }),
    new Response('public'),
  ]
  const result = await executeWithPublicAddress(
    guard,
    request,
    (args) =>
      executeHttpRequest(
        args,
        t.signal,
        async (action) => {
          approved.push(action.httpOrigin)
          return true
        },
        async () => responses.shift()!,
      ),
    (url, run) =>
      links.run(
        url,
        run,
        t.signal,
        (event) => {
          if (event.type !== 'progress' || !event.value?.mediaLink) return
          const { kind, id } = event.value.mediaLink
          assert.equal(kind, 'web')
          links.answer({ id, url: addresses.shift() })
        },
        'web',
      ),
  )
  assert.equal((result.data as { body: string }).body, 'public')
  assert.deepEqual(approved, [
    'https://example.org',
    'https://other.example',
    'https://public.example',
    'https://public.example',
  ])
  await assert.rejects(executeWithPublicAddress(guard, request, noSend), /repeated/)
  await assert.rejects(
    executeWithPublicAddress(guard, { ...request, url: 'https://other.example/private' }, noSend),
    /repeated/,
  )
})

test('embedded credentials never reach approval and the replacement preserves the requested action', async (t) => {
  const links = new MediaReplacement()
  const url = 'https://public.example/action'
  const action = { method: 'POST', body: 'create' }
  const sent: unknown[] = []
  await executeWithPublicAddress(
    new HttpRequestGuard(),
    { ...action, url: 'https://user:pass@example.org/action' },
    async (args) => {
      sent.push(args)
      return { data: { ok: true } }
    },
    (value, run) =>
      links.run(
        value,
        run,
        t.signal,
        (event) => {
          if (event.type === 'progress' && event.value?.mediaLink)
            links.answer({ id: event.value.mediaLink.id, url })
        },
        'web',
      ),
  )
  assert.deepEqual(sent, [{ ...action, url }])
})

test('tool challenges, ordinary denials, query validation and network failures keep their HTTP outcomes', async (t) => {
  const run = (status: number, user = true, url = request.url) =>
    executeWithPublicAddress(
      new HttpRequestGuard(),
      { ...request, url },
      (args) =>
        executeHttpRequest(args, t.signal, approve, async () => {
          if (!status) throw new TypeError('Failed to fetch')
          return new Response('rejected', { status })
        }),
      user
        ? (value, send) => new MediaReplacement().run(value, send, t.signal, () => assert.fail(), 'web')
        : undefined,
    )
  assert.equal(((await run(401, false)).data as { status: number }).status, 401)
  assert.equal(((await run(403)).data as { status: number }).status, 403)
  await assert.rejects(run(0), /Could not read/)
  for (const key of ['key', 'signature'])
    await assert.rejects(run(401, true, request.url + '?' + key + '=x'), /without credentials/)
})

test('remembered approval covers only the displayed origin across paths, queries, payloads and methods', async (t) => {
  async function review(url: string, method = 'GET') {
    let key = ''
    await assert.rejects(
      executeHttpRequest(
        { method, url, body: method === 'POST' ? 'new body' : undefined },
        t.signal,
        async ({ detail, httpOriginKey, httpOrigin }) => {
          assert.equal(httpOrigin, new URL(url).origin)
          assert.ok(
            detail.startsWith('“Allow always” covers any request to ' + new URL(url).origin + '\n'),
          )
          assert.ok(httpOriginKey && /^[a-f0-9]{64}$/.test(httpOriginKey))
          key = httpOriginKey
          return false
        },
        noSend,
      ),
      /declined/,
    )
    return key
  }
  const approved = await review('https://EXAMPLE.org:443/status')
  assert.equal(await review('https://example.org/hook?next=1', 'POST'), approved)
  assert.notEqual(await review('http://example.org/status'), approved)
  assert.notEqual(await review('https://example.org:8080/status'), approved)
  assert.notEqual(await review('https://child.example.org/status'), approved)
  assert.notEqual(await review('https://example.org.evil.test/status'), approved)
})

test('a reviewed JSON POST sends the displayed payload once and returns an HTTP error response', async (t) => {
  const received: unknown[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    received.push([req.method, req.url, req.headers['content-type'], body])
    res.writeHead(409, { 'content-type': 'application/json; charset=utf-8', 'set-cookie': 'private' })
    res.end('{"error":"duplicate"}')
  })
  server.listen(0, '127.0.0.1')
  t.after(() => {
    server.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port + '/hook?source=editor'
  const body = '{"name":"剪輯"}'
  const args = {
    method: 'POST',
    url,
    headers: [{ name: 'Content-Type', value: 'application/json' }],
    body,
  }
  const result = await executeHttpRequest(args, t.signal, async ({ detail }) => {
    assert.deepEqual(received, [])
    assert.match(detail, /without encryption/)
    assert.match(detail, /assistant provider/)
    assert.ok(detail.includes('POST ' + url + '\ncontent-type: application/json\n\n' + body))
    args.body = 'A replacement must not be sent'
    return true
  })
  assert.deepEqual(received, [['POST', '/hook?source=editor', 'application/json', body]])
  assert.deepEqual(result.data, {
    status: 409,
    ok: false,
    contentType: 'application/json',
    body: '{"error":"duplicate"}',
    truncated: false,
  })
})

test('each request can be declined or cancelled before any network activity', async (t) => {
  const args = { method: 'PATCH', url: 'https://192.168.1.3/hook', body: 'one\u202etwo' }
  await assert.rejects(
    executeHttpRequest(
      args,
      t.signal,
      async ({ detail }) => {
        assert.ok(detail.includes('one\\u202etwo'))
        assert.ok(!detail.includes('\u202e'))
        return false
      },
      noSend,
    ),
    /declined/,
  )
  const turn = new AbortController()
  await assert.rejects(
    executeHttpRequest(
      args,
      turn.signal,
      async () => {
        turn.abort()
        return true
      },
      noSend,
    ),
    { name: 'AbortError' },
  )
  await assert.rejects(executeHttpRequest(args, turn.signal, noReview, noSend), { name: 'AbortError' })
})

test('unsafe targets, credentials, ambiguous URLs and invalid request options never reach review', async (t) => {
  for (const url of [
    'ftp://example.org',
    'https://example.org@attacker.example',
    'https://user:pass@example.org',
    'https://example.org/?api_key=secret',
    'https://example.org/#fragment',
    'https://example.org\\@other.example/',
    'https://example.org\n',
    'https://%65xample.org/',
    'http://127.1',
    'http://0x7f000001/',
    'http://169.254.169.254/',
    'http://100.100.100.200/',
    'http://168.63.129.16/',
    'http://[::ffff:169.254.169.254]/',
    'http://[fe80::1]/',
    'http://[fd00:0ec2::254]/',
    'http://metadata.google.internal./',
  ]) {
    await assert.rejects(executeHttpRequest({ ...request, url }, t.signal, noReview, noSend), /URL/, url)
  }
  for (const invalid of [
    { method: 'TRACE' },
    { body: 'Get with body' },
    { credentials: 'include' },
    { headers: [{ name: 'Authorization', value: 'private' }] },
    { headers: [{ name: 'Cookie', value: 'private' }] },
    { headers: [{ name: 'X-Api-Key', value: 'private' }] },
    { headers: [{ name: 'Accept', value: 'application/json\nCookie: private' }] },
    {
      headers: [
        { name: 'Accept', value: 'a' },
        { name: 'ACCEPT', value: 'b' },
      ],
    },
  ]) {
    await assert.rejects(
      executeHttpRequest({ ...request, ...invalid }, t.signal, noReview, noSend),
      /HTTP|body/,
    )
  }
})

test('redirects and transport diagnostics stay private across a safe read retry', async (t) => {
  const attempts: RequestInit[] = []
  const send = async (_url: string, init: RequestInit) => {
    attempts.push(init)
    throw new Error('private diagnostic')
  }
  await assert.rejects(executeHttpRequest(request, t.signal, approve, send), (error: Error) => {
    assert.doesNotMatch(error.message, /private/)
    assert.match(error.message, /may have reached the server/)
    return true
  })
  assert.equal(attempts.length, 2)
  assert.deepEqual(attempts[1], { ...attempts[0], signal: attempts[1].signal })
  assert.equal(attempts[0].redirect, 'error')
  assert.equal(attempts[0].credentials, 'omit')
  assert.equal(attempts[0].mode, 'cors')
  assert.equal(attempts[0].referrerPolicy, 'no-referrer')
})

test('long responses are bounded while streaming and binary data stays out of tool output', async (t) => {
  let stopped = false
  const stream = new ReadableStream({
    pull(controller) {
      controller.enqueue(new TextEncoder().encode('x'.repeat(64000)))
    },
    cancel() {
      stopped = true
    },
  })
  const { data } = await executeHttpRequest(request, t.signal, approve, async () => new Response(stream))
  assert.ok(stopped)
  assert.deepEqual(data, {
    status: 200,
    ok: true,
    contentType: '',
    body: 'x'.repeat(22000),
    truncated: true,
  })
  const binary = await executeHttpRequest(
    request,
    t.signal,
    approve,
    async () => new Response('private', { headers: { 'Content-Type': 'application/octet-stream' } }),
  )
  assert.doesNotMatch(JSON.stringify(binary), /private/)
})

const speech = {
  method: 'POST',
  url: 'https://example.test/tts',
  headers: [{ name: 'Accept', value: 'audio/wav' }],
  body: 'Narration',
}
const audio = {
  mediaId: 'narration',
  kind: 'audio' as const,
  name: 'Narration.wav',
  duration: 1,
  hasAudio: true,
}
const wavResponse = (status = 200) =>
  new Response('private audio bytes', { status, headers: { 'Content-Type': 'Audio/WAV; rate=44100' } })

test('a Desktop WAV response becomes local Media while other hosts omit the bytes', async (t) => {
  const review: string[] = []
  const confirm = async ({ detail }: { detail: string }) => {
    review.push(detail)
    return true
  }
  const desktop = await executeHttpRequest(speech, t.signal, confirm, async () => wavResponse(), {
    mediaTimeout: 15 * 60_000,
    async importWav(response) {
      assert.equal(await response.text(), 'private audio bytes')
      return { ...audio, path: 'private folder' }
    },
  })
  assert.deepEqual(desktop.data, { status: 200, ok: true, contentType: 'audio/wav', ...audio })
  assert.match(review[0], /WAV.*Media/)
  const web = await executeHttpRequest(speech, t.signal, confirm, async () => wavResponse())
  assert.deepEqual(web.data, {
    status: 200,
    ok: true,
    contentType: 'audio/wav',
    omitted: 'Non-text response',
  })
  assert.doesNotMatch(review[1], /WAV.*Media/)
})

test('unsuccessful or partial WAV responses never add Media and import errors stay private', async (t) => {
  const imported: number[] = []
  const host = {
    mediaTimeout: 15 * 60_000,
    async importWav(response: Response) {
      imported.push(response.status)
      throw new Error('private server diagnostic')
    },
  }
  const attempt = (status: number) =>
    executeHttpRequest(speech, t.signal, approve, async () => wavResponse(status), host)
  const error = await attempt(503)
  assert.deepEqual(error.data, {
    status: 503,
    ok: false,
    contentType: 'audio/wav',
    omitted: 'Non-text response',
  })
  for (const status of [206, 200]) {
    await assert.rejects(attempt(status), (error: Error) => {
      assert.match(error.message, /could not import.*WAV/)
      assert.doesNotMatch(error.message, /private/)
      return true
    })
  }
  assert.deepEqual(imported, [200])
})

test('only an explicit Desktop WAV request uses the host media timeout and Stop still cancels import', async (t) => {
  const turn = new AbortController()
  const host = {
    mediaTimeout: 0,
    async importWav(_response: Response, signal: AbortSignal) {
      turn.abort()
      signal.throwIfAborted()
      return audio
    },
  }
  const text = async (_url: string, init: RequestInit) => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    init.signal?.throwIfAborted()
    return new Response('ready')
  }
  await assert.rejects(
    executeHttpRequest(speech, t.signal, approve, text, host),
    /timed out.*may have reached/,
  )
  await executeHttpRequest(request, t.signal, approve, text, host)
  await executeHttpRequest(speech, t.signal, approve, text)
  await assert.rejects(
    executeHttpRequest(speech, turn.signal, approve, async () => wavResponse(), {
      ...host,
      mediaTimeout: 15 * 60_000,
    }),
    { name: 'AbortError' },
  )
})
