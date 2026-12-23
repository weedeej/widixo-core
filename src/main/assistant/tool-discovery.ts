type Entry = { name: string; description: string }

export const findToolsTool = {
  type: 'function',
  name: 'find_tools',
  description:
    'Find tools by exact name or task keywords. Separate tasks with commas. On no match or query "index", use the returned names to request specific tools.',
  inputSchema: {
    type: 'object',
    properties: { query: { type: 'string', minLength: 1 } },
    required: ['query'],
    additionalProperties: false,
  },
} as const

export function toolIndex(items: readonly Entry[]): string[] {
  return items.map(({ name }) => name)
}

const filler = new Set(
  (
    'a an and are as at about be by can could do for from how i in is it me my of on or our please ' +
    'that the these this to use what which with would you your hello help hey hi thanks ' +
    'widixo edit editing tool tools'
  ).split(' '),
)

function words(value: string) {
  const text = value.normalize('NFKC')
  const split = text.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
  const tokens = (text === split ? text : text + ' ' + split).toLowerCase()
  return new Set(
    (tokens.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])
      .filter((word) => !filler.has(word) && /\p{L}/u.test(word))
      .map((word) => word.replace(/([a-rt-z])s$/, '$1')),
  )
}

function overlap(terms: Set<string>, candidates: Set<string>) {
  let count = 0
  for (const word of candidates) {
    if (
      terms.has(word) ||
      (/\p{Script=Han}/u.test(word) && [...terms].some((term) => word.includes(term)))
    )
      count++
  }
  return count
}

function keywords(text: string) {
  const terms = words(text)
  if (/\b(webhooks?|narration|tts|https?)\b(?!:\/\/)/i.test(text)) {
    terms.add('http')
    terms.add('request')
  }
  if (/\b(rough|reviewed) cut\b/i.test(text)) terms.add('storyboard')
  return terms
}

// A user message isn't a search query. Don't preload tools on the strength
// of a description match, a common noun or a partial action name.
export function suggestTools<T extends Entry>(items: readonly T[], prompt: string): T[] {
  const terms = keywords(prompt)
  if (!terms.size) return []
  const requested = new Set(prompt.toLowerCase().match(/[$@]?[\p{L}\p{M}\p{N}_-]+/gu))
  if (terms.has('export') && !terms.has('otio')) requested.add('render_final')
  if (/\brename (?:it |this )?to\b/i.test(prompt)) requested.add('rename_project')
  if (/\b(check|show|read|describe|review) (?:the |my )?timeline\b/i.test(prompt))
    requested.add('get_timeline')
  return items.filter(({ name }) => {
    if (requested.has(name.toLowerCase())) return true
    if (/^[$@]/.test(name)) return false
    const parts = words(name)
    return parts.size > 0 && [...parts].every((word) => terms.has(word))
  })
}

// Search only the entries this host has already authorized. Never inspect
// schemas, credentials or guide bodies to rank an action or extension.
export function findTools<T extends Entry>(items: readonly T[], query: string): T[] {
  const matches = new Set<T>()
  const catalog = items.map((item) => ({
    item,
    key: item.name.toLowerCase(),
    name: words(item.name),
    description: words(item.description),
  }))
  for (const task of query.split(/[,;\n]|\b(?:and|then)\b/i)) {
    const text = task.trim().toLowerCase()
    if (!text || text === 'index') continue
    const identifiers = new Set(text.match(/[$@]?[\p{L}\p{M}\p{N}_-]+/gu))
    const exact = catalog.filter(
      ({ key }) => text === key || (/[_$@-]/.test(key) && identifiers.has(key)),
    )
    if (exact.length) {
      for (const { item } of exact) matches.add(item)
      continue
    }

    const terms = keywords(task)
    if (!terms.size) continue

    // Prefer matching names to incidental mentions in documentation. Keep
    // ties so a broad topic can reveal all related actions without a cutoff.
    let bestName = 0
    let bestDetail = 0
    const best: T[] = []
    for (const entry of catalog) {
      const name = overlap(terms, entry.name)
      if (name < bestName) continue
      const detail = overlap(terms, entry.description)
      if ((!name && !detail) || (name === bestName && detail < bestDetail)) continue
      if (name > bestName || detail > bestDetail) best.length = 0
      bestName = name
      bestDetail = detail
      best.push(entry.item)
    }
    for (const item of best) matches.add(item)
  }
  return [...matches]
}
