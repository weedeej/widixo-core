import { useState } from 'react'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import { changeModel, optionsFor, type Choice, type Inference } from '../shared/bridge'
import { useEditor } from './editor'
import { ModelWarning } from './ModelWarning'

function choose(choices: Choice[] | undefined, id?: string) {
  return choices?.find((c) => c.id === id)
}

export function InferenceButton() {
  const { settings, provider, progress, open } = useEditor()
  const options = optionsFor(provider, settings.model)
  const effort = choose(options?.efforts, settings.effort || options?.defaultEffort)
  const speed = choose(options?.tiers, settings.serviceTier || options?.defaultTier)
  const reasoning = effort?.name || settings.effort
  const tier = speed?.name || (settings.serviceTier === 'default' ? 'Standard' : settings.serviceTier)
  return (
    <button
      className="inference"
      disabled={!!progress}
      aria-haspopup="dialog"
      title="Model, reasoning and speed"
      onClick={() => open(provider.connected ? 'inference' : 'settings')}
    >
      <SlidersHorizontal />
      <span>
        <strong>{settings.model || provider.defaultModel || 'CLI default'}</strong>
        <small>
          {reasoning || tier
            ? (reasoning || 'CLI default') + ' · ' + (tier || 'CLI default')
            : 'Reasoning and speed inherited'}
        </small>
      </span>
      <ChevronDown size={13} />
    </button>
  )
}

export function InferenceSettings({
  composer,
  saving,
  setSaving,
}: {
  composer: boolean
  saving: boolean
  setSaving: (value: boolean) => void
}) {
  const { provider, settings, run, progress, open } = useEditor()
  const [draft, setDraft] = useState<Inference>(() => ({
    model: settings.model,
    effort: settings.effort,
    serviceTier: settings.serviceTier,
  }))
  const options = optionsFor(provider, draft.model)
  async function save() {
    if (saving || progress) return
    setSaving(true)
    const saved = await run('save_inference', {
      model: draft.model,
      effort: draft.effort ?? '',
      serviceTier: draft.serviceTier ?? '',
    })
    setSaving(false)
    if (saved) open()
  }
  function field(
    label: string,
    key: 'model' | 'effort' | 'serviceTier',
    choices: Choice[],
    fallback?: string,
  ) {
    const value = draft[key] || ''
    const current = choose(choices, value || fallback)
    const unavailable = value && !current
    return (
      <label className="field">
        {label}
        <select
          aria-label={label}
          value={value}
          disabled={saving || !!progress || (!value && !choices.length)}
          onChange={(e) => {
            const next = e.target.value
            setDraft((prev) =>
              key === 'model' ? changeModel(provider, prev, next) : { ...prev, [key]: next },
            )
          }}
        >
          <option value="">
            CLI default{fallback && ' · ' + (choose(choices, fallback)?.name || fallback)}
          </option>
          {unavailable && (
            <option value={value} disabled>
              {value} · unavailable
            </option>
          )}
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {current?.description && <small>{current.description}</small>}
      </label>
    )
  }
  return (
    <>
      {composer && <ModelWarning model={draft.model} />}
      {field(
        'Codex model',
        'model',
        provider.models.map((id) => ({ id, name: id })),
        provider.defaultModel,
      )}
      {field('Reasoning', 'effort', options?.efforts ?? [], options?.defaultEffort)}
      {field(
        'Speed tier',
        'serviceTier',
        options?.tiers ?? [{ id: 'default', name: 'Standard' }],
        options?.defaultTier,
      )}
      <p>
        {options
          ? 'Saved choices apply to the next request on either device. Faster tiers may use more of your allowance.'
          : 'Model options unavailable. Refresh Codex in Settings and check that both devices are up to date.'}
      </p>
      <div className="actions end">
        <button className="btn" disabled={saving} onClick={() => open()}>
          Cancel
        </button>
        {provider.connected ? (
          <button className="primary" disabled={saving || !!progress} onClick={save}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        ) : (
          <button className="primary" onClick={() => open({ settings: 'assistant' })}>
            Settings
          </button>
        )}
      </div>
    </>
  )
}
