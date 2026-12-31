import type { ExtensionCatalog, LibraryItem, LibrarySearchResult } from '../shared/extensions'
import { localDesktop } from './cloud-mode'

const apiLimitKeywords = 'api edit steps rounds actions limits per message unlimited'

const appearance = {
  id: 'appearance',
  group: 'System',
  name: 'Appearance',
  keywords: 'editor theme light dark mode interface display color colour scheme switch brightness',
} as const

const categories = [
  {
    id: 'assistant',
    group: 'Assistant',
    name: localDesktop ? 'Codex CLI' : 'Model & account',
    keywords:
      'codex cli model inference provider OpenAI link unlink sign in login refresh reasoning effort speed tier fast standard priority',
  },
  {
    id: 'usage',
    group: 'Assistant',
    name: 'Usage & limits',
    keywords: 'project tokens cached uncached input output tool calls last turn quota allowance resets',
  },
  {
    id: 'privacy',
    group: 'Assistant',
    name: 'Data sharing',
    keywords: 'privacy context instructions what codex receives media frames messages files prompts',
  },
  {
    id: 'skills',
    group: 'Extensions',
    name: 'Skills',
    keywords: 'instructions skill.md dollar commands guides markdown category categories',
  },
  {
    id: 'mcp',
    group: 'Extensions',
    name: 'MCP servers',
    keywords: 'model context protocol connections tools integrations plugins providers',
  },
  {
    id: 'libraries',
    group: 'Extensions',
    name: 'Libraries',
    keywords:
      'ui library npm registry package version install uninstall remove enable disable animation remotion',
  },
  appearance,
  {
    id: 'workspace',
    group: 'System',
    name: 'Production workspace',
    keywords:
      'remotion host local node npm python bash scripts prepare workshop cpu memory disk folder documentation request approval full access permissions',
  },
  {
    id: 'processing',
    group: 'System',
    name: 'Local processing',
    keywords: 'engines ffmpeg ffprobe video audio versions rendering',
  },
  {
    id: 'devices',
    group: 'System',
    name: 'Companion devices',
    keywords:
      'android browser web app pwa safari iphone ipad mobile phone desktop host connection disconnect pairing wi-fi wifi network install',
  },
  {
    id: 'updates',
    group: 'System',
    name: 'Desktop updates',
    keywords:
      'cutline github releases version check restart launcher folder download install setup portable zip',
  },
] as const

export type SettingsCategory = (typeof categories)[number]['id']

const cloudCategories = [
  {
    id: 'assistant',
    group: 'Assistant',
    name: 'API provider',
    keywords:
      'connect disconnect OpenAI OpenRouter compatible BYOK API key default model ID switch change load models list search catalog manual custom HTTPS base URL endpoint authentication authorization bearer prefix headers x-api-key vision share sampled frames audio samples allow video analysis original file uploads reasoning effort speed tier',
  },
  {
    id: 'usage',
    group: 'Assistant',
    name: 'Usage & limits',
    keywords: 'project tokens cached uncached input output tool calls last turn ' + apiLimitKeywords,
  },
  {
    id: 'privacy',
    group: 'Assistant',
    name: 'Data sharing',
    keywords:
      'privacy prompts context files messages tool results sampled frames footage audio samples video analysis original uploads clear http approvals allow always',
  },
  {
    id: 'skills',
    group: 'Extensions',
    name: 'Skills',
    keywords:
      'skill.md markdown add import create save edit remove enable disable category instructions guides',
  },
  {
    id: 'workspace',
    group: 'Storage',
    name: 'Cloud workspace',
    keywords:
      'account email password google login logout sign in sign out session browser cookie local storage projects media delete remove clear history retention exports limits space capacity',
  },
  appearance,
] as const

function words(text: string) {
  return (
    text
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  )
}

export function matchesSettingsFilter(
  filter: string,
  item: {
    id?: string
    name: string
    description?: string
    source?: string
    category?: string
    version?: string
  },
) {
  if (!filter.trim()) return true
  const text = words(
    [item.name, item.id, item.description, item.source, item.category, item.version].join(' '),
  ).join(' ')
  return words(filter).every((term) => text.includes(term))
}

// Recommendations are local display data. Only the host catalog can enable a library.
const recommendedLibraries = [
  { name: 'sculta-3d', version: '0.4.7', description: 'WASM', category: 'Recommended' },
]

export function librarySections(items: LibraryItem[], filter: string, results?: LibrarySearchResult[]) {
  const installed = new Map(items.map((item) => [item.name, item]))
  if (results)
    return { visible: results.map((item) => installed.get(item.name) ?? item), recommended: [] }

  return {
    visible: items.filter((item) =>
      matchesSettingsFilter(filter, {
        ...recommendedLibraries.find((entry) => entry.name === item.name),
        ...item,
      }),
    ),
    recommended: recommendedLibraries.filter(
      (item) => !installed.has(item.name) && matchesSettingsFilter(filter, item),
    ),
  }
}

function matchingCategory(
  terms: string[],
  id: SettingsCategory,
  group: string,
  name: string,
  keywords: string,
  models: string[],
  catalog?: ExtensionCatalog,
) {
  const text = words([group, name, keywords, ...(id === 'assistant' ? models : [])].join(' ')).join(' ')
  const filter = terms.filter((term) => !text.includes(term)).join(' ')
  if (filter && id === 'libraries') {
    const { visible, recommended } = librarySections(catalog?.libraries ?? [], filter)
    if (!visible.length && !recommended.length) return []
  } else if (filter) {
    const items = id === 'skills' ? catalog?.skills : id === 'mcp' ? catalog?.servers : undefined
    if (!items?.some((item) => matchesSettingsFilter(filter, item))) return []
  }
  return [{ id, group, name, filter }]
}

export function searchCloudSettings(query: string, models: string[] = [], catalog?: ExtensionCatalog) {
  const terms = words(query)
  return cloudCategories.flatMap(({ id, group, name, keywords }) => {
    return matchingCategory(terms, id, group, name, keywords, models, catalog)
  })
}

export function searchSettings(
  query: string,
  mobile: boolean,
  catalog?: ExtensionCatalog,
  models: string[] = [],
  apiSelected = false,
) {
  const terms = words(query)
  return categories.flatMap((category) => {
    const { id, group } = category
    if (id === 'libraries' && !catalog?.libraries) return []
    let name: string = category.name
    let keywords: string = category.keywords
    if (mobile && id === 'updates') return []
    if (mobile && id === 'devices') name = 'Desktop host'
    if (mobile && id === 'processing') name = 'Desktop processing'
    if (!mobile && id === 'processing') keywords += ' agent exports folder youtube downloader yt-dlp'
    if (!mobile && id === 'assistant') keywords += ' install sign in with ChatGPT'
    if (id === 'assistant' && !localDesktop) {
      keywords += ' OpenRouter custom endpoint api key'
      if (!mobile) keywords += ' other providers allow video analysis audio original file uploads'
    }
    if (id === 'usage' && apiSelected && !localDesktop) keywords += ' ' + apiLimitKeywords
    if (!mobile && id === 'privacy')
      keywords += ' share audio samples original videos clear http approvals allow always'
    if (id === 'devices')
      keywords += mobile
        ? ' mobile companion'
        : ' adapter address approve trusted phones forget code startup stop qr certificate https'
    if (id === 'skills')
      keywords += ' add import install create save edit remove enable disable npx package repository'
    if (id === 'mcp')
      keywords +=
        ' add http stdio command environment token permissions allow refresh remove enable disable oauth bearer headers custom'
    return matchingCategory(terms, id, group, name, keywords, models, catalog)
  })
}
