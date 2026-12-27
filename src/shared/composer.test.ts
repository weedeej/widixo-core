import assert from 'node:assert/strict'
import test from 'node:test'
import {
  draftReferences,
  mention,
  parseReferences,
  referenceOptions,
  removeMention,
  replaceTrigger,
  triggerAt,
} from './composer'
import type { ExtensionCatalog, Reference } from './extensions'
import type { Project } from './model'

const project: Project = {
  id: 'project',
  name: 'Demo',
  media: [
    {
      id: 'media',
      name: 'Beach at dawn.mp4',
      path: 'private',
      kind: 'video',
      hasAudio: false,
      width: 1280,
      height: 720,
      fps: 30,
      duration: 10,
    },
  ],
  timeline: {
    width: 1280,
    height: 720,
    fps: 30,
    clips: [
      {
        id: 'clip',
        mediaId: 'media',
        track: 'video',
        start: 61.5,
        sourceIn: 0,
        duration: 1,
        speed: 1,
        volume: 1,
      },
    ],
  },
}
const catalog: ExtensionCatalog = {
  skills: [
    { id: 'skill', name: 'cut-to-music', source: 'custom', description: '', enabled: true },
    { id: 'off', name: 'disabled', source: 'custom', description: '', enabled: false },
  ],
  servers: [
    { id: 's', name: 'studio', description: '', enabled: true },
    { id: 'off', name: 'disabled', description: '', enabled: false },
  ],
}
const refs = referenceOptions(project, catalog)
const [skill, server, media, clip] = refs

test('enabled skills, servers, media and timeline clips use readable tokens and resolve in message order', () => {
  assert.equal(refs.length, 4)
  assert.deepEqual(refs.map(mention), [
    '$cut-to-music',
    '@studio',
    '@"Beach at dawn.mp4"',
    '@"Beach at dawn.mp4 · 1:01.50"',
  ])
  const text =
    'Edit ' + mention(clip) + ' with ($CUT-TO-MUSIC), @studio and ' + mention(media) + '. @studio!'
  assert.deepEqual(parseReferences(text, refs), [clip, skill, server, media])
  assert.deepEqual(parseReferences('$disabled @disabled $studio @cut-to-music', refs), [])
  assert.equal(
    removeMention('Use @studio music @studio. Keep @studio2', server),
    'Use music. Keep @studio2',
  )
  assert.equal(removeMention('Edit ' + mention(clip) + ' now', clip), 'Edit now')
})

test('quoted names round-trip with spaces, quotes, non-ASCII, punctuation and embedded mentions', () => {
  for (const label of [
    'A "B" \\ C.mp4',
    '山水.mov',
    'family @studio trip',
    'test (2)',
    'f[1].mov',
    '@studio',
    '$cut-to-music',
    '€9.95',
    '🎥.mp4',
  ]) {
    const item = { ...media, label }
    assert.deepEqual(parseReferences(mention(item), [...refs, item]), [item])
  }
})

test('paths, email, URLs, prices and longer words cannot silently activate a skill or server', () => {
  const options = [...refs, { ...skill, label: '100' }, { ...skill, label: '0.99' }]
  for (const text of [
    'name@studio',
    'https://test/@studio',
    'https://x/?q=@studio',
    'C:/Users/$cut-to-music',
    '/tmp/@studio',
    '@studio/path',
    '@studio:8000',
    '$100',
    '$0.99',
    '@studio.example.com',
    '@studio-news',
  ]) {
    assert.deepEqual(parseReferences(text, options), [], text)
  }
  for (const text of [
    'name@studio',
    'https://test/@studio',
    '/tmp/file',
    'C:/Users',
    '$100',
    '$0.99',
    'me$hello',
    'yes/no',
  ]) {
    assert.equal(triggerAt(text, text.length), undefined, text)
  }
})

test('collisions never grant an ambiguous name to a server or shadow another source', () => {
  const options = referenceOptions(
    {
      ...project,
      media: ['Studio', 'Studio (1)', 'studio'].map((name, i) => ({
        ...project.media[0],
        name,
        id: 'm' + i,
      })),
    },
    catalog,
  )
  assert.deepEqual(parseReferences('@studio', options), [])
  assert.deepEqual(parseReferences(options.map(mention).join(' '), options), options)
})

