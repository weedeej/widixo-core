import assert from 'node:assert/strict'
import test from 'node:test'
import { templateTools } from '../../shared/editor-tools'
import { availableTools } from './api/assistant-tools'
import { findTools, suggestTools, toolIndex } from './tool-discovery'

const catalog = availableTools(true, false, true, true, true, true, templateTools, true).map(
  (entry) => entry.function,
)
const suggest = (prompt: string) => toolIndex(suggestTools(catalog, prompt)).sort()

test('ordinary conversation and topic words do not request editor schemas', () => {
  for (const prompt of [
    'hello',
    'What is your name?',
    'How does this work?',
    'whats up?',
    'I need help',
    'Sounds good.',
    'What can Widixo do?',
    'video editing',
    'music',
    'timeline',
  ]) {
    assert.deepEqual(suggest(prompt), [], prompt)
  }
})

test('specific requests suggest only the relevant authorized actions', () => {
  assert.deepEqual(suggest('Please trim the clip and add a title.'), ['add_title', 'trim_clip'])
  assert.deepEqual(suggest('Review my timeline.'), ['get_timeline'])
  assert.deepEqual(suggest('Inspect the range.'), ['inspect_ranges'])
  assert.deepEqual(suggest('Apply this reviewed cut.'), ['apply_storyboard'])
  assert.deepEqual(suggest('Generate narration and check the timeline.'), [
    'get_timeline',
    'http_request',
  ])
  assert.deepEqual(suggest('Post the project to my webhook.'), ['http_request'])
  assert.deepEqual(suggest('Post to the webhook and rename the project.'), [
    'http_request',
    'rename_project',
  ])
  assert.deepEqual(suggest('Rename to Arrival.'), ['rename_project'])
  assert.deepEqual(suggest('Undo that.'), ['undo'])
  assert.deepEqual(suggest('Redo.'), ['redo'])
  assert.deepEqual(suggest('Export the movie.'), ['render_final'])
  assert.deepEqual(suggest('Export OTIO.'), ['export_otio'])
  const restricted = catalog.filter(({ name }) => name === 'trim_clip')
  assert.deepEqual(suggestTools(restricted, 'Use http_request and apply_storyboard.'), [])
  assert.deepEqual(findTools(restricted, 'http_request, apply_storyboard'), [])
})

test('discovery supports precise lookups, separate tasks and newly registered tools', () => {
  const actions = [
    ...catalog,
    { name: 'search_youtube', description: 'Search YouTube.' },
    { name: 'import_youtube', description: 'Download a YouTube video.' },
    { name: 'align_captions', description: 'Synchronize subtitles with the dialogue.' },
  ]
  const find = (query: string) => toolIndex(findTools(actions, query))
  assert.deepEqual(find('trim_clip, align_captions, trim_clip'), ['trim_clip', 'align_captions'])
  assert.deepEqual(find('search YouTube, template updates'), ['search_youtube', 'update_template'])
  assert.deepEqual(find('trim clip'), ['trim_clip'])
  assert.deepEqual(find('synchronize subtitles'), ['align_captions'])
  assert.ok(find('music').includes('generate_music'))
  assert.deepEqual(toolIndex(suggestTools(actions, 'Align the captions.')), ['align_captions'])
  assert.deepEqual(find('index'), [])
  assert.deepEqual(find('nonexistent'), [])
})

test('extension lookup uses names and localized descriptions without reading private details', () => {
  const entries = [
    { name: '@sounds', description: 'Library with find_sound' },
    { name: '$rhythm', description: '調整鏡頭節奏' },
    { name: '$montage', description: 'Сценарий' },
  ].map((entry) => ({
    ...entry,
    get content() {
      throw new Error('Opening a guide requires a separate request')
    },
  }))
  assert.deepEqual(toolIndex(entries), ['@sounds', '$rhythm', '$montage'])
  assert.deepEqual(toolIndex(findTools(entries, 'sound')), ['@sounds'])
  assert.deepEqual(toolIndex(findTools(entries, '鏡頭')), ['$rhythm'])
  assert.deepEqual(toolIndex(findTools(entries, 'сценарий')), ['$montage'])
  assert.deepEqual(toolIndex(findTools(entries, '$rhythm, @sounds')), ['$rhythm', '@sounds'])
  assert.deepEqual(suggestTools(entries, 'Sounds good'), [])
})
