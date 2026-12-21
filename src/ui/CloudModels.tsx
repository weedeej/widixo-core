import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ListFilter, LoaderCircle, RefreshCw, X } from 'lucide-react'
import {
  batchModelMessage,
  isOpenRouterBatch,
  openRouter,
  type CloudModelCatalog,
} from '../shared/cloud-provider'
import { optionsFor, type Choice, type ModelOptions } from '../shared/bridge'
import { invoke, useEditor } from './editor'
import { presentDialog } from './dialog-motion'
import { ComposerModelButton, ModelWarning } from './ModelWarning'
import './cloud-settings.css'

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Could not reach Widixo. Please try again.'
}

// The parent remounts this picker when credentials change. Late responses then
// belong to the old picker, while the user's own model ID stays in the form.
export function ModelPicker({
  label,
  model,
  change,
  loadDraft,
  onOptions,
}: {
  label: string
  model: string
  change: (id: string) => void
  loadDraft?: (form: HTMLFormElement) => Promise<string[]>
  onOptions?: (options: ModelOptions[]) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [models, setModels] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const matches = query ? models.filter((id) => id.toLowerCase().includes(query)) : models
  const visible = matches.slice(0, 100)
  const expanded = open && visible.length > 0

  useEffect(() => {
    if (expanded) list.current?.children[Math.max(0, active)]?.scrollIntoView({ block: 'nearest' })
  }, [expanded, active, query])

  // Only an explicit click may send credentials being edited in Settings.
  // A connected picker uses the signed-in account's saved provider.
  useEffect(() => {
    if (!loadDraft) void load()
  }, [])

  async function load() {
    const form = input.current?.form
    if (!form) return
    if (loadDraft) {
      const invalid = form.querySelector<HTMLInputElement>(
        'input:invalid:not([name=model], [name=apiKey])',
      )
      if (invalid) return invalid.reportValidity()
    }
    setLoading(true)
    setNotice('Loading models…')
    setModels([])
    setQuery('')
    setActive(-1)
    input.current?.focus()
    input.current?.select()
    setOpen(true)
    try {
      const result: string[] | CloudModelCatalog = await (loadDraft
        ? loadDraft(form)
        : invoke('cloud_active_models', onOptions ? { includeOptions: true } : {}))
      const ids = Array.isArray(result) ? result : result.models
      if (!Array.isArray(result)) onOptions?.(result.options)
      setModels(ids)
      setNotice(ids.length ? '' : 'No live models were listed. Enter a model ID manually.')
    } catch (error) {
      setNotice(message(error) + ' You can still enter a model ID.')
    } finally {
      setLoading(false)
    }
  }

  function close() {
    setOpen(false)
    setActive(-1)
    setQuery('')
  }

  function select(id: string) {
    change(id)
    if (loadDraft) close()
    else {
      setActive(-1)
      setQuery('')
    }
  }

  return (
    <div className="field cloud-model">
      <label htmlFor="cloud-model-id">{label}</label>
      <div className="cloud-model-controls">
        <input
          id="cloud-model-id"
          ref={input}
          name="model"
          role="combobox"
          aria-expanded={expanded}
          aria-controls={expanded ? 'cloud-model-list' : undefined}
          aria-autocomplete="list"
          aria-activedescendant={expanded && active >= 0 ? 'cloud-model-' + active : undefined}
          required
          value={model}
          placeholder={models.length ? 'Filter or enter an ID' : 'Enter a model ID'}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={loadDraft ? close : undefined}
          onChange={(event) => {
            change(event.target.value)
            setQuery(event.target.value.trim().toLowerCase())
            setActive(-1)
            setOpen(true)
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !models.length) return
            const key = event.key
            if (key === 'Escape' && open && loadDraft) {
              event.preventDefault()
              event.stopPropagation()
              close()
            } else if (visible.length && (key === 'ArrowDown' || key === 'ArrowUp')) {
              event.preventDefault()
              setOpen(true)
              const last = visible.length - 1
              setActive(
                key === 'ArrowUp' ? (active <= 0 ? last : active - 1) : active === last ? 0 : active + 1,
              )
            } else if (key === 'Enter' && expanded && active >= 0) {
              event.preventDefault()
              select(visible[active])
            }
          }}
        />
        <button type="button" className="btn" disabled={loading} onClick={load}>
          {loading ? <LoaderCircle className="spin" /> : loadDraft ? <ListFilter /> : <RefreshCw />}
          {loadDraft ? 'Load models' : 'Refresh'}
        </button>
      </div>
      <small role="status">
        {notice ||
          (models.length > 0 &&
            (!matches.length
              ? 'No match. You can use the ID you typed.'
              : matches.length > visible.length
                ? 'Showing 100 of ' + matches.length + ' models. Type to narrow the list.'
                : matches.length + (matches.length === 1 ? ' model' : ' models') + ' available.'))}
      </small>
      {expanded && (
        <div
          ref={list}
          id="cloud-model-list"
          className="cloud-model-list"
          role="listbox"
          aria-label="Available models"
          onMouseDown={(event) => event.preventDefault()}
        >
          {visible.map((id, index) => (
            <button
              key={id}
              id={'cloud-model-' + index}
              type="button"
              role="option"
              aria-selected={id === model}
              data-active={index === active}
              tabIndex={-1}
              onClick={() => select(id)}
            >
              {id}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

type ModelAction = {
  mode: 'session' | 'default'
  disabled: boolean
  onSaved?: () => void
}

export function CloudModelButton({ mode, disabled, onSaved }: ModelAction) {
  const { provider } = useEditor()
  const [show, setShow] = useState(false)
  const current = provider.activeModel || provider.defaultModel
  if (!provider.connected || !current || !provider.defaultModel) return null
  const session = mode === 'session'
  const title = session ? 'Switch model' : 'Change default model'
  return (
    <>
      {session ? (
        <ComposerModelButton label={title} disabled={disabled} onClick={() => setShow(true)} />
      ) : (
        <button
          type="button"
          className="btn"
          aria-haspopup="dialog"
          onKeyDown={(e) => e.stopPropagation()}
          disabled={disabled}
          onClick={() => setShow(true)}
        >
          {title}
        </button>
      )}
      {show && (
        <ModelDialog
          key={(provider.apiId ?? provider.label) + '/' + provider.defaultModel}
          mode={mode}
          title={title}
          current={session ? current : provider.defaultModel}
          disabled={disabled}
          onSaved={onSaved}
          close={() => setShow(false)}
        />
      )}
    </>
  )
}

function ModelDialog({
  mode,
  title,
  current,
  disabled,
  onSaved,
  close,
}: ModelAction & {
  title: string
  current: string
  close: () => void
}) {
  const { provider } = useEditor()
  const dialog = useRef<HTMLDialogElement>(null)
  const [model, setModel] = useState(current)
  const [error, report] = useState('')
  const [busy, wait] = useState(false)
  const session = mode === 'session'
  const locked = busy || disabled
  const initial = session ? optionsFor(provider, current) : undefined
  const [catalog, setCatalog] = useState<ModelOptions[]>()
  const [requestedEffort, setEffort] = useState<string>()
  const [requestedTier, setTier] = useState<string>()
  const selected = model.trim()
  const saved = selected === current ? initial : undefined
  const options = catalog ? catalog.find((item) => item.model === selected) : saved
  const effort =
    options?.efforts.find((c) => c.id === (requestedEffort ?? saved?.defaultEffort))?.id || ''
  const serviceTier =
    options?.tiers.find((c) => c.id === (requestedTier ?? saved?.defaultTier))?.id || ''
  const changed =
    model.trim() !== current ||
    effort !== (initial?.defaultEffort || '') ||
    serviceTier !== (initial?.defaultTier || '')
  function choice(
    label: string,
    items: Choice[],
    value: string,
    select: (value: string) => void,
    fallback?: string,
  ) {
    if (!items.length) return null
    const defaultName = catalog && items.find((item) => item.id === fallback)?.name
    return (
      <label className="field">
        {label}
        <select value={value} onChange={(e) => select(e.target.value)}>
          <option value="">Provider default{defaultName && ' · ' + defaultName}</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
    )
  }
  useLayoutEffect(() => presentDialog(dialog.current!), [])

  async function save(id: string) {
    if (locked) return
    if (provider.label === new URL(openRouter).host && isOpenRouterBatch(openRouter, id))
      return report(batchModelMessage)
    report('')
    wait(true)
    try {
      await invoke(session ? 'cloud_select_model' : 'cloud_default_model', {
        model: id,
        ...(session && id && options && { effort, serviceTier }),
      })
      onSaved?.()
      close()
    } catch (e) {
      report(message(e))
      wait(false)
    }
  }

  return createPortal(
    <dialog
      ref={dialog}
      className={session ? 'cloud-model-dialog composer-model' : 'cloud-model-dialog'}
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (!busy && e.target === dialog.current) close()
      }}
    >
      <form
        className="dialog-inner cloud-provider"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          if (model.trim() && changed) void save(model.trim())
        }}
      >
        <div className="dialog-title">
          <h2>{title}</h2>
          <button
            className="icon"
            type="button"
            disabled={busy}
            onClick={close}
            aria-label="Close model picker"
          >
            <X />
          </button>
        </div>
        {session && <ModelWarning model={model.trim()} />}
        <p>
          {session ? (
            <>
              Use a different model for this session. Your default is{' '}
              <strong>{provider.defaultModel}</strong>.
            </>
          ) : (
            <>Choose a default for future sessions. Testing the new model may use paid tokens.</>
          )}
        </p>
        <fieldset disabled={locked}>
          <ModelPicker
            label={session ? 'Model ID' : 'Default model'}
            model={model}
            onOptions={session ? setCatalog : undefined}
            change={(id) => {
              setModel(id)
              if (id.trim() !== model.trim()) {
                setEffort(undefined)
                setTier(undefined)
              }
              report('')
            }}
          />
          {options && choice('Reasoning', options.efforts, effort, setEffort, options.defaultEffort)}
          {options && choice('Speed', options.tiers, serviceTier, setTier, options.defaultTier)}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="actions end">
          {session && (
            <button
              className="btn"
              type="button"
              onClick={() => save('')}
              disabled={
                locked ||
                (current === provider.defaultModel && !initial?.defaultEffort && !initial?.defaultTier)
              }
            >
              Use default
            </button>
          )}
          <div className="spacer" />
          <button className="btn" type="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={locked || !model.trim() || !changed}>
            {busy && <LoaderCircle className="spin" />}
            {session ? 'Use model' : 'Test and save'}
          </button>
        </div>
      </form>
    </dialog>,
    document.querySelector('.app') ?? document.body,
  )
}
