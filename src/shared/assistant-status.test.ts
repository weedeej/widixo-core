import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AssistantNotifications } from './assistant-status'

function setup() {
  const messages: (string | null)[] = []
  const notifications = new AssistantNotifications(({ value }) => {
    messages.push(value && value.status + ': ' + value.project)
  })
  return { notifications, messages, controller: new AbortController() }
}

test('one project notification per transition across questions, approvals and completion', async () => {
  const { notifications, messages, controller } = setup()
  const progress = { type: 'progress', value: { label: 'Editing' } } as const
  notifications.observe(progress)
  await notifications.run('Project X', controller.signal, async () => {
    notifications.observe(progress)
    notifications.observe({
      type: 'progress',
      value: { label: 'Waiting', brief: { id: 'brief', questions: [] } },
    })
    notifications.observe(progress)
    notifications.observe({
      type: 'host_approval',
      value: { id: 'approval', title: 'Review', detail: 'Private action' },
    })
    notifications.observe(progress)
    notifications.observe({ type: 'host_approval', value: null })
    notifications.observe(progress)
  })
  assert.deepEqual(messages, [
    'Working: Project X',
    'Input: Project X',
    'Working: Project X',
    'Input: Project X',
    'Working: Project X',
    'Done: Project X',
  ])
})

test('failed and cancelled turns dismiss the current notification without reporting success', async () => {
  const { notifications, messages, controller } = setup()
  await assert.rejects(notifications.run('A', controller.signal, async () => {
    throw new Error('Failed')
  }), /Failed/)
  await notifications.run('B', controller.signal, async () => controller.abort())
  assert.deepEqual(messages, ['Working: A', null, 'Working: B', null])
})
