import assert from 'node:assert/strict'
import test from 'node:test'
import { MediaReplacement, MediaSignInRequired } from './media-replacement'

test('Stop closes the link request and late answers cannot affect the next edit', async () => {
  const links = new MediaReplacement()
  const stop = new AbortController()
  const url = 'https://media.example/public'
  const request = (signal: AbortSignal, onInput: (id: string) => void) =>
    links.run(
      'private',
      async (value) => {
        if (value === 'private') throw new MediaSignInRequired()
        return value
      },
      signal,
      (event) => {
        if (event.type === 'progress' && event.value?.mediaLink) onInput(event.value.mediaLink.id)
      },
    )
  let old = ''
  await assert.rejects(
    request(stop.signal, (id) => {
      old = id
      stop.abort()
    }),
    { name: 'AbortError' },
  )
  assert.ok(old)
  assert.equal(
    await request(new AbortController().signal, (id) => {
      assert.throws(() => links.answer({ id: old, url }), /closed/)
      assert.throws(
        () => links.answer({ id, url: 'https://user:pass@media.example/' }),
        /without credentials/,
      )
      links.answer({ id, url })
      assert.throws(() => links.answer({ id, url }), /closed/)
    }),
    url,
  )
})

test('ordinary network failures propagate without a replacement prompt', async (t) => {
  const error = new Error('offline')
  await assert.rejects(
    new MediaReplacement().run(
      'original',
      async () => {
        throw error
      },
      t.signal,
      () => assert.fail(),
    ),
    error,
  )
})
