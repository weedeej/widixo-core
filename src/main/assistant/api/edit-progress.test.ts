import assert from 'node:assert/strict'
import test from 'node:test'
import { candid } from '../../../shared/direction'
import { executeEditorTool, templateTools } from '../../../shared/editor-tools'
import { httpMessages } from '../../../shared/http-request'
import { SourceContext } from '../../../shared/perception/context'
import { ProductionSession } from '../../../shared/production-session'
import { Store } from '../../../shared/store'
import { assistApi, type ApiOptions } from './assistant'

function openProject() {
  const files = new Map<string, string>()
  return () =>
    new Store('local', {
      join: (_, file) => file,
      exists: (file) => files.has(file),
      mkdir() {},
      read: (file) => JSON.parse(files.get(file)!),
      write: (file, value) => files.set(file, JSON.stringify(value)),
    })
}

function action(name: string, args: object = {}) {
  return {
    type: 'function',
    id: crypto.randomUUID(),
    function: { name, arguments: JSON.stringify(args) },
  }
}
const tools = (...tool_calls: ReturnType<typeof action>[]) => ({
  choices: [{ message: { tool_calls } }],
})
const done = { choices: [{ message: { content: 'Resumed.' } }] }

function edit(
  store: Store,
  signal: AbortSignal,
  complete: ApiOptions['complete'],
  args: ApiOptions['args'],
) {
  return assistApi({
    store,
    signal,
    complete,
    args,
    vision: true,
    httpRequests: true,
    compositionTools: templateTools,
    libraries: [],
    emit() {},
    async acceptStory() {
      assert.fail('An interruption does not grant approval.')
    },
    createTools(selection) {
      const production = new ProductionSession(store, selection)
      const context = new SourceContext(store, () => production.pool, {
        batchSize: 1,
        audioTools: '',
        async sourceKey(media) {
          return media.id
        },
        async surveySheets() {
          throw new Error('No survey requested')
        },
        async inspectFrames() {
          return ['data:image/jpeg;base64,AAAA']
        },
      })
      return {
        production,
        context,
        allowSheets: true,
        startAgent() {},
        media(id) {
          return store.project.media.find((m) => m.id === id)!
        },
        async frames() {
          return []
        },
        async execute(command, running) {
          if (command.tool === 'http_request') throw new Error(httpMessages.uncertain)
          const result = await executeEditorTool(
            { store, production, context, extractOnly: false, media: this.media },
            command,
            command.args,
            running,
          )
          assert.ok(result)
          return result
        },
      }
    },
  })
}

test('a stopped API edit resumes after reopening with completed changes and the HTTP warning intact', async (t) => {
  const open = openProject()
  const store = open()
  const stop = new AbortController()
  const changes = tools(
    action('checkpoint', { name: 'Before the credits' }),
    action('add_title', { text: 'Credits', duration: 8 }),
    action('http_request', {
      url: 'https://example.test/private',
      method: 'POST',
      body: 'private body',
    }),
  )
  let requests = 0
  await assert.rejects(
    edit(
      store,
      stop.signal,
      async () => {
        if (++requests > 1) stop.abort()
        return changes
      },
      { prompt: 'Keep the original sound and add credits.' },
    ),
    { name: 'AbortError' },
  )
  assert.equal(requests, 2)
  const resumed = open()
  assert.equal(resumed.project.timeline.clips.length, 1)
  assert.equal(resumed.snapshot.checkpoints.length, 1)
  await edit(
    resumed,
    t.signal,
    async ({ messages }) => {
      const prior = JSON.stringify(messages)
      assert.match(prior, /Keep the original sound/)
      assert.match(prior, /Saved a checkpoint/)
      assert.match(prior, /timeline now has 1 clip \(8 s\)/)
      assert.match(prior, /still needs validation/)
      assert.match(prior, /may have reached the server/i)
      assert.doesNotMatch(prior, /example.test|private body/)
      return done
    },
    { prompt: 'Continue.' },
  )
  assert.equal(resumed.project.timeline.clips.length, 1)
  resumed.clearChat()
  assert.deepEqual(open().beginTurn('Start over.'), [])
})

test('a draft awaiting review stays distinct from the live cut and a new template', async (t) => {
  const open = openProject()
  const selection = { templateId: candid.id, version: candid.version, mediaIds: [] }
  const store = open()
  store.configure({ apiEditLimits: { rounds: 1 } })
  await assert.rejects(
    edit(
      store,
      t.signal,
      async () =>
        tools(
          action('draft_graphics', {
            story: 'First chapter',
            titles: [
              { text: 'Introduction', duration: 4, role: 'Opening', reason: 'Start the chapter.' },
            ],
          }),
        ),
      { prompt: 'Prepare an intro.', selection },
    ),
    /round limit/,
  )
  const resumed = open()
  assert.equal(resumed.project.timeline.clips.length, 0)
  const notes = JSON.stringify(resumed.beginTurn('Continue.', undefined, 'revision'))
  assert.match(notes, /draft has 1 clip \(4 s\)/)
  assert.match(notes, /still needs review/)
  assert.doesNotMatch(notes, /timeline now has/)
  assert.doesNotMatch(
    JSON.stringify(open().beginTurn('Another film.', undefined, 'template')),
    /Edit paused/,
  )
})

test('a pause distinguishes received samples and saved observations from pending frames', async (t) => {
  const store = openProject()()
  const mediaId = crypto.randomUUID()
  store.putMedia([
    {
      id: mediaId,
      kind: 'video',
      name: 'Footage',
      duration: 48,
      path: 'C:/private/video.mp4',
      width: 640,
      height: 360,
      fps: 30,
      hasAudio: false,
    },
  ])
  const inspect = (sourceIn: number) =>
    action('inspect_ranges', { ranges: [{ mediaId, sourceIn, duration: 2 }] })
  const responses = [
    tools(inspect(8)),
    tools(
      action('record_context', {
        moments: [{ mediaId, time: 9, event: 'Arrival', observation: 'Door opens.' }],
      }),
      inspect(19),
    ),
  ]
  store.configure({ apiEditLimits: { rounds: responses.length } })
  await assert.rejects(
    edit(store, t.signal, async () => responses.shift(), { prompt: 'Select the arrival.' }),
    /round limit/,
  )
  const notes = JSON.stringify(store.beginTurn('Continue.'))
  assert.match(notes, /interval sampled from 8 s/)
  assert.match(notes, /saved observation at 9 s/)
  assert.doesNotMatch(notes, /19 s|private|base64|Door opens/)
})
