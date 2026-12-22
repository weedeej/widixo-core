import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement, type ContextType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Message } from '../shared/bridge'
import { httpMessages } from '../shared/http-request'
import type { Project } from '../shared/model'
import { activityLabel, describeCall, groupMessages, progressLabel } from './chatActivity'
import { chatError, chatReply, chatText } from './chatText'

const source = '76dc4e54-122d-486d-8f36-6de88fa54160'
const project: Project = {
  id: 'project',
  name: 'Test',
  timeline: { width: 1920, height: 1080, fps: 30, clips: [] },
  media: [
    {
      name: 'Sunset.mp4',
      id: source,
      kind: 'video',
      width: 1920,
      height: 1080,
      path: '',
      fps: 30,
      duration: 9,
      hasAudio: true,
    },
  ],
}
const tool = (text: string, args: object, result?: unknown): Message => ({
  text,
  role: 'tool',
  detail: JSON.stringify({ args, result }),
})

test('plain-language summaries survive structured replies without exposing the payload', () => {
  assert.equal(chatReply('{"summary":"Cut finished.","clipId":"private"}'), 'Cut finished.')
  assert.equal(chatReply('```json\n{"message":"Ready for review."}\n```'), 'Ready for review.')
  assert.equal(chatReply('{"internal":"hidden"}'), '')
  assert.equal(chatReply('{"message":"Almost ready'), '')
})

test('production tasks show only the host summary, including during retries and streaming', () => {
  const detail = 'Generated a new title animation.'
  const privateData = { code: 'unsafeOutput()', command: 'secret', stdout: 'internal details' }
  const script = tool('run_script', privateData, { activity: detail, ...privateData })
  const failed: Message = { role: 'error', text: 'run script', detail: 'Error: ' + privateData.stdout }
  assert.equal(groupMessages([script, failed]).length, 1)
  assert.equal(activityLabel('run_script'), 'Run production task')
  assert.equal(progressLabel('run script'), activityLabel('run_script'))
  assert.equal(progressLabel('Reviewing Sunset.mp4'), 'Reviewing Sunset.mp4')
  assert.equal(describeCall(script, project), detail)
  assert.equal(describeCall(failed, project), 'The production task could not finish.')
  assert.equal(describeCall(tool('write script', privateData, privateData), project), '')
  assert.equal(
    describeCall(tool('consult_specialists', {}, { reviews: [privateData, privateData] }), project),
    '2 reviews',
  )
  assert.equal(chatReply('Updated.\n```python\nunsafeOutput()'), 'Updated.')
  assert.equal(chatReply('```js\nunsafeOutput()\n```\nReady.'), 'Ready.')
})

test('URL imports show the activity without exposing signed links or raw errors', () => {
  const url = 'https://media.example/audio?signature=secret'
  const item = tool('import_url', { url }, { activity: 'Imported narration.wav' })
  assert.equal(progressLabel('import url'), 'Import from URL')
  assert.equal(describeCall(item, project), 'Imported narration.wav')
  assert.equal(
    describeCall({ ...item, role: 'error', detail: 'Download failed for ' + url }, project),
    'Unable to import media from this URL.',
  )
})

test('HTTP activity distinguishes unreadable responses and declined requests without exposing private details', () => {
  const failed = (detail: string) =>
    describeCall({ role: 'error', text: 'http request', detail }, project)
  const uncertain =
    'Could not read the HTTP response. The request may have reached the server. Check before retrying.'
  const declined = 'HTTP request declined. Do not retry.'
  assert.match(failed(uncertain), /may have reached the server/i)
  assert.match(failed(declined), /declined.*nothing was sent/i)
  assert.match(failed(httpMessages.blocked), /blocked.*repeated HTTP request/i)
  assert.match(failed(httpMessages.unsuccessful), /unsuccessful HTTP status/i)
  assert.match(failed(httpMessages.timedOut), /timed out.*may have reached the server/i)
  assert.match(failed(httpMessages.importFailed), /could not import.*WAV.*no media was added/i)
  assert.match(
    describeCall({ role: 'tool', text: 'http request', detail: httpMessages.omitted }, project),
    /no file was saved/i,
  )
  const secret = 'https://example.test/private?token=secret'
  for (const detail of [secret, uncertain + ' ' + secret, JSON.stringify({ activity: secret })])
    assert.equal(failed(detail), 'The HTTP request did not finish.')
  assert.equal(describeCall(tool('http_request', { url: secret }, { activity: secret }), project), '')
})

