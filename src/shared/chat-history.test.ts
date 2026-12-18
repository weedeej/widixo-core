import assert from 'node:assert/strict'
import test from 'node:test'
import { Store } from './store'

function startChat() {
  return new Store('test', {
    join: (root, file) => root + '/' + file,
    exists: () => false,
    mkdir() {},
    read() {
      throw new Error('No saved project')
    },
    write() {},
  })
}

test('pages count user and assistant messages while preserving every intervening action in order', () => {
  const chat = startChat()
  const { id } = chat.project
  for (let i = 0; i < 103; i++) {
    chat.log({ role: i % 2 ? 'assistant' : 'user', text: 'Message ' + i })
    if (i === 52 || i === 102) {
      for (let j = 0; j < 120; j++) chat.log({ role: 'tool', text: 'add keyframe', detail: String(j) })
      chat.log({ role: 'error', text: 'Retrying' })
      chat.setCompacting(false, true)
    }
  }
  const latest = chat.snapshot
  assert.equal(latest.messages[0].text, 'Message 53')
  const previous = chat.olderMessages(id, latest.messageOffset)
  assert.equal(previous.messages[0].text, 'Message 3')
  assert.equal(previous.messageOffset + previous.messages.length, latest.messageOffset)
  const oldest = chat.olderMessages(id, previous.messageOffset)
  assert.equal(oldest.messageOffset, 0)
  assert.deepEqual([...oldest.messages, ...previous.messages, ...latest.messages], chat.messages)
  assert.throws(() => chat.olderMessages(id, -1), /conversation/)
  assert.throws(() => chat.olderMessages('other', previous.messageOffset), /project/i)
})

test('a leading run of actions and status rows never gets a page of its own', () => {
  const chat = startChat()
  for (let i = 0; i < 60; i++) chat.log({ role: 'tool', text: 'add keyframe' })
  chat.log({ role: 'assistant', text: ' ' })
  chat.setCompacting(false, true)
  chat.log({ role: 'error', text: 'Offline' })
  assert.equal(chat.snapshot.messageOffset, 0)
  assert.deepEqual(chat.snapshot.messages, chat.messages)
  for (let i = 0; i < 50; i++) chat.log({ role: 'user', text: 'Request ' + i })
  assert.equal(chat.snapshot.messageOffset, 0)
  chat.log({ role: 'assistant', text: 'Done' })
  const { messageOffset, messages } = chat.snapshot
  assert.equal(messages[0].text, 'Request 1')
  const first = chat.olderMessages(chat.project.id, messageOffset)
  assert.equal(first.messageOffset, 0)
  assert.equal(first.messages.at(-1)?.text, 'Request 0')
  assert.deepEqual([...first.messages, ...messages], chat.messages)
})

test('live agent activity starts at the correct raw position when the conversation page advances', async () => {
  const chat = startChat()
  chat.log({ role: 'user', text: 'Old request' })
  for (let i = 0; i < 60; i++) chat.log({ role: 'tool', text: 'add keyframe' })
  for (let i = 0; i < 49; i++) chat.log({ role: 'assistant', text: 'Update ' + i })
  await chat.withAgent('project', async () => {
    chat.log({ role: 'tool', text: 'inspect ranges' })
    assert.equal(chat.snapshot.messageOffset, 0)
    chat.log({ role: 'assistant', text: 'Current reply' })
    const page = chat.snapshot
    assert.equal(page.messages[0].text, 'Update 0')
    assert.deepEqual(
      page.messages.slice(page.agent?.activityStart).map((m) => m.text),
      ['inspect ranges', 'Current reply'],
    )
    assert.deepEqual(page.agent, chat.agent)
  })
})
