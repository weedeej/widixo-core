import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type ServerResponse } from 'node:http'
import { test, type TestContext } from 'node:test'
import { executeHttpRequest, HttpRequestGuard, RepeatedHttpRequest } from './http-request'

async function endpoint(t: TestContext, respond: (response: ServerResponse, body: string) => void) {
  const received: string[] = []
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    received.push(body)
    respond(response, body)
  })
  server.listen(0, '127.0.0.1')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port + '/hook'
  const guard = new HttpRequestGuard()
  function run(method: string, body?: string, confirm = async () => true, signal = t.signal) {
    const args = { method, body, url }
    return guard.execute(args, () => executeHttpRequest(args, signal, confirm))
  }
  return { received, run, url }
}

test('a rejected payload can be corrected without replaying the original', async (t) => {
  const { received, run } = await endpoint(t, (response, body) => {
    if (body !== 'corrected') response.writeHead(422)
    response.end('reply')
  })
  const first = await run('POST', 'invalid')
  assert.match(JSON.stringify(first.data), /correct/i)
  await assert.rejects(run('POST', 'invalid'), RepeatedHttpRequest)
  assert.match(JSON.stringify((await run('POST', 'corrected')).data), /"ok":true/)
  assert.deepEqual(received, ['invalid', 'corrected'])
})

test('a failed correction returns the rejection and stops further revisions', async (t) => {
  const { received, run } = await endpoint(t, (response) => response.writeHead(400).end('invalid'))
  await run('POST', 'first')
  const second = await run('POST', 'second')
  assert.match(JSON.stringify(second.data), /workaround/i)
  await assert.rejects(run('POST', 'third'), RepeatedHttpRequest)
  assert.deepEqual(received, ['first', 'second'])
})

test('a lost write reply blocks even a changed payload', async (t) => {
  const { received, run } = await endpoint(t, (response) => response.destroy())
  await assert.rejects(run('POST', 'first'), /may have reached/)
  await assert.rejects(run('POST', 'second'), RepeatedHttpRequest)
  assert.deepEqual(received, ['first'])
})

test('transient reads recover, but Retry-After prevents immediate retry', async (t) => {
  let attempts = 0
  const { received, run } = await endpoint(t, (response) => {
    attempts++
    if (attempts === 1) response.writeHead(503)
    if (attempts > 2) response.writeHead(503, { 'retry-after': '60' })
    response.end('reply')
  })
  assert.match(JSON.stringify((await run('GET')).data), /"ok":true/)
  assert.match(JSON.stringify((await run('GET')).data), /"status":503/)
  assert.equal(received.length, 3)
})

test('persistent 503 returns the final reply and prevents further replay', async (t) => {
  let attempts = 0
  const { received, run } = await endpoint(t, (response) => {
    response.writeHead(503).end(++attempts === 1 ? 'busy' : 'still busy')
  })
  const { data } = await run('GET')
  assert.ok(data && typeof data === 'object' && 'status' in data && 'body' in data && 'guidance' in data)
  assert.equal(data.status, 503)
  assert.equal(data.body, 'still busy')
  assert.match(String(data.guidance), /workaround/i)
  await assert.rejects(run('GET'), RepeatedHttpRequest)
  assert.equal(received.length, 2)
})

test('failed WAV import never repeats a successful GET', async (t) => {
  const { received, url } = await endpoint(t, (response) => {
    response.writeHead(200, { 'Content-Type': 'audio/wav' }).end('invalid audio')
  })
  await assert.rejects(
    executeHttpRequest({ method: 'GET', url }, t.signal, async () => true, fetch, {
      mediaTimeout: 20000,
      async importWav() {
        throw new Error('invalid audio')
      },
    }),
    /could not import/,
  )
  assert.equal(received.length, 1)
})

for (const stop of [true, false]) {
  test((stop ? 'Stop' : 'denial') + ' during retry review prevents the second send', async (t) => {
    const { received, run } = await endpoint(t, (response) => response.writeHead(500).end())
    const turn = new AbortController()
    const approve = async () => {
      if (!received.length) return true
      if (stop) turn.abort()
      return false
    }
    await assert.rejects(run('HEAD', undefined, approve, turn.signal), stop ? /abort/i : /declined/)
    await assert.rejects(run('HEAD'), RepeatedHttpRequest)
    assert.equal(received.length, 1)
  })
}