test('live and saved analysis labels preserve the filename, method and inspection times', async (t) => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { widixo: { mobile: true } },
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
  })
  const { EditorContext } = await import('./editor')
  const { ActivityText, ChatHistory } = await import('./ChatHistory')
  const messages: Message[] = ['native', 'media processing'].map((method) => ({
    role: 'tool',
    text: 'Analyzing Sky_A.MP4 via ' + method,
    detail: JSON.stringify({ tool: 'inspect_frames', args: { times: [2.5] } }),
  }))
  assert.equal(groupMessages(messages).length, 2)
  const html = renderToStaticMarkup(
    createElement(
      EditorContext.Provider,
      { value: { project } as ContextType<typeof EditorContext> },
      createElement(ChatHistory, { messages, partial: '' }),
    ),
  )
  for (const { text } of messages) {
    const live = renderToStaticMarkup(createElement(ActivityText, { label: progressLabel(text) }))
    assert.ok(html.includes(live))
    assert.match(live, /Analyzing Sky_A\.MP4.*via <em>(native|media processing)<\/em>/)
  }
  assert.match(html, /2\.5 s/)
})

test('rendered chat starts collapsed and retains every review and download action', async (t) => {
  // The editor reads its platform flag once on module load.
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { widixo: { mobile: true } },
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
  })
  const { EditorContext } = await import('./editor')
  const { ChatHistory } = await import('./ChatHistory')
  const preview = tool('render preview', { time: 3 }, { duration: 2, clipId: source })
  const messages: Message[] = [
    { ...preview, file: 'one.mp4' },
    { ...preview, file: 'two.mp4' },
    { role: 'error', text: 'render preview', detail: '{"message":"Missing file"}' },
    { role: 'assistant', text: 'Done. {"args":{"clipId":"' + source + '"}}' },
  ]
  const html = renderToStaticMarkup(
    createElement(
      EditorContext.Provider,
      { value: { project } as ContextType<typeof EditorContext> },
      createElement(ChatHistory, { messages, partial: 'Checking… {"clipId":"' }),
    ),
  )
  assert.equal(html.match(/<details>/g)?.length, 1)
  assert.match(html, /<summary aria-label="Render preview, 3 calls, 1 failed">/)
  assert.equal(html.match(/>\s*Review<\/button>/g)?.length, 2)
  assert.equal(html.match(/aria-label="Save to device"/g)?.length, 2)
  assert.match(html, /×3/)
  assert.match(html, /1 failed/)
  assert.match(html, /Missing file/)
  assert.match(html, /Checking…/)
  assert.doesNotMatch(html, /clipId|&quot;|<pre|\.mp4|\{|76dc4e54/)
})

test('chat retains the original replies around compaction and offers older messages only when available', async (t) => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { widixo: { mobile: true } },
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
  })
  const { EditorContext } = await import('./editor')
  const { ChatHistory } = await import('./ChatHistory')
  const messages: Message[] = [
    { role: 'tool', text: 'add keyframe' },
    { role: 'tool', text: 'add keyframe' },
    { role: 'error', text: 'Offline' },
    { role: 'user', text: 'Keep the opening.' },
    { role: 'assistant', text: '', compacted: true },
    { role: 'assistant', text: 'The opening is unchanged.' },
  ]
  const render = (messageOffset: number, compacting: boolean) =>
    renderToStaticMarkup(
      createElement(
        EditorContext.Provider,
        { value: { project, messageOffset, compacting } as ContextType<typeof EditorContext> },
        createElement(ChatHistory, { messages, partial: '' }),
      ),
    )
  const paged = render(1, true)
  assert.equal(paged.match(/data-chat-message=/g)?.length, 2)
  assert.match(paged, /Add keyframe.*×2.*Offline.*data-chat-message="true">Keep the opening/)
  assert.match(
    paged,
    /Load older conversation.*Keep the opening\..*Context Compacted.*The opening is unchanged\..*Context Compacting/,
  )
  const full = render(0, false)
  assert.match(full, /Keep the opening\..*Context Compacted.*The opening is unchanged\./)
  assert.doesNotMatch(full, /Load older conversation|Context Compacting|Technical details omitted/)
})

test('adjacent calls share one row, keep failures and artifacts, and never span replies', () => {
  const first = { ...tool('render preview', { time: 0 }), file: 'one' }
  const retry: Message = { role: 'error', text: 'render preview', detail: 'Missing media' }
  const next = { ...tool('render_preview', { time: 10 }), file: 'two' }
  const reply: Message = { role: 'assistant', text: 'Ready' }
  const standalone: Message = { role: 'error', text: 'Model unavailable' }
  const calls = [first, retry, next]
  const log = [...calls, reply, next, standalone, first, tool('remove clip', {})]
  const before = structuredClone(log)
  const rows = groupMessages(log)
  assert.equal(rows.length, 6)
  assert.deepEqual(rows[0], { tool: 'render preview', calls })
  assert.equal(rows[1], reply)
  assert.equal(rows[3], standalone)
  assert.deepEqual(log, before)
})

