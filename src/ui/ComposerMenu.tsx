import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  ArrowUpRight,
  AudioLines,
  Clapperboard,
  Film,
  Image,
  Plug,
  Puzzle,
  Sparkles,
  WandSparkles,
  X,
} from 'lucide-react'
import { asset } from '../shared/bridge'
import type { ExtensionCatalog, Reference } from '../shared/extensions'
import type { Trigger } from '../shared/composer'
import { chatText } from './chatText'
import { clock, mobile, useEditor, type Dialog } from './editor'
import { cloud } from './cloud-mode'

export type Suggestion = {
  name: string
  detail: string
  ref?: Reference
  action?: Dialog
  preset?: string
  poster?: string
  icon?: typeof Film
}

const commands: Suggestion[] = [
  {
    name: '/rough-cut',
    detail: 'Build a first cut from the footage',
    preset:
      'Review my footage, identify the story and build a first cut with a clear beginning, middle and end.',
  },
  {
    name: '/beat',
    detail: 'Time edits to music',
    preset: 'Analyze the soundtrack and sync cuts to its beats and sections, keeping the story clear.',
  },
  {
    name: '/review',
    detail: 'Give feedback before changing the edit',
    preset:
      'Review the current cut for story, pacing, continuity and audio. Suggest specific improvements with timecodes before editing.',
  },
  {
    name: '/music',
    detail: cloud ? 'Compose an instrumental score' : 'Compose a local instrumental score',
    preset: cloud
      ? 'Compose an instrumental soundtrack to fit the mood and duration of this edit.'
      : 'Compose a local instrumental soundtrack to fit the mood and duration of this edit.',
  },
  {
    name: '/titles',
    detail: 'Design and time titles',
    preset:
      'Create a consistent title treatment that suits the footage. Check readability and timing in the preview.',
  },
  {
    name: '/remotion',
    detail: 'Design motion graphics',
    preset:
      'Use Remotion to design motion graphics that fit this edit. Check the rendered frames and timing.',
  },
  { name: '/skills', detail: 'Manage skills for $ mentions', action: { settings: 'skills' } },
  ...(cloud
    ? []
    : ([
        { name: '/mcp', detail: 'Manage MCP servers for @ mentions', action: { settings: 'mcp' } },
      ] satisfies Suggestion[])),
  {
    name: '/model',
    detail: cloud ? 'API provider and model' : 'Model, reasoning and speed',
    action: { settings: 'assistant' },
  },
  {
    name: '/usage',
    detail: cloud ? 'Project token usage' : 'Token usage and limits',
    action: { settings: 'usage' },
  },
  { name: '/settings', detail: 'Search settings', action: 'settings' },
  { name: '/history', detail: 'Browse saved checkpoints', action: 'history' },
  { name: '/checkpoint', detail: 'Save a version of the timeline', action: 'checkpoint' },
  { name: '/export', detail: 'Open export options', action: 'export' },
]

// The live edit owns the timeline. Route these requests through the agent
// instead of opening dialogs whose submit action needs an idle editor.
const liveCommands = commands.map((item): Suggestion => {
  if (item.action === 'checkpoint')
    return {
      name: item.name,
      detail: 'Ask the agent to save a checkpoint',
      preset: 'Save a named checkpoint of the current timeline before continuing.',
    }
  if (item.action === 'export')
    return {
      name: item.name,
      detail: 'Ask the agent to export the finished edit',
      preset: 'Export the finished edit as an MP4 after checking the final preview.',
    }
  return item
})

const apiCommands = (items: Suggestion[]) =>
  items
    .filter((item) => item.name !== '/mcp')
    .map((item) => (item.name === '/model' ? { ...item, detail: 'API provider and model' } : item))
const apiIdle = apiCommands(commands)
const apiLive = apiCommands(liveCommands)
export const commandsFor = (steering: boolean, api = cloud) =>
  api ? (steering ? apiLive : apiIdle) : steering ? liveCommands : commands

