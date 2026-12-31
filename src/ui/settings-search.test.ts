import assert from 'node:assert/strict'
import test from 'node:test'
import type { ExtensionCatalog } from '../shared/extensions'
import {
  librarySections,
  matchesSettingsFilter,
  searchCloudSettings,
  searchSettings,
} from './settings-search'

test('public editor settings find BYOK controls, data sharing and workspace removal', () => {
  const publicIds = (query: string) => searchCloudSettings(query, ['vision-model-123']).map((c) => c.id)
  assert.deepEqual(publicIds(''), ['assistant', 'usage', 'privacy', 'skills', 'workspace', 'appearance'])
  assert.deepEqual(publicIds('API key'), ['assistant'])
  assert.deepEqual(publicIds('OpenRouter'), ['assistant'])
  assert.deepEqual(publicIds('custom headers'), ['assistant'])
  assert.deepEqual(publicIds('Load models'), ['assistant'])
  assert.deepEqual(publicIds('manual model ID'), ['assistant'])
  assert.deepEqual(publicIds('vision-model-123'), ['assistant'])
  assert.deepEqual(publicIds('sampled frames'), ['assistant', 'privacy'])
  assert.deepEqual(publicIds('audio samples'), ['assistant', 'privacy'])
  assert.deepEqual(publicIds('delete projects'), ['workspace'])
  assert.deepEqual(publicIds('skills import'), ['skills'])
  assert.equal(searchCloudSettings('local workspace', [], catalog)[0].name, 'Cloud workspace')
  assert.deepEqual(publicIds('guest'), [])
  assert.equal(searchCloudSettings('skills montage', [], catalog)[0].filter, 'montage')
  for (const term of ['Codex', 'MCP', 'Desktop', 'Python']) assert.deepEqual(publicIds(term), [])
})

const catalog: ExtensionCatalog = {
  skills: [
    {
      id: 'cut-1',
      name: 'Café cuts',
      description: 'Beat alignment',
      source: 'custom',
      enabled: true,
      category: 'Montage',
    },
    { id: 'cut-2', name: 'Layout', description: 'Travel title', source: 'bundled', enabled: false },
  ],
  servers: [{ id: 'video', name: 'Studio', description: 'Generate video', enabled: false }],
}

test('edit limits are searchable on Web and when the desktop host uses an API provider', () => {
  for (const phrase of ['edit step limit', 'rounds per message', 'unlimited actions']) {
    assert.deepEqual(
      searchCloudSettings(phrase).map((item) => item.id),
      ['usage'],
    )
    for (const paired of [true, false]) {
      assert.deepEqual(searchSettings(phrase, paired), [])
      assert.deepEqual(
        searchSettings(phrase, paired, catalog, [], true).map((item) => item.id),
        ['usage'],
      )
    }
  }
})

function ids(query: string, mobile = false) {
  return searchSettings(query, mobile, catalog, ['gpt-5.4']).map(({ id }) => id)
}

test('Desktop connection actions lead to model and account settings', () => {
  for (const query of ['Install Codex', 'Sign in with ChatGPT', 'Other providers']) {
    assert.deepEqual(ids(query), ['assistant'])
    assert.deepEqual(ids(query, true), [])
  }
})

test('GitHub releases and Windows downloads lead to updates only on Desktop', () => {
  for (const query of ['GitHub releases', 'download zip', 'install setup']) {
    assert.deepEqual(ids(query), ['updates'])
    assert.deepEqual(ids(query, true), [])
    assert.deepEqual(searchCloudSettings(query), [])
  }
})

test('HTTP approval controls are discoverable only on the device that manages grants', () => {
  for (const phrase of ['clear HTTP approvals', 'allow always']) {
    assert.equal(searchCloudSettings(phrase)[0].name, 'Data sharing')
    assert.deepEqual(ids(phrase), ['privacy'])
    assert.deepEqual(ids(phrase, true), [])
  }
})

test('provider sharing choices are searchable on web and desktop, outside paired devices', () => {
  for (const phrase of ['allow video analysis', 'allow audio analysis', 'original file uploads']) {
    assert.equal(searchCloudSettings(phrase)[0].name, 'API provider')
    assert.equal(ids(phrase)[0], 'assistant')
    assert.deepEqual(ids(phrase, true), [])
  }
})

test('settings search covers group names, controls, model names and synonyms', () => {
  assert.deepEqual(ids(''), [
    'assistant',
    'usage',
    'privacy',
    'skills',
    'mcp',
    'appearance',
    'workspace',
    'processing',
    'devices',
    'updates',
  ])
  assert.deepEqual(ids('extensions'), ['skills', 'mcp'])
  assert.deepEqual(ids('skills montage'), ['skills'])
  assert.deepEqual(ids('npx package'), ['skills'])
  assert.deepEqual(ids('oauth headers'), ['mcp'])
  assert.deepEqual(ids('OpenRouter API key'), ['assistant'])
  assert.deepEqual(ids('  Codex  SPEED '), ['assistant'])
  assert.deepEqual(ids('GPT 5.4'), ['assistant'])
  assert.deepEqual(ids('uncached tokens'), ['usage'])
  assert.deepEqual(ids('privacy'), ['privacy'])
  assert.deepEqual(ids('Wi-Fi'), ['devices'])
  assert.deepEqual(ids('remotion python'), ['workspace'])
  assert.deepEqual(ids('ffmpeg'), ['processing'])
  assert.deepEqual(ids('unrelated'), [])
})