test('enabled npm libraries can be picked by name and scoped mentions keep the full package id', () => {
  const libraries = [
    { name: 'motion', version: '12.0.0', enabled: true },
    { name: '@studio/icons', version: '2.0.0', enabled: true },
    { name: 'disabled', version: '1.0.0', enabled: false },
  ]
  const options = referenceOptions(project, { ...catalog, libraries })
  const selected = options.filter((item) => item.kind === 'library')
  assert.deepEqual(selected.map(mention), ['@motion', '@studio/icons'])
  const text = 'Use @motion with @studio/icons. Skip @disabled.'
  assert.deepEqual(
    parseReferences(text, options).map((r) => r.id),
    ['motion', '@studio/icons'],
  )
  assert.deepEqual(parseReferences('@studio/icons/x https://test/@studio/icons', options), [])
  const prompt = 'Use @studio/i'
  const at = triggerAt(prompt, prompt.length, true)!
  assert.equal(replaceTrigger(prompt, at, mention(selected[1])).prompt, 'Use @studio/icons ')
  assert.equal(removeMention(text, selected[1]), 'Use @motion with. Skip @disabled.')
  assert.throws(() => parseReferences(text, refs, selected), /unavailable/)
})

test('a library and MCP server with the same name require distinct selections', () => {
  const options = referenceOptions(project, {
    ...catalog,
    libraries: [{ name: 'studio', version: '1.0.0', enabled: true }],
  })
  assert.deepEqual(parseReferences('@studio', options), [])
  const library = options.find((item) => item.kind === 'library')!
  assert.deepEqual(parseReferences(mention(library), options), [library])
})

test('stale references survive draft edits and must be explicitly removed or selected again', () => {
  const text = 'Use @studio to score this.'
  const next = [{ ...server, id: 'new-server' }]
  assert.deepEqual(draftReferences(text, next, [server]), [server])
  assert.throws(() => parseReferences(text, next, [server]), /unavailable/)
  assert.throws(() => parseReferences(text, [], [server]), /unavailable/)
  assert.throws(() => parseReferences(text, refs, [skill]), /unavailable/)
  assert.throws(() => parseReferences(text, refs, [{ ...server, label: 'edited' }]), /unavailable/)
  assert.deepEqual(draftReferences(removeMention(text, server), next, [server]), [])
})

test('live references beyond the former counts are deduplicated and checked for stale selections', () => {
  for (const [kind, max] of [
    ['skill', 5],
    ['server', 4],
    ['media', 24],
  ] as const) {
    const options: Reference[] = Array.from({ length: max + 1 }, (_, i) => ({
      kind,
      id: String(i),
      label: 'item' + i,
    }))
    const all = options.map(mention)
    const valid = all.slice(0, max).join(' ')
    assert.equal(parseReferences(valid + ' ' + valid, options).length, max)
    const prompt = all.join(' ') + ' ' + valid
    assert.deepEqual(parseReferences(prompt, options, options), options)
    assert.throws(() => parseReferences(prompt, options.slice(0, max), options), /unavailable/)
  }
})

test('autocomplete replaces only the token immediately before the cursor', () => {
  const text = 'Cut @Bea after the intro.'
  const at = triggerAt(text, 8)!
  assert.deepEqual(at, { symbol: '@', start: 4, end: 8, query: 'Bea' })
  const result = replaceTrigger(text, at, mention(media))
  assert.equal(result.prompt, 'Cut @"Beach at dawn.mp4" after the intro.')
  assert.equal(result.prompt.slice(result.caret), ' after the intro.')
  assert.equal(triggerAt(text, 6), undefined)
  assert.equal(triggerAt('/beat', 5)?.symbol, '/')
  assert.equal(triggerAt('Use $cut', 8)?.query, 'cut')
  assert.equal(triggerAt('@"Beach at', 10)?.query, 'Beach at')
})
