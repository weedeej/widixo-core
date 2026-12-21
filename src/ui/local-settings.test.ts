import assert from 'node:assert/strict'
import test from 'node:test'

test('Local settings offer Codex and pairing without Widixo account or hosted provider controls', async (t) => {
  Object.defineProperty(globalThis, '__WIDIXO_LOCAL__', { configurable: true, value: true })
  t.after(() => {
    Reflect.deleteProperty(globalThis, '__WIDIXO_LOCAL__')
  })
  const { searchSettings } = await import('./settings-search')
  const find = (query: string) => searchSettings(query, false).map((item) => item.name)
  assert.deepEqual(find('codex model'), ['Codex CLI'])
  assert.deepEqual(find('pairing'), ['Companion devices'])
  for (const phrase of ['account', 'OpenRouter', 'API key', 'original file uploads'])
    assert.deepEqual(find(phrase), [])
})