test('appearance is searchable on desktop, web and companion', () => {
  for (const query of ['appearance', 'light mode', 'dark theme', 'colour scheme']) {
    assert.deepEqual(ids(query), ['appearance'])
    assert.deepEqual(ids(query, true), ['appearance'])
    assert.deepEqual(
      searchCloudSettings(query).map((item) => item.id),
      ['appearance'],
    )
  }
})

test('Desktop and paired clients can search Libraries by registry, name and installed version', () => {
  const extensions = {
    ...catalog,
    libraries: [{ name: '@studio/icons', version: '1.2.3', enabled: false }],
  }
  for (const mobile of [false, true]) {
    assert.equal(
      searchSettings('npm registry', mobile, { ...catalog, libraries: [] })[0].name,
      'Libraries',
    )
    assert.deepEqual(
      searchSettings('UI libraries studio icons 1.2.3', mobile, extensions).map((item) => item.id),
      ['libraries'],
    )
    assert.deepEqual(searchSettings('Libraries', mobile, catalog), [])
  }
  assert.deepEqual(searchCloudSettings('Libraries', [], extensions), [])
})

test('sculta-3d is discoverable before installation only where Libraries is available', () => {
  const extensions = { ...catalog, libraries: [] }
  for (const query of ['WASM', 'Sculta WASM', 'sculta-3d', 'Recommended libraries']) {
    for (const mobile of [false, true]) {
      const [match] = searchSettings(query, mobile, extensions)
      assert.equal(match.name, 'Libraries')
      const { visible, recommended } = librarySections([], match.filter)
      assert.deepEqual(visible, [])
      assert.deepEqual(
        recommended.map((item) => item.name),
        ['sculta-3d'],
      )
      assert.deepEqual(searchSettings(query, mobile, catalog), [])
    }
    assert.deepEqual(searchCloudSettings(query, [], extensions), [])
  }
})

test('an installed library replaces its recommendation even when disabled or found through npm', () => {
  const installed = { name: 'sculta-3d', version: '0.4.6', enabled: false }
  const expected = { visible: [installed], recommended: [] }
  assert.deepEqual(librarySections([installed], ''), expected)
  assert.deepEqual(librarySections([installed], 'sculta wasm'), expected)
  const results = librarySections([], '').recommended
  assert.deepEqual(librarySections([installed], '', results), expected)
  assert.deepEqual(librarySections([], '', results), { visible: results, recommended: [] })
  assert.deepEqual(librarySections([], '', []), { visible: [], recommended: [] })
  assert.deepEqual(librarySections([], 'icons'), { visible: [], recommended: [] })
})

test('settings search filters a single matching skill or server and includes disabled entries', () => {
  const [skill] = searchSettings('skills $cafe beat', true, catalog)
  assert.equal(skill.id, 'skills')
  assert.equal(skill.filter, 'cafe beat')
  assert.ok(matchesSettingsFilter(skill.filter, catalog.skills[0]))
  assert.ok(!matchesSettingsFilter(skill.filter, catalog.skills[1]))
  assert.deepEqual(ids('cafe travel'), [])
  assert.deepEqual(ids('bundled title'), ['skills'])
  const [server] = searchSettings('MCP @studio generate_video', false, catalog)
  assert.equal(server.id, 'mcp')
  assert.equal(server.filter, 'studio generate video')
  assert.ok(matchesSettingsFilter(server.filter, catalog.servers[0]))
  assert.equal(searchSettings('MCP servers', false)[0].filter, '')
})

test('settings search reflects controls available on the current device', () => {
  assert.deepEqual(ids('update'), ['updates'])
  assert.deepEqual(ids('update', true), [])
  assert.deepEqual(ids('agent exports'), ['processing'])
  assert.deepEqual(ids('yt-dlp'), ['processing'])
  assert.deepEqual(ids('yt-dlp', true), [])
  assert.deepEqual(ids('exports', true), [])
  assert.deepEqual(ids('disconnect', true), ['devices'])
  assert.deepEqual(ids('disconnect'), ['devices'])
  assert.deepEqual(ids('trusted phones'), ['devices'])
  assert.deepEqual(ids('trusted phones', true), [])
  assert.deepEqual(ids('original videos'), ['privacy'])
  assert.deepEqual(ids('audio samples', true), [])
  assert.deepEqual(ids('import skills'), ['skills'])
  assert.deepEqual(ids('stdio permissions'), ['mcp'])
  assert.deepEqual(ids('import skills', true), ['skills'])
  assert.deepEqual(ids('stdio permissions', true), ['mcp'])
  assert.equal(searchSettings('android', true)[0].name, 'Desktop host')
  for (const query of [
    'android',
    'web app',
    'browser',
    'PWA',
    'qr',
    'certificate',
    'mobile companion',
  ]) {
    assert.equal(searchSettings(query, false)[0].name, 'Companion devices')
  }
})
