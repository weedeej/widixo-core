import assert from 'node:assert/strict'
import test from 'node:test'
import type { Progress } from '../../../shared/bridge'
import { detectCapabilities } from '../../../shared/capabilities'
import { candid } from '../../../shared/direction'
import { executeEditorTool, templateTools } from '../../../shared/editor-tools'
import { durationOf } from '../../../shared/model'
import { ProductionSession } from '../../../shared/production-session'
import { Store } from '../../../shared/store'
import { assistApi, CloudGuidance, type ApiOptions } from './assistant'
import type { ApiTools } from './catalog'

function call(name: string, args: object = {}) {
  return {
    id: crypto.randomUUID(),
    type: 'function',
    function: { name, arguments: JSON.stringify(args) },
  }
}
const batch = (...tool_calls: ReturnType<typeof call>[]) => ({ tool_calls })
const done = { content: 'The edit is ready.' }
const title = (text: string) => call('add_title', { text, duration: 6 })

function fixture(
  signal: AbortSignal,
  respond: (messages: { role: string; content: unknown }[]) => unknown,
  execute?: ApiTools['execute'],
) {
  const store = new Store('test', {
    join: (root, file) => root + '/' + file,
    exists: () => false,
    mkdir() {},
    read() {
      throw new Error('No saved project')
    },
    write() {},
  })
  const progress: Progress[] = []
  const guidance = new CloudGuidance(store)
  const options: ApiOptions = {
    store,
    args: { prompt: 'Prepare the full edit.' },
    signal,
    guidance,
    vision: true,
    emit(event) {
      if (event.type === 'progress' && event.value) progress.push(event.value)
    },
    async acceptStory() {
      assert.fail('The draft was not approved')
    },
    createTools() {
      const production = new ProductionSession(store)
      return {
        production,
        allowSheets: true,
        startAgent() {},
        media() {
          throw new Error('No media')
        },
        async frames() {
          return []
        },
        async execute(command, signal, report) {
          if (execute) return execute(command, signal, report)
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
    async complete({ messages }) {
      return {
        choices: [{ message: respond(messages as Parameters<typeof respond>[0]) }],
        usage: { prompt_tokens: 12, completion_tokens: 4, prompt_tokens_details: { cached_tokens: 6 } },
      }
    },
  }
  return { options, progress, store, guidance }
}

test('all selected skills reach the provider on send and mid-edit correction', async (t) => {
  const { options, store } = fixture(t.signal, () => done)
  const references = Array.from({ length: 201 }, (_, i) => ({ kind: 'skill', id: 'skill-' + i }))
  const guidance = new CloudGuidance(store, (prompt, refs) =>
    refs?.map(({ id }) => ({ name: id, content: prompt + '/' + id + '.' })),
  )
  const delivered: string[] = []
  await assistApi({
    ...options,
    guidance,
    args: { prompt: 'Start', references },
    async complete({ messages }) {
      const sent = JSON.stringify(messages)
      const prompt = delivered.length ? 'Update' : 'Start'
      for (const { id } of references) assert.ok(sent.includes(prompt + '/' + id + '.'))
      delivered.push(prompt)
      if (prompt === 'Start') {
        guidance.steer({
          id: guidance.steerId,
          requestId: crypto.randomUUID(),
          prompt: 'Update',
          references,
        })
      }
      return { choices: [{ message: done }] }
    },
  })
  assert.deepEqual(delivered, ['Start', 'Update'])
})

test('long requests and live corrections reach the provider once per update ID', async (t) => {
  const prompt = 'a'.repeat(16001)
  const { options, guidance } = fixture(t.signal, () => done)
  const updates = Array.from({ length: 21 }, (_, i) => ({
    id: guidance.steerId,
    requestId: crypto.randomUUID(),
    prompt: i === 20 ? 'b'.repeat(16001) : 'Correction ' + i,
  }))
  let sent = false
  let corrections: string[] = []
  await assistApi({
    ...options,
    args: { prompt },
    async complete({ messages }) {
      if (!sent) {
        assert.ok(JSON.stringify(messages).includes(prompt))
        for (const update of updates) guidance.steer(update)
        guidance.steer(updates[0])
        sent = true
      } else {
        corrections = (messages as { role: string; content: string }[])
          .filter((message) => message.role === 'user')
          .slice(1)
          .map((message) => JSON.parse(message.content).correction)
      }
      return { choices: [{ message: done }] }
    },
  })
  assert.deepEqual(
    corrections,
    updates.map((update) => update.prompt),
  )
})

test('creative briefs retain extra choices and long answers across five questions', async (t) => {
  const { guidance, options, progress } = fixture(t.signal, () => done)
  const questions = Array.from({ length: 5 }, (_, i) => ({
    question: 'Question ' + i,
    choices: ['One', 'Two', 'Three', 'Four', 'Five'],
  }))
  await assert.rejects(guidance.ask({ questions: questions.slice(1) }, t.signal, options.emit))
  const result = guidance.ask({ questions }, t.signal, options.emit)
  const brief = progress[0]?.brief
  assert.ok(brief)
  assert.deepEqual(brief.questions, questions)
  const answer = 'a'.repeat(801)
  assert.throws(() => guidance.answer({ id: brief.id, answers: [answer] }))
  guidance.answer({ id: brief.id, answers: [answer, '', '', '', ''] })
  assert.equal(await result, 'Question 0\n' + answer)
})

function offered(tools: unknown) {
  return (tools as { function: { name: string } }[]).map((item) => item.function.name)
}

test('a greeting can be answered immediately without editing schemas or a library inventory', async (t) => {
  const { options, store } = fixture(t.signal, () => done)
  const requests: Record<string, unknown>[] = []
  await assistApi({
    ...options,
    args: { prompt: 'hello' },
    compositionTools: templateTools,
    libraries: [{ name: '@local/icons', version: '1.2.3', enabled: true }],
    httpRequests: true,
    async complete(body) {
      requests.push(body)
      return { choices: [{ message: { content: 'Hi!' } }] }
    },
  })
  assert.equal(requests.length, 1)
  assert.deepEqual(offered(requests[0].tools), ['find_tools'])
  assert.doesNotMatch(JSON.stringify(requests), /@local|draft_graphics|http_request|add_title/)
  assert.equal(store.messages.at(-1)?.text, 'Hi!')
})

test('a track edit discovered mid-turn receives the original rows and can add an overlapping title', async (t) => {
  const { options, store } = fixture(t.signal, () => done)
  let round = 0
  await assistApi({
    ...options,
    args: { prompt: '加上重疊的字幕' },
    async complete({ messages, tools }) {
      const [system, context] = messages as { content: string }[]
      if (++round === 1) {
        assert.doesNotMatch(system.content, /trackId/)
        assert.doesNotMatch(context.content, /"tracks"/)
        return { choices: [{ message: batch(call('find_tools', { query: 'add_title' })) }] }
      }
      assert.ok(offered(tools).includes('add_title'))
      assert.match(system.content, /trackId/)
      assert.match(context.content, /"tracks"/)
      if (round === 2)
        return {
          choices: [
            {
              message: batch(
                title('Base'),
                call('add_title', { text: 'Translation', start: 0, newTrack: true }),
              ),
            },
          ],
        }
      return { choices: [{ message: done }] }
    },
  })
  const [base, translation] = store.project.timeline.clips
  assert.equal(translation.start, base.start)
  assert.ok(translation.trackId)
  assert.notEqual(translation.trackId, base.track)
})

test('a provider can discover an action by name, use its native schema and start the next turn fresh', async (t) => {
  const { options, store } = fixture(t.signal, () => done)
  let round = 0
  await assistApi({
    ...options,
    args: { prompt: '幫我加上開場字幕' },
    async complete({ tools, messages }) {
      round++
      const names = offered(tools)
      const reply = () => JSON.stringify((messages as unknown[]).at(-1))
      if (round === 1) return { choices: [{ message: batch(call('find_tools', { query: 'index' })) }] }
      if (round === 2) {
        assert.match(reply(), /add_title/)
        assert.doesNotMatch(reply(), /http_request|run_script|render_composition|parameters/)
        return { choices: [{ message: batch(call('find_tools', { query: 'add_title' })) }] }
      }
      assert.ok(names.includes('add_title'))
      assert.ok(!names.includes('clear_timeline'))
      assert.match(JSON.stringify(tools), /duration/)
      if (round === 3) return { choices: [{ message: batch(title('Opening')) }] }
      assert.equal(round, 4)
      return { choices: [{ message: done }] }
    },
  })
  assert.equal(store.project.timeline.clips[0].text, 'Opening')
  assert.equal(store.snapshot.usage.lastTurn?.toolCalls, 3)
  await assistApi({
    ...options,
    guidance: new CloudGuidance(store),
    args: { prompt: 'Thanks!' },
    async complete({ tools }) {
      assert.deepEqual(offered(tools), ['find_tools'])
      return { choices: [{ message: done }] }
    },
  })
})

test('clear requests and live corrections receive matching schemas without separate lookups', async (t) => {
  const { options, store, guidance } = fixture(t.signal, () => done)
  let requests = 0
  await assistApi({
    ...options,
    args: { prompt: 'Add a title' },
    async complete({ tools }) {
      const names = offered(tools)
      if (++requests === 1) {
        assert.ok(names.includes('add_title'))
        assert.ok(!names.includes('rename_project'))
        guidance.steer({
          id: guidance.steerId,
          requestId: crypto.randomUUID(),
          prompt: 'Rename the project to Arrival',
        })
        return { choices: [{ message: batch(title('Superseded')) }] }
      }
      assert.ok(names.includes('rename_project'))
      if (requests === 2)
        return { choices: [{ message: batch(call('rename_project', { name: 'Arrival' })) }] }
      return { choices: [{ message: done }] }
    },
  })
  assert.equal(store.project.name, 'Arrival')
  assert.equal(store.project.timeline.clips.length, 0)
  assert.equal(store.snapshot.usage.lastTurn?.toolCalls, 1)
})

test('discovery respects disabled capabilities, refuses unavailable calls and stops on provider rejection', async (t) => {
  const { options, store } = fixture(t.signal, () => done)
  const model = 'text'
  const caps = detectCapabilities({ model, metadata: { input_modalities: ['text'] } })
  const provider = {
    connected: true,
    label: 'Text',
    models: [model],
    activeModel: model,
    capabilities: { [model]: caps },
  }
  let round = 0
  await assistApi({
    ...options,
    args: { prompt: 'hello' },
    analysis: {
      connection: { provider, vision: false, audio: false, connectionId: crypto.randomUUID() },
      update() {},
      async post() {
        assert.fail('No media request permitted')
      },
      async open() {
        assert.fail('No media sample permitted')
      },
    },
    async complete({ tools, messages }) {
      round++
      const reply = () => JSON.stringify((messages as unknown[]).at(-1))
      if (round === 1) return { choices: [{ message: batch(call('find_tools', { query: 'index' })) }] }
      if (round === 2) {
        assert.doesNotMatch(
          reply(),
          /inspect_frames|inspect_ranges|inspect_audio|http_request|apply_storyboard/,
        )
        return { choices: [{ message: batch(call('inspect_frames')) }] }
      }
      if (round === 3) {
        assert.match(reply(), /unavailable/)
        return { unsupported: 'toolCalling', provider }
      }
      assert.deepEqual(tools, [])
      return { choices: [{ message: done }] }
    },
  })
  assert.equal(round, 4)
  assert.equal(store.project.timeline.clips.length, 0)
})

test('one edit finishes five minutes of titles across both former caps and reports live usage', async (t) => {
  let section = 0
  const { options, progress, store } = fixture(t.signal, () => {
    if (section === 25) return done
    section++
    return batch(title('Opening ' + section), title('Closing ' + section), call('validate_timeline'))
  })
  await assistApi(options)
  assert.equal(store.messages.at(-1)?.text, done.content)
  assert.equal(durationOf(store.project.timeline), 300)
  assert.equal(store.project.timeline.clips.length, 50)
  assert.ok(progress.some(({ apiUsage }) => apiUsage?.rounds === 21 && apiUsage.toolCalls === 60))
  const usage = { input: 312, cached: 156, output: 104, toolCalls: 75 }
  assert.deepEqual(progress.at(-1)?.apiUsage, { ...usage, rounds: 26 })
  assert.deepEqual(store.snapshot.usage.lastTurn, usage)
})

test('optional limits stop at round or batch boundaries without reverting a completed edit', async (t) => {
  const { options, store } = fixture(t.signal, () => batch(title('A'), title('B')))
  store.configure({ apiEditLimits: { rounds: 1 } })
  await assert.rejects(assistApi(options), /your round limit/)
  assert.equal(store.project.timeline.clips.length, 2)
  await assert.rejects(assistApi({ ...options, editLimits: { actions: 3 } }), /your action limit/)
  assert.equal(store.project.timeline.clips.length, 4)
  assert.equal(store.snapshot.usage.lastTurn?.toolCalls, 2)
})

test('the action limit also protects the automatic review of an unfinished rough cut', async (t) => {
  const { store, options } = fixture(t.signal, () =>
    store.story
      ? done
      : batch(
          call('draft_graphics', {
            story: 'Opening',
            templateId: candid.id,
            titles: [{ text: 'Launch', role: 'Reveal', reason: 'Announce the launch.', duration: 3 }],
          }),
        ),
  )
  await assert.rejects(
    assistApi({ ...options, compositionTools: templateTools, editLimits: { actions: 1 } }),
    /your action limit/,
  )
  assert.equal(store.requireStory().timeline.clips.length, 1)
  assert.equal(store.story?.review, undefined)
  assert.equal(store.snapshot.usage.lastTurn?.toolCalls, 1)
})

test('identical surveys with new samples progress and repeated evidence pauses', async (t) => {
  let sample = 0
  const { options, store } = fixture(
    t.signal,
    () => {
      assert.ok(sample < 15, 'Repeated evidence did not stop the edit')
      return batch(call('survey_sources'))
    },
    async () => {
      sample++
      return { data: { remaining: 0 }, images: ['data:image/jpeg;base64,AAA' + Math.min(8, sample)] }
    },
  )
  await assert.rejects(assistApi(options), /no progress/)
  assert.ok((store.snapshot.usage.lastTurn?.toolCalls ?? 0) > 8)
})

test('alternating unchanged calls stop even when the provider regenerates call IDs', async (t) => {
  let turn = 0
  const { options } = fixture(t.signal, () => {
    assert.ok(++turn < 10, 'The tool cycle should have stopped')
    return batch(call(turn % 2 ? 'get_timeline' : 'validate_timeline'))
  })
  await assert.rejects(assistApi(options), /no progress/)
})

test('recreating the same draft with new shot IDs and revisions is not progress', async (t) => {
  let attempts = 0
  const { options, store } = fixture(t.signal, () => {
    assert.ok(++attempts < 10, 'Equivalent rough cuts should not replace each other forever')
    return batch(
      call('draft_graphics', {
        templateId: candid.id,
        story: 'Opening',
        titles: [{ text: 'Launch', role: 'Reveal', reason: 'Announce the launch.', duration: 3 }],
      }),
      call('get_timeline'),
    )
  })
  await assert.rejects(assistApi({ ...options, compositionTools: templateTools }), /no progress/)
  assert.equal(store.requireStory().timeline.clips.length, 1)
  assert.equal(store.project.timeline.clips.length, 0)
})

test('cycling between two previous edits pauses instead of treating each undo as a new cut', async (t) => {
  let turn = 0
  const { options, store } = fixture(t.signal, () => {
    assert.ok(++turn < 10)
    return turn === 1 ? batch(title('Opening')) : batch(call(turn % 2 ? 'redo' : 'undo'))
  })
  await assert.rejects(assistApi(options), /no progress/)
  assert.ok(store.snapshot.canUndo || store.snapshot.canRedo)
})

test('recreating and removing the same title pauses even as its clip ID changes', async (t) => {
  let turns = 0
  const { options, store } = fixture(t.signal, () => {
    assert.ok(++turns < 10, 'Changing clip handles should not prolong the cycle')
    const clip = store.project.timeline.clips[0]
    return batch(clip ? call('remove_clip', { clipId: clip.id }) : title('Opening'))
  })
  await assert.rejects(assistApi(options), /no progress/)
  assert.ok(!store.messages.some((m) => m.role === 'error'))
})

test('identical title commands can advance the cut by appending at different times', async (t) => {
  const { options, store } = fixture(t.signal, () =>
    store.project.timeline.clips.length === 5 ? done : batch(title('Refrain')),
  )
  await assistApi(options)
  assert.deepEqual(
    store.project.timeline.clips.map((clip) => clip.start),
    [0, 6, 12, 18, 24],
  )
})

test('duplicate checkpoints and their generated history entries cannot prolong a stalled edit', async (t) => {
  let turns = 0
  const { options, store } = fixture(t.signal, () => {
    assert.ok(++turns < 10, 'Re-saving a named checkpoint should not keep an unchanged cut active')
    return batch(call('checkpoint', { name: 'Opening' }), call('get_timeline'))
  })
  await assert.rejects(assistApi(options), /no progress/)
  assert.ok(store.snapshot.checkpoints.some((c) => c.name === 'Opening'))
})

test('varying invalid arguments without resolving an error pauses the edit', async (t) => {
  let attempt = 0
  const { options } = fixture(t.signal, () => {
    assert.ok(++attempt < 10)
    return batch(call('inspect_media', { mediaId: 'missing-' + attempt }))
  })
  await assert.rejects(assistApi(options), /no progress/)
})

test('the provider can respond to a stall, continue editing and recheck a changed cut', async (t) => {
  let recovered = false
  const { options, store } = fixture(t.signal, (messages) => {
    const warned = JSON.stringify(messages).includes('repeated actions with no new results')
    if (recovered) {
      assert.equal(warned, false)
      return done
    }
    if (warned) {
      recovered = true
      return batch(title('Recovered'), call('validate_timeline'))
    }
    return batch(call('validate_timeline'))
  })
  await assistApi(options)
  assert.equal(store.project.timeline.clips[0].text, 'Recovered')
  assert.equal(store.messages.at(-1)?.text, done.content)
})

test('correcting an edit clears stale reads and supersedes the previous plan', async (t) => {
  let corrected = false
  const { guidance, options, store } = fixture(t.signal, (messages) => {
    if (corrected) {
      assert.match(JSON.stringify(messages), /Check again/)
      if (messages.at(-1)?.role === 'tool') return done
      return batch(call('get_timeline'))
    }
    if (JSON.stringify(messages).includes('repeated actions with no new results')) {
      corrected = true
      guidance.steer({ id: guidance.steerId, requestId: crypto.randomUUID(), prompt: 'Check again' })
      return batch(title('Superseded'))
    }
    return batch(call('get_timeline'))
  })
  await assistApi(options)
  assert.equal(store.project.timeline.clips.length, 0)
  assert.equal(store.messages.at(-1)?.text, done.content)
})

test('an edit can still be stopped after the old round limit and late actions are ignored', async () => {
  const controller = new AbortController()
  let turn = 0
  const { options, store } = fixture(controller.signal, () => {
    if (++turn === 23) controller.abort()
    return batch(title('Part ' + turn))
  })
  await assert.rejects(assistApi(options), { name: 'AbortError' })
  assert.equal(store.project.timeline.clips.length, 22)
  assert.equal(store.snapshot.usage.lastTurn?.toolCalls, 22)
})

test('a request interrupted in flight stays uncertain on continuation without saving request details', async (t) => {
  const controller = new AbortController()
  const { options, store } = fixture(
    controller.signal,
    () =>
      batch(
        call('http_request', {
          method: 'POST',
          url: 'https://example.test/send',
          body: 'private content',
        }),
      ),
    async () => {
      controller.abort()
      throw new Error('private diagnostic')
    },
  )
  await assert.rejects(assistApi({ ...options, httpRequests: true }), { name: 'AbortError' })
  await assistApi({
    ...options,
    args: { prompt: 'Continue' },
    signal: t.signal,
    guidance: new CloudGuidance(store),
    httpRequests: true,
    async complete({ messages }) {
      const text = JSON.stringify(messages)
      assert.match(text, /may have reached the server/)
      assert.doesNotMatch(text, /example\.test|private content|private diagnostic/)
      return { choices: [{ message: { content: 'The external request remains unverified.' } }] }
    },
  })
})

test('import_url accepts only a user link and resumes the same edit after sign-in', async (t) => {
  const { MediaReplacement, MediaSignInRequired } = await import('../media-replacement')
  const replacement = new MediaReplacement()
  const url = 'https://media.example/private'
  const fresh = 'https://media.example/public'
  const attempts: string[] = []
  let step = 0
  const { options, store } = fixture(t.signal, () => {
    switch (step++) {
      case 0:
        return batch(call('import_url', { url: url + '-other' }))
      case 1:
        return batch(call('import_url', { url }))
      case 2:
        return batch(title('Imported'))
      default:
        return done
    }
  })
  await assistApi({
    ...options,
    args: { prompt: 'Import ' + url },
    importMedia: (link, signal) =>
      replacement.run(
        link,
        async (value) => {
          attempts.push(value)
          if (value === url) throw new MediaSignInRequired()
          return { data: { mediaId: 'added' } }
        },
        signal,
        (event) => {
          if (event.type === 'progress' && event.value?.mediaLink)
            replacement.answer({ id: event.value.mediaLink.id, url: fresh })
        },
      ),
  })
  assert.deepEqual(attempts, [url, fresh])
  assert.equal(store.project.timeline.clips.length, 1)
  assert.ok(!JSON.stringify(store.project).includes(fresh))
})

test('nested workers edit the timeline and share turn usage and limits', async (t) => {
  function edit() {
    return fixture(t.signal, (messages) => {
      const replies = messages.filter((m) => m.role === 'tool')
      const task = JSON.stringify(messages.find((m) => m.role === 'user')?.content)
      if (task.includes('Add opening title')) return replies.length ? done : batch(title('Opening'))
      if (!replies.length)
        return batch(
          call('spawn_agent', {
            task: task.includes('Plan opening') ? 'Add opening title' : 'Plan opening',
          }),
        )
      if (replies.length === 1) return batch(call('wait_agent', JSON.parse(String(replies[0].content))))
      return done
    })
  }
  const { options, store, progress } = edit()
  await assistApi(options)
  assert.equal(store.project.timeline.clips.length, 1)
  assert.deepEqual(progress.at(-1)?.apiUsage, {
    rounds: 8,
    input: 96,
    cached: 48,
    output: 32,
    toolCalls: 5,
  })
  const limited = edit()
  await assert.rejects(
    assistApi({ ...limited.options, editLimits: { actions: 1 } }),
    /your action limit/,
  )
  assert.equal(limited.store.project.timeline.clips.length, 0)
  assert.equal(limited.store.snapshot.usage.lastTurn?.toolCalls, 1)
})

test('cancelling a worker stops its nested provider request', async (t) => {
  const { options } = fixture(t.signal, () => done)
  let notify!: (signal: AbortSignal) => void
  const started = new Promise<AbortSignal>((resolve) => {
    notify = resolve
  })
  await assistApi({
    ...options,
    async complete(body, signal) {
      const messages = body.messages as { role: string; content: string }[]
      const reply = messages.findLast((m) => m.role === 'tool')
      const task = JSON.stringify(messages.find((m) => m.role === 'user')?.content)
      if (task.includes('Inspect opening')) {
        notify(signal!)
        return new Promise((_, reject) =>
          signal!.addEventListener('abort', () => reject(signal!.reason)),
        )
      }
      const worker = task.includes('Plan opening')
      if (reply && !worker) await started
      const message = !reply
        ? batch(call('spawn_agent', { task: worker ? 'Inspect opening' : 'Plan opening' }))
        : messages.filter((m) => m.role === 'tool').length === 1
          ? batch(call(worker ? 'wait_agent' : 'cancel_agent', JSON.parse(reply.content)))
          : done
      return { choices: [{ message }] }
    },
  })
  assert.equal((await started).aborted, true)
})
