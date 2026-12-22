import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ArrowUp, Film, Plug, Plus, Puzzle, Square, X } from 'lucide-react'
import type { Reference } from '../shared/extensions'
import {
  draftReferences,
  hasMentions,
  mention,
  parseReferences,
  referenceOptions,
  removeMention,
  replaceTrigger,
  triggerAt,
  type Trigger,
} from '../shared/composer'
import { mobile, useEditor } from './editor'
import { CloudModelButton } from './CloudModels'
import { ComposerModelButton } from './ModelWarning'
import { chatText } from './chatText'
import { commandsFor, ComposerMenu, useSuggestions, type Suggestion } from './ComposerMenu'
import { useCatalog } from './useCatalog'
import { cloud, localDesktop } from './cloud-mode'
import './composer.css'

export const emptyDraft = { prompt: '', selected: [] as Reference[] }
const maxLength = 16000

function CommandButton({
  disabled,
  start,
  libraries,
}: {
  disabled: boolean
  start: (symbol: Trigger['symbol']) => void
  libraries: boolean
}) {
  const { provider } = useEditor()
  const api = cloud || (!localDesktop && !!provider.apiId)
  const triggers = [
    ['/', 'Commands'],
    ['$', 'Mention a skill'],
    [
      '@',
      libraries
        ? 'Mention media, clips or extensions'
        : api
          ? 'Mention media or a clip'
          : 'Mention media, a clip or an MCP server',
    ],
  ] as const
  const [expanded, expand] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (disabled) expand(false)
    else if (expanded) menu.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [expanded, disabled])

  return (
    <div
      className="composer-triggers"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) expand(false)
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape' && expanded) {
          e.preventDefault()
          expand(false)
          button.current?.focus({ preventScroll: true })
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
        e.preventDefault()
        if (!menu.current) return expand(true)
        const items = Array.from(menu.current.querySelectorAll('button'))
        const i = items.indexOf(document.activeElement as HTMLButtonElement)
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : i + (e.key === 'ArrowDown' ? 1 : -1)
        items[(next + items.length) % items.length].focus()
      }}
    >
      <button
        ref={button}
        type="button"
        className="icon"
        title="Commands and mentions"
        aria-label="Commands and mentions"
        aria-expanded={expanded}
        aria-haspopup="menu"
        disabled={disabled}
        onClick={() => expand(!expanded)}
      >
        <Plus />
      </button>
      {expanded && (
        <div ref={menu} role="menu" aria-label="Commands and mentions">
          {triggers.map(([symbol, label]) => (
            <button
              key={symbol}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-label={label}
              aria-haspopup="listbox"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                expand(false)
                start(symbol)
              }}
            >
              <span>{symbol}</span>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Composer({
  draft,
  setDraft,
  pending,
  input,
  send,
}: {
  draft: typeof emptyDraft
  setDraft: (draft: typeof emptyDraft) => void
  pending: boolean
  input: RefObject<HTMLTextAreaElement | null>
  send: (prompt: string, references: Reference[]) => void
}) {
  const { project, clip, run, progress, provider, open, notify, mediaSelection, setMediaSelection } =
    useEditor()
  const api = cloud || (!localDesktop && !!provider.apiId)
  const modelLabel = api ? 'Connect provider' : 'Model, reasoning and speed'
  const steering = !!progress?.steerId
  const names = useMemo(() => new Map(project.media.map((m) => [m.id, m.name])), [project.media])
  const { prompt, selected } = draft
  const stop = !!progress && (pending || !steering || !prompt.trim())
  const sources = steering ? [] : mediaSelection
  const selectedClip = steering ? undefined : clip
  const { catalog: available, status, reload } = useCatalog()
  const catalog = useMemo(() => (api ? { ...available, servers: [] } : available), [api, available])
  const options = useMemo(() => referenceOptions(project, catalog), [project, catalog])
  const refs = useMemo(() => draftReferences(prompt, options, selected), [prompt, options, selected])
  const [trigger, setTrigger] = useState<Trigger>()
  const [index, setIndex] = useState(0)
  const commands = commandsFor(steering, api)
  const matches = useSuggestions(trigger, options, catalog, commands)
  const active = Math.min(index, Math.max(0, matches.length - 1))
  const caret = useRef<number | null>(null)
  const context = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (context.current) context.current.scrollLeft = context.current.scrollWidth
  }, [refs.length])
  // A button temporarily inserts a marker. Dismissing the picker before
  // typing or selecting should restore the exact text, including whitespace.
  const beforePicker = useRef<{ draft: typeof emptyDraft; at: number } | null>(null)
  useLayoutEffect(() => {
    if (caret.current === null || !input.current) return
    input.current.setSelectionRange(caret.current, caret.current)
    caret.current = null
  }, [draft, input])

  function update(text: string, cursor: number, suggest: boolean, picked?: Reference) {
    beforePicker.current = null
    if (text.length > maxLength) return notify('The message is too long to insert that item.')
    const keep = picked ? [...refs, picked] : refs
    const next = draftReferences(text, options, keep)
    setDraft({ prompt: text, selected: next })
    setIndex(0)
    const at = suggest ? triggerAt(text, cursor, !!catalog.libraries) : undefined
    setTrigger(at)
  }
  function insert(text: string, cursor: number, suggest = false, picked?: Reference) {
    input.current?.focus({ preventScroll: true })
    caret.current = cursor
    update(text, cursor, suggest, picked)
  }
  function start(symbol: Trigger['symbol']) {
    const field = input.current!
    const original = beforePicker.current || { draft, at: field.selectionStart }
    const before = original.draft.prompt.slice(0, original.at)
    const after = original.draft.prompt.slice(original.at)
    const prefix = before + (before && !/\s$/.test(before) ? ' ' : '') + symbol
    const text = prefix + (after && !/^\s/.test(after) ? ' ' : '') + after
    insert(text, prefix.length, true)
    if (text.length <= maxLength) beforePicker.current = original
  }
  function dismiss() {
    setTrigger(undefined)
    if (beforePicker.current) {
      caret.current = beforePicker.current.at
      setDraft(beforePicker.current.draft)
      beforePicker.current = null
    }
  }
  function choose(item: Suggestion, at = trigger) {
    if (!at || pending) return
    const text = item.ref ? mention(item.ref) : item.preset || ''
    const result = replaceTrigger(prompt, at, text)
    if (item.action) {
      if (beforePicker.current) dismiss()
      else update(result.prompt, result.caret, false)
      open(item.action)
    } else insert(result.prompt, result.caret, false, item.ref)
  }
  function submit() {
    if (pending || !prompt.trim()) return
    if (beforePicker.current) return dismiss()
    // Send and desktop Enter both handle complete slash commands locally.
    const command = commands.find((item) => item.name === prompt.trim().toLowerCase())
    if (command) {
      choose(command, { symbol: '/', start: 0, end: prompt.length, query: '' })
      return
    }
    if (progress && !steering) return
    if (status !== 'loaded' && hasMentions(prompt)) {
      if (status === 'failed') void reload()
      return notify(
        cloud
          ? 'Loading skills. Check the mentions before sending again.'
          : 'Loading extensions. Check the mentions before sending again.',
      )
    }
    try {
      const references = parseReferences(prompt, options, refs)
      setTrigger(undefined)
      send(prompt, references)
    } catch (e) {
      notify((e as Error).message)
    }
  }
  return (
    <div className="compose">
      {trigger && !pending && (
        <ComposerMenu
          {...{ trigger, matches, active, choose }}
          libraries={!!catalog.libraries}
          loading={status === 'loading'}
          failed={status === 'failed'}
          close={dismiss}
        />
      )}
      {(selectedClip || refs.length > 0 || sources.length > 0) && (
        <div className="composer-context" ref={context}>
          {sources.map((id, i) => (
            <button
              key={id}
              type="button"
              className="composer-chip"
              disabled={pending}
              aria-label={'Remove selection ' + (i + 1) + ' ' + names.get(id)}
              onClick={() => setMediaSelection(sources.filter((key) => key !== id))}
            >
              <b>{i + 1}</b>
              <span>{names.get(id)}</span>
              <X size={12} />
            </button>
          ))}
          {selectedClip && (
            <span className="context-chip">
              <Film />
              {chatText(selectedClip.text || names.get(selectedClip.mediaId || '') || '') ||
                'Selected clip'}
            </span>
          )}
          {refs.map((ref) => {
            const stale = !options.some(
              (r) => r.kind === ref.kind && r.id === ref.id && r.label === ref.label,
            )
            const label = (ref.kind === 'skill' ? '$' : '@') + ref.label
            const name =
              (ref.kind === 'server' ? 'MCP server ' : ref.kind === 'library' ? 'UI library ' : '') +
              label
            return (
              <button
                key={label}
                disabled={pending}
                type="button"
                className="composer-chip"
                data-stale={(stale && status !== 'loading') || undefined}
                title={(stale ? 'Unavailable · ' : '') + 'Remove ' + name}
                aria-label={'Remove ' + name}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const text = removeMention(prompt, ref)
                  insert(text, text.length)
                }}
              >
                {ref.kind === 'server' && (
                  <>
                    <Plug size={13} /> MCP
                  </>
                )}
                {ref.kind === 'library' && <Puzzle size={13} />}
                <span>{label}</span>
                <X size={12} />
              </button>
            )
          })}
        </div>
      )}
      <textarea
        rows={mobile ? 2 : 3}
        enterKeyHint={mobile ? 'enter' : undefined}
        maxLength={maxLength}
        aria-label={api ? 'Message Assistant' : 'Message Codex'}
        aria-autocomplete="list"
        aria-controls={trigger ? 'composer-options' : undefined}
        aria-activedescendant={trigger && matches.length ? 'composer-option-' + active : undefined}
        readOnly={pending}
        placeholder={steering ? (api ? 'Message Assistant…' : 'Message Codex…') : 'Ask for an edit…'}
        ref={input}
        value={prompt}
        onFocus={reload}
        onBlur={dismiss}
        onChange={(e) => update(e.target.value, e.target.selectionStart, true)}
        onSelect={(e) => {
          if (
            trigger &&
            (e.currentTarget.selectionEnd !== trigger.end ||
              e.currentTarget.selectionStart !== trigger.end)
          ) {
            beforePicker.current = null
            setTrigger(undefined)
          }
        }}
        onKeyDown={(e) => {
          if (pending || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
          // Mobile keyboards send Enter for New Line, including while suggestions are open.
          if (mobile && e.key === 'Enter') return
          if (trigger && e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            dismiss()
            return
          }
          if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
          if (trigger && matches.length) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setIndex((active + (e.key === 'ArrowUp' ? -1 : 1) + matches.length) % matches.length)
              return
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              choose(matches[active])
              return
            }
          }
          if (e.key === 'Enter') {
            e.preventDefault()
            if (trigger) dismiss()
            else submit()
          }
        }}
      />
      <div className="composer-toolbar">
        <CommandButton disabled={pending} start={start} libraries={!!catalog.libraries} />
        {api && provider.connected && provider.defaultModel ? (
          <CloudModelButton mode="session" disabled={pending || !!progress} />
        ) : (
          <ComposerModelButton
            label={modelLabel}
            disabled={pending || !!progress}
            onClick={() =>
              open(
                !cloud && !localDesktop && provider.accountProviders && !provider.connected
                  ? { settings: 'assistant' }
                  : 'composer-model',
              )
            }
          />
        )}
        <div className="spacer" />
        <button
          type="button"
          className="send"
          disabled={!stop && (pending || !prompt.trim())}
          onMouseDown={(e) => e.preventDefault()}
          onClick={stop ? () => run('cancel') : submit}
          aria-label={stop ? 'Stop' : 'Send'}
          title={stop ? 'Stop' : 'Send'}
        >
          {stop ? <Square size={14} fill="currentColor" /> : <ArrowUp />}
        </button>
      </div>
    </div>
  )
}
