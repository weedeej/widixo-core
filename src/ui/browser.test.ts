import assert from 'node:assert/strict'
import test from 'node:test'
import {
  browserRequest,
  checkStatus,
  downloadPath,
  forgetBrowser,
  HostUnavailable,
  pairBrowser,
  uploadFiles,
} from './browser'

test('pair, resume and forget use the host cookie on same-origin requests only', async (t) => {
  const requests: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.equal(init.mode, 'same-origin')
    assert.equal(init.credentials, 'same-origin')
    assert.equal(init.redirect, 'error')
    assert.equal(init.cache, 'no-store')
    const headers = new Headers(init.headers)
    assert.equal(headers.get('X-Cutline'), '1')
    assert.equal(headers.get('Authorization'), null)
    const args = init.body && JSON.parse(String(init.body))
    requests.push([init.method, path, args])
    const value =
      path === '/pair'
        ? { status: 'pending', code: '0123456789' }
        : path === '/status'
          ? { status: 'connected' }
          : true
    return Response.json({ ok: true, value })
  })
  assert.deepEqual(await pairBrowser('Kitchen tablet'), { status: 'pending', code: '0123456789' })
  assert.equal((await checkStatus()).status, 'connected')
  await browserRequest('events', { since: 23 })
  await forgetBrowser()
  assert.deepEqual(requests, [
    ['POST', '/pair', { name: 'Kitchen tablet' }],
    ['GET', '/status', undefined],
    ['GET', '/events?since=23', undefined],
    ['POST', '/disconnect', {}],
  ])
})

test('upload streams individual files in order and never sends a local path', async (t) => {
  const first = new File(['movie'], 'A & B #1.MOV')
  const second = new File(['audio'], 'chanson + été.wav')
  const requests: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.equal(init.method, 'POST')
    assert.equal(new Headers(init.headers).get('Content-Type'), 'application/octet-stream')
    const url = new URL(path, 'https://cutline.test')
    assert.equal(url.pathname, '/upload')
    requests.push([Object.fromEntries(url.searchParams), init.body])
    return Response.json({ ok: true, value: true })
  })
  assert.equal(await uploadFiles([], 'p'), false)
  assert.equal(await uploadFiles([first, second], 'p'), true)
  assert.equal(await uploadFiles([first], 'p', 'missing'), true)
  await assert.rejects(uploadFiles([first, second], 'p', 'missing'), /one file/)
  await assert.rejects(uploadFiles([first, new File(['!'], 'oops.js')], 'p'), /supported/)
  await assert.rejects(uploadFiles([new File(['!'], 'mp4')], 'p'), /supported/)
  const cancel = new AbortController()
  cancel.abort()
  assert.equal(await uploadFiles([first], 'p', undefined, undefined, cancel.signal), false)
  await assert.rejects(uploadFiles([new File([], 'empty.mov')], 'p'), /empty/)
  await assert.rejects(uploadFiles([{ size: 8 * 1024 ** 3 + 1 } as File], 'p'), /8 GiB/)
  assert.deepEqual(requests, [
    [{ projectId: 'p', name: first.name }, first],
    [{ projectId: 'p', name: second.name }, second],
    [{ projectId: 'p', name: first.name, id: 'missing' }, first],
  ])
})

test('download URLs encode the requested filename and require an opaque host handle', () => {
  const key = 'a'.repeat(64)
  const name = 'Final & done #1.mp4'
  const href = new URL(downloadPath(key, name), 'https://cutline.test/')
  assert.equal(href.pathname, '/media/' + key)
  assert.equal(href.searchParams.get('download'), name)
  assert.throws(() => downloadPath('../command', name), /available/)
})

test('the editor distinguishes a rejected command from a temporarily unreachable host', async (t) => {
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    if (path === '/status') throw new TypeError('Failed to fetch')
    return Response.json({ ok: false, error: 'Pair this device first.' }, { status: 401 })
  })
  await assert.rejects(browserRequest('call', { tool: 'undo' }), /Pair this device first/)
  await assert.rejects(checkStatus(), HostUnavailable)
})