export function useSuggestions(
  trigger: Trigger | undefined,
  refs: Reference[],
  catalog: ExtensionCatalog,
  commands: Suggestion[],
) {
  const { project } = useEditor()
  const symbol = trigger?.symbol
  const items = useMemo(() => {
    if (!symbol) return []
    if (symbol === '/') return commands
    const skills = new Map(
      catalog.skills.map((item) => [
        item.id,
        [item.category, item.description].filter(Boolean).join(' · '),
      ]),
    )
    const servers = new Map(catalog.servers.map((item) => [item.id, item.description]))
    const libraries = new Map(catalog.libraries?.map((item) => [item.name, item.version]))
    const media = new Map(project.media.map((item) => [item.id, item]))
    const clips = new Map(project.timeline.clips.map((item) => [item.id, item]))
    return refs
      .filter((ref) => (ref.kind === 'skill') === (symbol === '$'))
      .map((ref): Suggestion => {
        const name = symbol + ref.label
        if (ref.kind === 'library')
          return {
            ref,
            name,
            icon: Puzzle,
            detail: 'UI library · ' + libraries.get(ref.id),
          }
        if (ref.kind === 'skill')
          return { ref, name, icon: Sparkles, detail: chatText(skills.get(ref.id) || '') || 'Skill' }
        if (ref.kind === 'server')
          return {
            ref,
            name,
            icon: Plug,
            detail: 'MCP · ' + (chatText(servers.get(ref.id) || '') || 'Enabled server'),
          }
        const clip = ref.kind === 'clip' ? clips.get(ref.id) : undefined
        const source = media.get(clip ? clip.mediaId || '' : ref.id)
        const length = clip?.duration ?? source?.duration
        const duration = length ? ' · ' + clock(length) : ''
        const detail = clip ? 'Timeline clip · ' + clip.track : 'Media · ' + source?.kind
        const icon = clip
          ? Clapperboard
          : source?.kind === 'audio'
            ? AudioLines
            : source?.kind === 'image'
              ? Image
              : Film
        return { ref, name, icon, detail: detail + duration, poster: source?.poster }
      })
  }, [symbol, catalog, project, refs, commands])
  const query = trigger?.query.trim().toLowerCase()
  return useMemo(() => {
    if (!query) return items
    const rank = (item: Suggestion) => {
      const name = item.name.slice(1).toLowerCase()
      return name === query
        ? 0
        : name.startsWith(query)
          ? 1
          : name.includes(query)
            ? 2
            : item.detail.toLowerCase().includes(query)
              ? 3
              : 4
    }
    return items.filter((item) => rank(item) < 4).sort((a, b) => rank(a) - rank(b))
  }, [items, query])
}

export function ComposerMenu({
  trigger,
  matches,
  active,
  libraries,
  loading,
  failed,
  choose,
  close,
}: {
  trigger: Trigger
  matches: Suggestion[]
  active: number
  libraries: boolean
  loading: boolean
  failed: boolean
  choose: (item: Suggestion) => void
  close: () => void
}) {
  const { open, provider } = useEditor()
  const api = cloud || !!provider.apiId
  const heading = {
    '/': 'Commands',
    $: 'Skills',
    '@': libraries ? 'Media & extensions' : api ? 'Media and clips' : 'Media, clips & MCP',
  }
  const noResults = {
    '/': 'No matching commands.',
    $: 'No matching skills. Enable skills in Settings.',
    '@': libraries
      ? 'No matching media, clips or extensions.'
      : api
        ? 'No matches. Try a media name or “clip”.'
        : 'No matches. Try a media name, “clip” or “MCP”.',
  }

  const menu = useRef<HTMLElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const { symbol } = trigger
  const category = symbol === '$' ? 'skills' : 'mcp'
  useLayoutEffect(() => {
    const node = menu.current!
    const composer = node.parentElement!
    // The Android IME may resize the visual viewport separately from the page.
    function resize() {
      const top = composer.getBoundingClientRect().top - (window.visualViewport?.offsetTop || 0)
      node.style.maxHeight = Math.min(328, Math.max(96, top - 14)) + 'px'
    }
    const observer = new ResizeObserver(resize)
    observer.observe(composer)
    observer.observe(composer.closest('aside')!)
    window.visualViewport?.addEventListener('resize', resize)
    resize()
    return () => {
      observer.disconnect()
      window.visualViewport?.removeEventListener('resize', resize)
    }
  }, [])
  useLayoutEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active, matches])
  return (
    <section className="composer-menu" ref={menu} onMouseDown={(e) => e.preventDefault()}>
      <header>
        <strong>{heading[symbol]}</strong>
        <span className="spacer" />
        {symbol === '/' || (api && symbol === '@') ? (
          !mobile && <small>↑ ↓ &nbsp; Tab to insert</small>
        ) : (
          <button
            type="button"
            onClick={() => {
              close()
              open({ settings: category })
            }}
          >
            {symbol === '$' ? 'Manage skills' : 'Manage MCP'}
          </button>
        )}
        <button type="button" aria-label="Dismiss suggestions" onClick={close}>
          <X size={15} />
        </button>
      </header>
      {failed && symbol !== '/' && <small role="status">Couldn’t load extensions from the host.</small>}
      <div ref={list} id="composer-options" role="listbox" aria-label={heading[symbol]}>
        {matches.map((item, i) => {
          const Icon = item.icon || (item.action ? ArrowUpRight : WandSparkles)
          return (
            <button
              type="button"
              key={item.name}
              id={'composer-option-' + i}
              role="option"
              aria-selected={active === i}
              tabIndex={-1}
              title={item.name + ' · ' + item.detail}
              onClick={() => choose(item)}
            >
              {item.poster ? (
                <img loading="lazy" src={asset(item.poster)} alt="" />
              ) : (
                <i>
                  <Icon />
                </i>
              )}
              <span>
                <strong>{item.name}</strong>
                <small>{item.detail}</small>
              </span>
              {item.ref?.kind === 'server' && <b>MCP</b>}
            </button>
          )
        })}
        {!matches.length && (
          <p role="status">{loading && symbol !== '/' ? 'Loading…' : noResults[symbol]}</p>
        )}
      </div>
    </section>
  )
}
