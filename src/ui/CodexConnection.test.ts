import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement, type ContextType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Provider } from '../shared/bridge'

test('Assistant offers the next Codex action or the existing provider, without requiring a Link step', async (t) => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { widixo: {} } })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
  })
  const { EditorContext } = await import('./editor')
  const { AssistantProvider } = await import('./CodexConnection')
  type Editor = ContextType<typeof EditorContext>
  function render(provider: Partial<Provider>, pending?: Editor['codex']['pending']) {
    const context: Partial<Editor> = {
      provider: { models: [], connected: false, label: '', ...provider },
      codex: { pending, perform: async () => {} },
    }
    return renderToStaticMarkup(
      createElement(
        EditorContext.Provider,
        { value: context as Editor },
        createElement(AssistantProvider),
      ),
    )
  }
  const missing = render({ codexStatus: 'missing' })
  assert.match(missing, /Install Codex/)
  assert.match(missing, /aria-label="Assistant settings"/)
  for (const codexStatus of ['signedOut', 'unlinked'] as const) {
    const signedOut = render({ codexStatus })
    assert.match(signedOut, /Sign in with ChatGPT/)
    assert.doesNotMatch(signedOut, /Install Codex|Link Codex/)
  }
  assert.match(render({ codexStatus: 'missing' }, 'install_codex'), /disabled="".*Installing Codex/)
  assert.match(render({ codexStatus: 'signedOut' }, 'login'), /disabled="".*Signing in/)
  assert.match(render({ codexStatus: 'error' }), /Retry Codex/)
  assert.match(
    render({ codexStatus: 'connected', connected: true, codexChatGPT: true }),
    /ChatGPT Connected/,
  )
  for (const provider of [
    { connected: true, label: 'Custom CLI' },
    { connected: true, label: 'API provider', apiId: 'saved' },
  ]) {
    const active = render(provider)
    assert.ok(active.includes(provider.label))
    assert.doesNotMatch(active, /Install Codex|ChatGPT/)
  }
})
