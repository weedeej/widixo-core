import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement, type ContextType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { detectCapabilities } from '../shared/capabilities'

test('the composer marks known limitations and shows the recommendation only on the first opening', async (t) => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { widixo: {} } })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
  })
  const { EditorContext } = await import('./editor')
  const { ComposerModelButton, ModelWarning } = await import('./ModelWarning')
  const capabilities = {
    image: detectCapabilities({ model: 'image', metadata: { input_modalities: ['image', 'text'] } }),
    video: detectCapabilities({
      model: 'video',
      metadata: { input_modalities: ['audio', 'video', 'image', 'text'] },
    }),
    unknown: detectCapabilities({ model: 'unknown' }),
  }
  function render(model: string, seen = false, connected = true) {
    type Editor = ContextType<typeof EditorContext>
    const context: Partial<Editor> = {
      provider: {
        label: 'Test provider',
        defaultModel: 'image',
        models: Object.keys(capabilities),
        connected,
        capabilities,
      },
      settings: { model, linked: connected, tourDone: true },
      modelWarningSeen: seen,
    }
    return renderToStaticMarkup(
      createElement(
        EditorContext.Provider,
        { value: context as Editor },
        createElement(ComposerModelButton, { label: 'Model', disabled: false, onClick: () => {} }),
        createElement(ModelWarning, { model }),
      ),
    )
  }
  const first = render('')
  assert.match(first, /model-warning-icon/)
  assert.match(first, /role="alert".*analyze audio and video directly/)
  assert.match(first, /aria-label="Dismiss model recommendation"/)
  assert.match(render('image', true), /model-warning-icon/)
  assert.doesNotMatch(render('image', true), /role="alert"/)
  for (const id of ['video', 'unknown', 'unlisted']) assert.doesNotMatch(render(id), /model-warning/)
  assert.doesNotMatch(render('image', false, false), /model-warning/)
})
