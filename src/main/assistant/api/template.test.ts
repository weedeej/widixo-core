import assert from 'node:assert/strict'
import test from 'node:test'
import { candid } from '../../../shared/direction'
import { editorTools, executeEditorTool, templateTools, tool } from '../../../shared/editor-tools'
import { ProductionSession } from '../../../shared/production-session'
import { Store } from '../../../shared/store'
import { assistApi, CloudGuidance, type ApiOptions } from './assistant'
import { availableTools } from './assistant-tools'

const compositionTools = {
  ...templateTools,
  render_composition: tool('Render on the host'),
  run_script: tool('Execute a script'),
}

test('host tracking allows local fallback without sharing and stays out of Web and extraction', () => {
  const host = { track_object: tool('Track a subject') }
  const offers = (vision: boolean, video: boolean, extract: boolean, desktop: boolean) =>
    availableTools(vision, extract, false, false, video, false, desktop ? host : undefined).some(
      (entry) => entry.function.name === 'track_object',
    )
  assert.ok(offers(true, false, false, true))
  assert.ok(offers(false, true, false, true))
  assert.ok(!offers(true, true, false, false))
  assert.ok(offers(false, false, false, true))
  assert.ok(!offers(true, true, true, true))
})

test('the host can opt in to template tools without exposing scripts or changing read-only extraction', () => {
  const names = (extract: boolean, host: boolean) =>
    availableTools(false, extract, false, false, false, false, host ? compositionTools : undefined).map(
      (entry) => entry.function.name,
    )
  const editable = names(false, true)
  assert.equal(editable.filter((name) => name === 'save_template').length, 1)
  assert.ok(!editable.includes('run_script'))
  for (const action of ['draft_graphics', 'render_composition', 'update_template']) {
    assert.ok(editable.includes(action))
    assert.ok(!names(true, true).includes(action))
    assert.ok(!names(false, false).includes(action))
  }
})

function workspace() {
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

for (const stop of [false, true]) {
  test(
    'API template save ' + (stop ? 'stops without saving' : 'asks for missing decisions only'),
    async () => {
      const store = workspace()
      store.commit({
        ...store.project.timeline,
        direction: { ...candid.direction, sound: '', ending: '' },
      })
      const guidance = new CloudGuidance(store)
      const controller = new AbortController()
      let asked = false
      let called = false
      const run = assistApi({
        store,
        guidance,
        args: { prompt: 'Save a template named Travel. End on a closeup.' },
        signal: controller.signal,
        vision: false,
        async acceptStory() {
          assert.fail()
        },
        emit(event) {
          if (event.type !== 'progress' || !event.value?.brief) return
          const { id, questions, template } = event.value.brief
          asked = true
          assert.ok(template)
          assert.deepEqual(questions, [{ question: 'Sound design', choices: [] }])
          assert.throws(() => guidance.answer({ id, answers: [' '] }))
          if (stop) controller.abort()
          else guidance.answer({ id, answers: ['Keep ambience.'] })
        },
        createTools() {
          const production = new ProductionSession(store)
          return {
            production,
            allowSheets: false,
            startAgent() {},
            media() {
              throw new Error('No media')
            },
            async frames() {
              throw new Error('No media')
            },
            async execute(command, signal) {
              const args = editorTools.save_template.schema.parse(command.args) as Record<string, unknown>
              const result = await executeEditorTool(
                { store, production, extractOnly: false, media: this.media },
                command,
                args,
                signal,
              )
              assert.ok(result)
              return result
            },
          }
        },
        async complete() {
          const args = { name: 'Travel', direction: { ending: 'End on a closeup.' } }
          const message = called
            ? { content: 'Done' }
            : {
                tool_calls: [
                  {
                    type: 'function',
                    id: 'save',
                    function: { name: 'save_template', arguments: JSON.stringify(args) },
                  },
                ],
              }
          called = true
          return { choices: [{ message }] }
        },
      })
      if (stop) {
        await assert.rejects(run, { name: 'AbortError' })
        assert.deepEqual(store.directions, [candid])
      } else {
        await run
        assert.equal(store.directions[0].name, 'Travel')
        assert.deepEqual(store.directions[0].direction, {
          ...candid.direction,
          ending: 'End on a closeup.',
          sound: 'Keep ambience.',
        })
      }
      assert.ok(asked)
    },
  )
}

test('a text-only provider can draft a selected template from a prompt with no media', async (t) => {
  const store = workspace()
  const selection = { templateId: candid.id, version: candid.version, mediaIds: [] }
  const icons = { name: '@example/icons', version: '1.2.3', enabled: true }
  const args = {
    prompt: 'Use my template to announce our launch. Consider @"@example/icons".',
    selection,
    references: [{ kind: 'library', id: icons.name, label: icons.name }],
  }
  const title = { text: 'Now live', role: 'Reveal', reason: 'Announce the launch.', duration: 2 }
  const options: ApiOptions = {
    store,
    args,
    signal: t.signal,
    vision: false,
    compositionTools,
    libraries: [icons, { name: 'disabled-library', version: '1.0.0', enabled: false }],
    emit() {},
    async acceptStory() {
      assert.fail('A new draft needs approval.')
    },
    createTools(selection) {
      const production = new ProductionSession(store, selection)
      return {
        production,
        allowSheets: false,
        startAgent() {},
        media() {
          throw new Error('No media selected')
        },
        async frames() {
          throw new Error('No frames available')
        },
        async execute(command, signal) {
          if (command.tool === 'review_storyboard') {
            const draft = store.requireStory()
            return { data: { revision: draft.revision } }
          }
          const result = await executeEditorTool(
            { store, production, extractOnly: false, media: this.media },
            command,
            command.args,
            signal,
          )
          assert.ok(result)
          return result
        },
      }
    },
    async complete(body) {
      const messages = JSON.stringify(body.messages)
      assert.match(messages, /@example\/icons/)
      assert.match(messages, /1\.2\.3/)
      assert.doesNotMatch(messages, /disabled-library/)
      const message = store.story
        ? { content: 'Your draft is ready for review.' }
        : {
            tool_calls: [
              {
                type: 'function',
                id: 'graphics',
                function: {
                  name: 'draft_graphics',
                  arguments: JSON.stringify({ story: 'Launch announcement.', titles: [title] }),
                },
              },
            ],
          }
      return { choices: [{ message }] }
    },
  }
  await assert.rejects(assistApi({ ...options, libraries: [] }), /unavailable/)
  await assert.rejects(assistApi({ ...options, libraries: undefined, compositionTools: undefined }))
  await assistApi(options)
  const draft = store.requireStory()
  assert.deepEqual(draft.selection, selection)
  assert.deepEqual(draft.timeline.direction, candid.direction)
  assert.equal(draft.timeline.clips[0].text, title.text)
  assert.equal(store.project.timeline.clips.length, 0)
  assert.equal(store.project.media.length, 0)
})