test('details use readable source names, units and exact results, without raw arguments', () => {
  assert.equal(activityLabel('evaluate sync'), 'Check beat sync')
  assert.equal(
    describeCall(tool('inspect frames', { mediaId: source, times: [0, 1.25] }), project),
    'Sunset.mp4 · 0 s, 1.25 s',
  )
  assert.equal(
    describeCall(tool('clear track', { track: 'video' }, { affected: 5 }), project),
    'Video track · 5 clips removed',
  )
  assert.equal(
    describeCall(tool('set track volume', { track: 'audio', volume: 0 }), project),
    'Audio track · Muted',
  )
  assert.equal(
    describeCall(tool('shift track', { track: 'title', seconds: -1.2 }), project),
    'Title track · 1.2 s earlier',
  )
  assert.equal(
    describeCall(tool('evaluate sync', {}, { cuts: [{ onBeat: false }, { onBeat: true }] }), project),
    '1 of 2 cuts on beat',
  )
  assert.equal(
    describeCall(tool('validate timeline', {}, { errors: [], offline: [] }), project),
    'No issues found.',
  )
  assert.equal(
    describeCall(tool('add keyframe', { time: 1.2, zoom: 1.1 }), project),
    'Zoom 110% · 1.2 s into clip',
  )
})

test('old and truncated logs recover context without showing private tool payloads', () => {
  const edit = tool('remove clip', { clipId: source, ripple: true })
  const body = JSON.stringify({
    args: { clipId: source, ripple: true },
    target: { name: 'Sunset.mp4', start: 1.5 },
    result: { clips: ['x'.repeat(4000)] },
  })
  edit.detail = body.slice(0, 3000) + '… [truncated]'
  assert.equal(describeCall(edit, project), 'Sunset.mp4 · At 1.5 s · Closed the gap')
  assert.equal(describeCall({ ...edit, detail: '{"args": bad' }, project), '')
  assert.equal(
    describeCall(tool('inspect frames', { mediaId: source, times: [4] }, 'x'.repeat(3500)), project),
    'Sunset.mp4 · 4 s',
  )
  const old = {
    ...edit,
    detail: '{"args":{"mediaId":"' + source + '"},"result":{"beats":[1,2,… [truncated]',
    text: 'analyze music',
  }
  assert.equal(describeCall(old, project), 'Sunset.mp4')
})

test('source review activity shows coverage and counts without exposing private observations', () => {
  const hidden = { mediaId: source, observation: 'private observation' }
  assert.equal(activityLabel('survey sources'), 'Sample project footage')
  assert.equal(
    describeCall(
      tool(
        'survey_sources',
        {},
        {
          total: 12,
          surveyed: 8,
          unavailable: ['private.jpg'],
          remaining: 3,
          sources: [hidden],
        },
      ),
      project,
    ),
    '8 of 12 sources sampled · 1 unavailable · 3 remaining',
  )
  assert.equal(describeCall(tool('inspect_ranges', {}, { ranges: [hidden] }), project), '1 selection')
  assert.equal(
    describeCall(tool('record_context', { notes: [hidden] }, { saved: 1 }), project),
    '1 note saved',
  )
  assert.equal(
    describeCall(tool('recall_context', {}, { total: 4, moments: [hidden] }), project),
    '4 moments',
  )
})

test('chat hides nested JSON and incomplete streamed data, while preserving human editing cues', () => {
  const payload = JSON.stringify({ clipId: source, text: 'nested {"x":1}', more: [{ foo: 'a' }] })
  assert.equal(
    chatText('I adjusted **Sunset**.\n' + payload + '\nNext step.'),
    'I adjusted **Sunset**.\n\nNext step.',
  )
  for (let i = 0; i <= payload.length; i++)
    assert.equal(chatText('Done. ' + payload.slice(0, i)), 'Done.')
  assert.equal(chatText('[intro] at [00:10]'), '[intro] at [00:10]')
  assert.equal(chatText('List [1,2,3]'), 'List')
  assert.equal(chatText('Removed clip ' + source), 'Removed clip')
  assert.equal(chatText('```json\n' + payload + '\n```'), '')
  assert.equal(
    chatError('ZodError: [{"path":["duration"],"message":"Expected number"}]'),
    'Check the duration value and try again.',
  )
  assert.equal(chatError('Error: Unknown clip ' + source), 'That clip is no longer on the timeline.')
  assert.equal(chatError('Error: Split inside the selected clip'), 'Split inside the selected clip')
  assert.doesNotMatch(chatError('Error: {"message":"Connection lost",'), /[{}"]/)
})
