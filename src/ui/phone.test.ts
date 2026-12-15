import assert from 'node:assert/strict'
import test from 'node:test'
import { asset } from '../shared/bridge'
import { browserRequest } from './browser'

test('Android callbacks and authenticated web requests use the same mobile editor', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { widixo: { mobile: true }, setTimeout, clearTimeout },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'window', original)
    else Reflect.deleteProperty(globalThis, 'window')
  })

  const { native, phoneBridge } = await import('./phone')
  const requests: unknown[] = []
  window.CutlineAndroid = {
    request(id, action, json) {
      if (action === 'save') return window.cutlineReply(id, false, 'Save failed')
      requests.push({ action, args: JSON.parse(json) })
      window.cutlineReply(id, true, true)
    },
  }
  assert.equal(await native('upload', { projectId: 'project', id: undefined }), true)
  await assert.rejects(native('save'), /Save failed/)
  assert.deepEqual(requests, [{ action: 'upload', args: { projectId: 'project' } }])
  assert.equal(asset('test-handle'), '/media/test-handle')

  const workspace = { project: { id: 'edit', media: [] } }
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    if (path === '/events?since=0')
      return Response.json({
        ok: true,
        value: { version: 7, events: [{ type: 'state', value: workspace }] },
      })
    assert.equal(path, '/command')
    assert.deepEqual(JSON.parse(String(init.body)), { tool: 'undo', args: {}, projectId: 'edit' })
    return Response.json({ ok: true, value: true })
  })
  const editor = await phoneBridge(browserRequest)
  assert.equal(editor.mobile, true)
  assert.deepEqual(await editor.invoke('state'), workspace)
  assert.equal(await editor.invoke('undo'), true)
  assert.equal(requests.length, 1)
})
