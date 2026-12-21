import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, KeyRound, LoaderCircle, LogOut, Plus, Trash2, Pencil } from 'lucide-react'
import {
  batchModelMessage,
  defaultAuth,
  isOpenRouterBatch,
  openAI,
  openRouter,
  supportsHosting,
  type CloudConnection,
  type ProviderDirectory,
} from '../shared/cloud-provider'
import type { CloudAccount } from '../shared/cloud-provider'
import { detectCapabilities } from '../shared/capabilities'
import { invoke, useEditor } from './editor'
import { CloudModelButton, ModelPicker } from './CloudModels'
import './cloud-settings.css'

const presets = new Map([
  [openAI, 'OpenAI'],
  [openRouter, 'OpenRouter'],
])

function failure(error: unknown) {
  return error instanceof Error ? error.message : 'Could not reach Widixo. Please try again.'
}

// Keep credentials in password fields only. A destination change invalidates
// every value, even when the optional headers panel is collapsed.
function clearSecrets(form: HTMLFormElement) {
  form.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach((input) => {
    input.value = ''
  })
}

function credentials(data: FormData) {
  const values = data.getAll('headerValue')
  return {
    baseUrl: String(data.get('baseUrl')).trim(),
    apiKey: String(data.get('apiKey')).trim(),
    authHeader: String(data.get('authHeader')).trim(),
    authPrefix: String(data.get('authPrefix')).trim(),
    headers: data.getAll('headerName').map((name, i) => ({
      name: String(name).trim(),
      value: String(values[i]).trim(),
    })),
  }
}

function Destination({
  providers,
  url,
  change,
}: {
  providers: string[]
  url: string
  change: (next: string, preset?: boolean) => void
}) {
  return (
    <div className="field">
      <div className="cloud-presets">
        <label htmlFor="cloud-base-url">Base URL</label>
        {providers.map((value) => (
          <button
            key={value}
            type="button"
            title={value}
            aria-pressed={url.trim().replace(/\/+$/, '') === value}
            onClick={() => change(value, true)}
          >
            {presets.get(value) ?? value}
          </button>
        ))}
      </div>
      <input
        id="cloud-base-url"
        name="baseUrl"
        type="url"
        required
        value={url}
        onChange={(e) => change(e.target.value)}
        placeholder="https://provider.example/v1"
        autoCapitalize="none"
        spellCheck={false}
      />
    </div>
  )
}

