import type { ExtensionCatalog, Reference } from './extensions'
import type { Project } from './model'

const sign = (kind: Reference['kind']) => (kind === 'skill' ? '$' : '@')
const key = (ref: Reference) => sign(ref.kind) + ref.label.toLowerCase()

export function referenceOptions(project: Project, catalog: ExtensionCatalog): Reference[] {
  const refs: Reference[] = []
  const names = new Map(project.media.map((m) => [m.id, m.name]))
  function add(kind: Reference['kind'], id: string, name: string) {
    const label = name.replace(/\s+/g, ' ').trim().slice(0, 470)
    if (label && id && id.length <= (kind === 'library' ? 214 : 160)) refs.push({ kind, id, label })
  }
  for (const item of catalog.skills) if (item.enabled) add('skill', item.id, item.name)
  for (const item of catalog.servers) if (item.enabled) add('server', item.id, item.name)
  // The @ mention marker also supplies the leading @ on scoped npm packages.
  for (const item of catalog.libraries ?? [])
    if (item.enabled) add('library', item.name, item.name.replace(/^@/, ''))
  for (const media of project.media) add('media', media.id, media.name)
  for (const clip of [...project.timeline.clips].sort((a, b) => a.start - b.start)) {
    const name = clip.text || names.get(clip.mediaId || '') || (clip.scene ? 'Scene' : clip.track)
    const ticks = Math.round(clip.start * 100)
    const time = Math.floor(ticks / 6000) + ':' + ((ticks % 6000) / 100).toFixed(2).padStart(5, '0')
    add('clip', clip.id, name.slice(0, 440) + ' · ' + time)
  }

  // Never route a bare ambiguous @name to a server, even if it appeared first.
  const counts = new Map<string, number>()
  for (const ref of refs) counts.set(key(ref), (counts.get(key(ref)) || 0) + 1)
  const next = new Map<string, number>()
  for (const ref of refs) {
    const base = key(ref)
    if (counts.get(base) === 1) continue
    let i = next.get(base) || 1
    while (counts.has(base + ' (' + i + ')')) i++
    ref.label += ' (' + i + ')'
    next.set(base, i + 1)
  }
  return refs
}

function looksNumeric(label: string) {
  return /^\p{N}/u.test(label)
}

export function mention(ref: Reference) {
  if (ref.kind === 'library' && ref.id === '@' + ref.label && !ref.id.endsWith('.')) return ref.id
  const bare = /^[\p{L}\p{N}_-](?:[\p{L}\p{N}_.-]*[\p{L}\p{N}_-])?$/u.test(ref.label)
  const numericSkill = ref.kind === 'skill' && looksNumeric(ref.label)
  return sign(ref.kind) + (bare && !numericSkill ? ref.label : JSON.stringify(ref.label))
}

// Parse standalone mentions, never substrings of URLs, paths, email addresses or money.
function tokens(prompt: string) {
  const result = []
  const pattern =
    /(?:^|[\s([{])([@$])(?:"((?:[^"\\\r\n]|\\["\\])*)"|([a-z0-9][a-z0-9._-]*\/[a-z0-9](?:[a-z0-9._-]*[a-z0-9_-])?)|([\p{L}\p{N}_-](?:[\p{L}\p{N}_.-]*[\p{L}\p{N}_-])?))(?=$|[\s,;!?)\]}…]|\.(?=$|\s)|:(?=$|\s))/giu
  for (const match of prompt.matchAll(pattern)) {
    const [, prefix, quoted, scoped, bare] = match
    if (prefix === '$' && (scoped || (bare && looksNumeric(bare)))) continue
    const label = scoped || bare || quoted.replace(/\\(["\\])/g, '$1')
    const start = match.index + match[0].indexOf(prefix)
    result.push({
      key: prefix + label.toLowerCase(),
      scoped: !!scoped,
      start,
      end: match.index + match[0].length,
    })
  }
  return result
}

export function hasMentions(prompt: string) {
  return tokens(prompt).length > 0
}

// Keep an existing selection bound to the original ID while editing the rest of the draft.
// Only deleting or changing its text should detach it. Send validates against live options.
export function draftReferences(prompt: string, options: Reference[], selected: Reference[] = []) {
  const byName = new Map(options.map((ref) => [key(ref), ref]))
  for (const ref of selected) byName.set(key(ref), ref)
  const refs = new Set<Reference>()
  for (const token of tokens(prompt)) {
    const ref = byName.get(token.key)
    if (ref && (!token.scoped || ref.kind === 'library')) refs.add(ref)
  }
  return [...refs]
}

export function parseReferences(
  prompt: string,
  options: Reference[],
  selected: Reference[] = [],
): Reference[] {
  const refs = draftReferences(prompt, options)
  for (const item of selected) {
    if (!refs.some((ref) => ref.kind === item.kind && ref.id === item.id && ref.label === item.label)) {
      throw new Error('A mention changed or is unavailable. Remove it and choose it again.')
    }
  }
  if (refs.length > 24) throw new Error('Use up to 24 mentions in one message.')
  if (refs.filter((r) => r.kind === 'skill').length > 5)
    throw new Error('Use up to 5 skills in one message.')
  if (refs.filter((r) => r.kind === 'server').length > 4)
    throw new Error('Use up to 4 MCP servers in one message.')
  return refs
}

export function removeMention(prompt: string, ref: Reference) {
  for (const token of tokens(prompt).reverse()) {
    if (token.key !== key(ref) || (token.scoped && ref.kind !== 'library')) continue
    const before = prompt.slice(0, token.start)
    const after = prompt.slice(token.end)
    prompt = /^[,;!?.:]/.test(after)
      ? before.replace(/ $/, '') + after
      : before + (!before || /\s$/.test(before) ? after.replace(/^ /, '') : after)
  }
  return prompt
}

export type Trigger = { symbol: '/' | '$' | '@'; start: number; end: number; query: string }
export function triggerAt(prompt: string, caret: number, libraries = false): Trigger | undefined {
  const before = prompt.slice(0, caret)
  const match =
    /(?:^|[\s([{])([/@$])([\p{L}\p{N}_.-]*|"[^"\r\n]*)$/u.exec(before) ||
    (libraries && /(?:^|[\s([{])(@)([a-z0-9][a-z0-9._-]*\/[a-z0-9._-]*)$/i.exec(before))
  if (!match || !/^(?:$|[\s,;!?)\]}…]|[.:](?:$|\s))/u.test(prompt.slice(caret))) return
  const symbol = match[1] as Trigger['symbol']
  const raw = match[2]
  if ((symbol === '$' && looksNumeric(raw)) || (symbol === '/' && /^[".]/.test(raw))) return
  return { symbol, start: caret - raw.length - 1, end: caret, query: raw.replace(/^"/, '') }
}

export function replaceTrigger(prompt: string, trigger: Trigger, text: string) {
  const before = prompt.slice(0, trigger.start)
  const after = prompt.slice(trigger.end)
  const prefix = text && before && !/[\s([{]$/.test(before) ? ' ' : ''
  const space = text && !after ? ' ' : ''
  const inserted = before + prefix + text + space
  return { prompt: inserted + after, caret: inserted.length }
}