function Authentication({
  info,
  invalidate,
  retain,
  requireCredentials,
}: {
  requireCredentials: () => void
  info: Pick<CloudConnection, 'headerNames' | 'authHeader' | 'authPrefix'>
  invalidate: () => void
  retain: boolean
}) {
  const [rows, setRows] = useState(() => info.headerNames.map((name, id) => ({ name, id })))
  const next = useRef(rows.length)
  const [open, setOpen] = useState(
    rows.length > 0 ||
      info.authHeader !== defaultAuth.authHeader ||
      info.authPrefix !== defaultAuth.authPrefix,
  )
  return (
    <div className="cloud-auth" onChange={invalidate}>
      <button
        type="button"
        className="cloud-auth-toggle"
        aria-label="Authentication & headers"
        aria-expanded={open}
        aria-controls="cloud-headers"
        onClick={() => setOpen(!open)}
      >
        <ChevronDown size={14} /> Authentication &amp; headers
        {!!rows.length && <span>{rows.length}</span>}
      </button>
      <div
        id="cloud-headers"
        className="cloud-headers"
        hidden={!open}
        onInvalid={(event) => {
          if (!open) {
            event.preventDefault()
            setOpen(true)
            const input = event.target as HTMLInputElement
            requestAnimationFrame(() => input.reportValidity())
          }
        }}
      >
        <div className="cloud-auth-fields">
          <label className="field">
            Authentication header
            <input
              name="authHeader"
              onChange={requireCredentials}
              defaultValue={info.authHeader}
              required
              autoCapitalize="none"
              spellCheck={false}
            />
          </label>
          <label className="field">
            Prefix
            <input
              name="authPrefix"
              onChange={requireCredentials}
              defaultValue={info.authPrefix}
              placeholder="None"
              autoCapitalize="none"
              spellCheck={false}
            />
          </label>
        </div>
        <small>
          For a raw key, use <code>x-api-key</code> and leave Prefix blank.
        </small>

        {rows.map(({ id, name }, index) => (
          <div key={id} className="cloud-header-row">
            <input
              name="headerName"
              aria-label={'Header name ' + (index + 1)}
              placeholder="Header name"
              autoCapitalize="none"
              spellCheck={false}
              defaultValue={name}
              onChange={(event) => {
                const value = event.currentTarget.value
                setRows(rows.map((row) => (row.id === id ? { ...row, name: value } : row)))
              }}
              required
              autoFocus={!name}
            />
            <input
              name="headerValue"
              aria-label={'Header value ' + (index + 1)}
              type="password"
              autoComplete="off"
              placeholder={
                retain && info.headerNames.includes(name.trim()) ? 'Keep saved value' : 'Value'
              }
              required={!retain || !info.headerNames.includes(name.trim())}
            />
            <button
              type="button"
              className="icon danger"
              aria-label={'Remove header ' + (index + 1)}
              onClick={() => {
                invalidate()
                setRows(rows.filter((row) => row.id !== id))
              }}
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn"
          disabled={rows.length >= 8}
          onClick={() => {
            invalidate()
            setRows([...rows, { id: next.current++, name: '' }])
          }}
        >
          <Plus size={14} /> Add header
        </button>
      </div>
    </div>
  )
}

// A custom provider can support direct video input. Only the broker can verify
// that at runtime. Known client-only routes never need original file consent.
function originalMedia(baseUrl: string, model: string, vision: boolean, audio?: boolean) {
  if (!baseUrl || !model || !audio) return
  const caps = detectCapabilities({ baseUrl, model })
  const video = vision && (caps.videoReadServer === 'supported' || caps.videoInput !== 'unsupported')
  if (supportsHosting(baseUrl, 'audio', model) && caps.audioInput === 'supported')
    return video ? 'video and audio' : 'audio'
  if (video) return 'video'
}

export function CloudProviderSettings() {
  const { provider, progress } = useEditor()
  const [directory, setDirectory] = useState<ProviderDirectory>()
  const [draft, setDraft] = useState<CloudConnection & { id?: string }>()
  const [removing, remove] = useState<string>()
  const [error, report] = useState('')
  const [busy, wait] = useState(false)
  const [revision, refresh] = useState(0)
  const locked = busy || !!progress
  useEffect(() => {
    let live = true
    invoke('cloud_status')
      .then((info: ProviderDirectory) => {
        if (live) setDirectory(info)
      })
      .catch((e) => {
        if (live) report(failure(e))
      })
    return () => {
      live = false
    }
  }, [revision, provider.apiId, provider.defaultModel])
  async function apply(tool: string, id: string) {
    if (locked) return
    wait(true)
    report('')
    try {
      await invoke(tool, { id })
      remove(undefined)
      refresh((n) => n + 1)
    } catch (e) {
      report(failure(e))
    } finally {
      wait(false)
    }
  }
  function close() {
    report('')
    setDraft(undefined)
    refresh((n) => n + 1)
  }
  if (!directory)
    return error ? (
      <>
        <p role="alert">{error}</p>
        <button
          className="btn"
          onClick={() => {
            report('')
            refresh((n) => n + 1)
          }}
        >
          Retry
        </button>
      </>
    ) : (
      <p role="status">Checking your connection…</p>
    )
  if (directory.restoreError) return <p role="alert">{directory.restoreError}</p>
  const empty: CloudConnection = {
    connected: false,
    providers: directory.providers,
    baseUrl: directory.providers[0],
    model: '',
    vision: false,
    audio: false,
    headerNames: [],
    ...defaultAuth,
  }
  if (draft || (window.widixo.cloud && !directory.saved.length)) {
    return (
      <ProviderForm key={draft?.id ?? 'new'} info={draft ?? empty} close={close} canCancel={!!draft} />
    )
  }
  return (
    <>
      {directory.saved.map((item) => {
        const active = item.id === directory.selectedId
        const label = presets.get(item.baseUrl) ?? item.baseUrl
        const name =
          directory.saved.filter((other) => other.baseUrl === item.baseUrl && other.model === item.model)
            .length > 1
            ? label + ' · ' + item.id.slice(0, 8)
            : label
        const shared = [item.vision && 'sampled frames', item.audio && 'audio samples']
          .filter(Boolean)
          .join(' and ')
        const originals =
          item.originals && originalMedia(item.baseUrl, item.model, item.vision, item.audio)
        return (
          <div key={item.id} className="provider-item">
            <div className="info-row cloud-connection">
              <i className={active ? 'online' : ''} />
              <span>
                <strong>{name}</strong>
                <small>{item.model}</small>
              </span>
              {active ? (
                'Active'
              ) : (
                <button className="btn" disabled={locked} onClick={() => apply('cloud_use', item.id)}>
                  Use
                </button>
              )}
              <button
                className="icon"
                title="Edit provider"
                aria-label={'Edit ' + name}
                disabled={locked}
                onClick={() => {
                  remove(undefined)
                  setDraft({ ...item, providers: directory.providers, connected: true })
                }}
              >
                <Pencil size={15} />
              </button>
              <button
                className="icon danger"
                title="Remove provider"
                aria-label={'Remove ' + name}
                disabled={locked}
                onClick={() => remove(item.id)}
              >
                <Trash2 size={15} />
              </button>
            </div>
            {removing === item.id ? (
              <>
                <p role="alert">
                  Remove {name} and its saved credentials from your account on all devices?
                </p>
                <div className="actions wrap">
                  <button className="btn" disabled={busy} onClick={() => remove(undefined)}>
                    Cancel
                  </button>
                  <button
                    className="btn danger"
                    disabled={locked}
                    onClick={() => apply('cloud_disconnect', item.id)}
                  >
                    Remove provider
                  </button>
                </div>
              </>
            ) : (
              active && (
                <>
                  <p>
                    {originals
                      ? `Your provider receives project context and samples. Only the default model can receive original ${originals} files.`
                      : `Your provider receives project context${shared ? ' along with ' + shared : ' only'}.`}
                  </p>
                  <CloudModelButton
                    mode="default"
                    disabled={locked}
                    onSaved={() => refresh((n) => n + 1)}
                  />
                </>
              )
            )}
          </div>
        )
      })}
      {error && <p role="alert">{error}</p>}
      <div className="actions wrap">
        <button
          type="button"
          className="btn"
          disabled={locked}
          onClick={() => {
            remove(undefined)
            setDraft(empty)
          }}
        >
          <Plus size={15} /> Add provider
        </button>
      </div>
    </>
  )
}

function ProviderForm({
  info,
  close,
  canCancel,
}: {
  info: CloudConnection & { id?: string }
  close: () => void
  canCancel: boolean
}) {
  const { progress } = useEditor()
  const [presetRevision, resetPreset] = useState(0)
  const [catalogRevision, resetCatalog] = useState(0)
  const [model, setModel] = useState(info.model)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const [newDestination, changeDestination] = useState(false)
  const [url, setUrl] = useState(info.baseUrl)
  const [vision, allowVideo] = useState(info.vision)
  const [audio, allowAudio] = useState(!!info.audio)
  const [originals, allowOriginals] = useState(!!info.originals)
  const baseUrl = URL.canParse(url) ? new URL(url).href.replace(/\/+$/, '') : ''
  const available = originalMedia(baseUrl, model.trim(), true, true)
  const allowed = originalMedia(baseUrl, model.trim(), vision, audio)
  const retain = !!info.id && !newDestination
  const form = useRef<HTMLFormElement>(null)
  const locked = busy || !!progress
  function invalidate() {
    resetCatalog((n) => n + 1)
    report('')
  }
  async function connect(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (locked) return
    const data = new FormData(e.currentTarget)
    const auth = credentials(data)
    const modelId = String(data.get('model')).trim()
    if (isOpenRouterBatch(auth.baseUrl, modelId)) return report(batchModelMessage)
    if (!auth.apiKey && !retain) return report('Enter an API key for this provider.')
    clearSecrets(e.currentTarget)
    invalidate()
    wait(true)
    try {
      await invoke(info.id ? 'cloud_update' : 'cloud_connect', {
        ...(info.id && { id: info.id }),
        ...auth,
        model: modelId,
        vision,
        audio,
        originals: !!allowed && originals,
      })
      close()
    } catch (e) {
      report(failure(e))
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <p>
        Choose a public HTTPS endpoint and a model with tool calling. Widixo tries{' '}
        <code>/responses</code> first, then <code>/chat/completions</code> if unavailable.
      </p>
      <form ref={form} method="post" className="cloud-provider" onSubmit={connect} autoComplete="off">
        <fieldset disabled={locked}>
          <Destination
            providers={info.providers}
            url={url}
            change={(next, preset) => {
              if (url === next) return
              setUrl(next)
              changeDestination(true)
              if (form.current) clearSecrets(form.current)
              allowVideo(false)
              allowAudio(false)
              allowOriginals(false)
              if (preset) resetPreset((value) => value + 1)
              setModel('')
              invalidate()
            }}
          />
          <label className="field">
            API key
            <input
              name="apiKey"
              type="password"
              required={!retain}
              placeholder={retain ? 'Keep saved key' : 'Paste key'}
              autoComplete="off"
              spellCheck={false}
              onChange={invalidate}
            />
          </label>
          <Authentication
            key={'auth-' + presetRevision}
            info={presetRevision ? { ...defaultAuth, headerNames: [] } : info}
            invalidate={invalidate}
            retain={retain}
            requireCredentials={() => changeDestination(true)}
          />
          <ModelPicker
            key={'models-' + catalogRevision}
            label="Default model"
            model={model}
            loadDraft={(form) => {
              const auth = credentials(new FormData(form))
              return retain && !auth.apiKey
                ? invoke('cloud_active_models', { id: info.id })
                : invoke('cloud_models', auth)
            }}
            change={(id) => {
              if (id.trim() !== model.trim()) allowOriginals(false)
              setModel(id)
              report('')
            }}
          />
          <div className="cloud-analysis">
            <label className="media-sharing">
              <input
                type="checkbox"
                name="vision"
                checked={vision}
                onChange={(e) => {
                  allowVideo(e.target.checked)
                  allowOriginals(false)
                }}
              />
              Allow video analysis
            </label>
            <label className="media-sharing">
              <input
                type="checkbox"
                name="audio"
                checked={audio}
                onChange={(e) => {
                  allowAudio(e.target.checked)
                  allowOriginals(false)
                }}
              />
              Allow audio analysis
            </label>
            {available && (
              <label
                className="media-sharing"
                title={
                  allowed
                    ? undefined
                    : available === 'video'
                      ? 'Enable video and audio analysis to upload original videos.'
                      : 'Enable audio analysis to upload original files.'
                }
              >
                <input
                  type="checkbox"
                  name="originals"
                  disabled={!allowed}
                  checked={!!allowed && originals}
                  onChange={(e) => allowOriginals(e.target.checked)}
                />
                Allow uploads of original {allowed ?? available} files for this model when supported
              </label>
            )}
          </div>
          <p>
            Widixo sends your credentials to this provider and encrypts them on the server for your
            signed-in devices. Testing may incur charges.
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="actions end">
            {canCancel && (
              <button type="button" className="btn" onClick={close}>
                Cancel
              </button>
            )}
            <button className="primary" type="submit">
              {busy ? <LoaderCircle className="spin" /> : <KeyRound />}
              {busy ? 'Testing…' : info.id ? 'Test and save' : 'Test and connect'}
            </button>
          </div>
        </fieldset>
      </form>
    </>
  )
}

export function CloudPrivacy() {
  return (
    <>
      <h4>Local media and rendering</h4>
      <p>
        Your device stores and renders media locally. Project metadata, edits and chat sync to your
        account. Relink original files on another device.
      </p>
      <h4>What your provider receives</h4>
      <p>
        Assistant requests can include prompts, selected skill instructions, recent messages, project and
        file names, notes, analysis, timeline information and tool results. Delegated work sends
        additional requests to the same model. Video analysis can share images and silent clips. Audio
        analysis can share sound excerpts. With separate permission for the default model, Widixo can
        send entire files to this provider, including metadata and audio, even for a short selection.
        Original videos require both video and audio analysis. Changing the default model clears
        permission to upload originals.
      </p>
      <p>Your provider’s pricing and data policies apply to these requests.</p>
      <h4>API key and headers</h4>
      <p>
        Loading models and testing a connection send your key and headers to the provider you choose.
        After a successful test, Widixo encrypts them on the server for future visits. Signing out keeps
        your providers saved. Use Remove provider to delete a connection from your account.
      </p>
    </>
  )
}

export function CloudWorkspaceSettings() {
  const { progress } = useEditor()
  const [account, setAccount] = useState<CloudAccount>()
  const [confirming, confirm] = useState(false)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  useEffect(() => {
    invoke('cloud_account')
      .then(setAccount)
      .catch((e) => report(failure(e)))
  }, [])
  async function perform(action: 'cloud_logout' | 'cloud_delete') {
    if (busy || (action === 'cloud_delete' && progress)) return
    wait(true)
    report('')
    try {
      await invoke(action)
    } catch (e) {
      report(failure(e))
      wait(false)
    }
  }
  return (
    <>
      <h4>Account</h4>
      <div className="info-row cloud-account">
        <span>
          <strong>{account?.email}</strong>
          {account && (
            <small>
              {account.method === 'openai'
                ? 'ChatGPT'
                : account.method === 'google'
                  ? 'Google'
                  : 'Email and password'}
            </small>
          )}
        </span>
        <button className="btn" disabled={busy} onClick={() => perform('cloud_logout')}>
          <LogOut /> Sign out
        </button>
      </div>
      <p>Sign in with the same account to return to your projects and saved providers.</p>
      <h4>Storage limits</h4>
      <p>
        Browser storage depends on available device space. Keep your original files. Clearing site data
        removes local copies.
      </p>
      <h4>Delete workspace</h4>
      <p>
        This permanently removes all synced projects, this browser’s local media, conversations and saved
        provider credentials. Your account stays open with an empty workspace.
      </p>
      {confirming ? (
        <>
          <p role="alert">Delete everything in this workspace? This cannot be undone.</p>
          <div className="actions wrap">
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                report('')
                confirm(false)
              }}
            >
              Cancel
            </button>
            <button
              className="btn danger"
              disabled={!!progress || busy}
              onClick={() => perform('cloud_delete')}
            >
              {busy ? 'Deleting…' : 'Delete permanently'}
            </button>
          </div>
        </>
      ) : (
        <button className="btn danger" disabled={!!progress} onClick={() => confirm(true)}>
          <Trash2 /> Delete workspace
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  )
}
