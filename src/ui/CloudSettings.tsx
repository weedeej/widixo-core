import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, KeyRound, LoaderCircle, LogOut, Plus, Trash2, Unplug } from 'lucide-react'
import {
  batchModelMessage,
  defaultAuth,
  isOpenRouterBatch,
  openAI,
  openRouter,
  type CloudConnection,
} from '../shared/cloud-provider'
import type { CloudAccount } from '../shared/cloud-provider'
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

function Destination({ info, reset }: { info: CloudConnection; reset: (preset: boolean) => void }) {
  const [url, setUrl] = useState(info.baseUrl)
  function change(next: string, preset = false) {
    if (url !== next) reset(preset)
    setUrl(next)
  }
  return (
    <div className="field">
      <div className="cloud-presets">
        <label htmlFor="cloud-base-url">Base URL</label>
        {info.providers.map((value) => (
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
}: {
  info: Pick<CloudConnection, 'headerNames' | 'authHeader' | 'authPrefix'>
  invalidate: () => void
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
        {info.headerNames.length > 0 && (
          <p>Re-enter header values to reconnect, or remove unused rows.</p>
        )}
        {rows.map(({ id, name }, index) => (
          <div key={id} className="cloud-header-row">
            <input
              name="headerName"
              aria-label={'Header name ' + (index + 1)}
              placeholder="Header name"
              autoCapitalize="none"
              spellCheck={false}
              defaultValue={name}
              required
              autoFocus={!name}
            />
            <input
              name="headerValue"
              aria-label={'Header value ' + (index + 1)}
              type="password"
              autoComplete="off"
              placeholder="Value"
              required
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

export function CloudProviderSettings() {
  return window.widixo.guest ? <GuestAccount /> : <ProviderForm />
}

function GuestAccount() {
  const { run, progress } = useEditor()
  return (
    <div className="info-row cloud-account">
      <strong>Guest</strong>
      <button className="btn" disabled={!!progress} onClick={() => run('cloud_sign_in')}>
        Sign in
      </button>
    </div>
  )
}

function ProviderForm() {
  const { provider, progress } = useEditor()
  const [info, setInfo] = useState<CloudConnection>()
  const [presetRevision, resetPreset] = useState(0)
  const [catalogRevision, resetCatalog] = useState(0)
  const [model, setModel] = useState<string>()
  const [editing, edit] = useState(false)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const [retry, refresh] = useState(0)
  const form = useRef<HTMLFormElement>(null)

  function invalidate() {
    resetCatalog((n) => n + 1)
    report('')
  }

  useEffect(() => {
    let live = true
    invoke('cloud_status')
      .then((value: CloudConnection) => {
        if (live) setInfo(value)
      })
      .catch((e) => {
        if (live) report(failure(e))
      })
    return () => {
      live = false
    }
  }, [retry, provider.connected, provider.defaultModel, provider.label])

  if (!info)
    return error ? (
      <>
        <p role="alert">{error}</p>
        <button
          className="btn"
          onClick={() => {
            report('')
            refresh(retry + 1)
          }}
        >
          Retry
        </button>
      </>
    ) : (
      <p role="status">Checking your connection…</p>
    )

  async function connect(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || progress) return
    const data = new FormData(e.currentTarget)
    const auth = credentials(data)
    const modelId = String(data.get('model')).trim()
    if (isOpenRouterBatch(auth.baseUrl, modelId)) return report(batchModelMessage)
    if (!auth.apiKey) return report('Enter an API key for this provider.')
    clearSecrets(e.currentTarget)
    invalidate()
    wait(true)
    try {
      await invoke('cloud_connect', {
        ...auth,
        model: modelId,
        vision: data.has('vision'),
        audio: data.has('audio'),
      })
      edit(false)
      refresh((n) => n + 1)
    } catch (e) {
      report(failure(e))
    } finally {
      wait(false)
    }
  }

  async function disconnect() {
    wait(true)
    report('')
    try {
      await invoke('cloud_disconnect')
      setModel(undefined)
      refresh((n) => n + 1)
    } catch (e) {
      report(failure(e))
    } finally {
      wait(false)
    }
  }

  const locked = busy || !!progress
  if (info.connected && !editing) {
    const shared = [info.vision && 'sampled frames', info.audio && 'audio samples']
      .filter(Boolean)
      .join(' and ')
    return (
      <>
        <div className="info-row cloud-connection">
          <i className="online" />
          <span>
            <strong>Default model · {info.model}</strong>
            <small>{info.baseUrl}</small>
          </span>
          Connected
        </div>
        <p>Your provider receives project context{shared ? ' along with ' + shared : ' only'}.</p>
        <p>
          Widixo saved your encrypted key and headers for your next visit. Disconnect to remove them from
          your account.
        </p>
        <div className="actions wrap">
          <CloudModelButton mode="default" disabled={locked} onSaved={() => refresh((n) => n + 1)} />
          <button
            className="btn"
            disabled={locked}
            onClick={() => {
              report('')
              setModel(undefined)
              resetPreset(0)
              edit(true)
            }}
          >
            Change provider
          </button>
          <button className="btn" disabled={locked} onClick={disconnect}>
            <Unplug /> Disconnect
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </>
    )
  }

  return (
    <>
      <p>
        Choose a preset or enter a public HTTPS base URL. Load models from <code>/models</code> or enter
        an ID. Choose a model that supports tool calls. Widixo tries <code>/responses</code> first and
        falls back to <code>/chat/completions</code> if unavailable.
      </p>
      <form ref={form} method="post" className="cloud-provider" onSubmit={connect} autoComplete="off">
        <fieldset disabled={locked}>
          {!info.connected && info.restoreError && (
            <>
              <p role="alert">{info.restoreError}</p>
              <button type="button" className="btn danger" onClick={disconnect}>
                <Unplug /> Remove saved credentials
              </button>
            </>
          )}
          <Destination
            info={info}
            reset={(preset) => {
              if (form.current) {
                clearSecrets(form.current)
                // Sharing choices belong to the provider the user selected.
                const choices = form.current.querySelectorAll<HTMLInputElement>('.media-sharing input')
                for (const checkbox of choices) checkbox.checked = false
              }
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
              required
              placeholder="Paste key"
              autoComplete="off"
              spellCheck={false}
              onChange={invalidate}
            />
          </label>
          <Authentication
            key={'auth-' + presetRevision}
            info={presetRevision ? { ...defaultAuth, headerNames: [] } : info}
            invalidate={invalidate}
          />
          <ModelPicker
            key={'models-' + catalogRevision}
            label="Default model"
            model={model ?? info.model}
            loadDraft={(form) => invoke('cloud_models', credentials(new FormData(form)))}
            change={(id) => {
              setModel(id)
              report('')
            }}
          />
          <label className="media-sharing">
            <input type="checkbox" name="vision" defaultChecked={info.vision} />
            Share sampled frames
          </label>
          <label className="media-sharing">
            <input type="checkbox" name="audio" defaultChecked={info.audio} />
            Share audio samples
          </label>
          <p>
            Widixo sends your key and headers to this provider. The connection test may use paid tokens.
            On success, Widixo encrypts the credentials and saves them to your account, replacing any
            previous connection.
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="actions end">
            {info.connected && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  report('')
                  edit(false)
                }}
              >
                Cancel
              </button>
            )}
            <button className="primary" type="submit">
              {busy ? <LoaderCircle className="spin" /> : <KeyRound />}
              {busy ? 'Testing…' : 'Test and connect'}
            </button>
          </div>
        </fieldset>
      </form>
    </>
  )
}

export function CloudPrivacy() {
  if (window.widixo.guest)
    return <p>Guest projects and media stay in this browser. Clearing site data removes them.</p>
  return (
    <>
      <h4>Local media and rendering</h4>
      <p>
        Your browser stores and renders media locally. Project metadata, edits and chat sync to your
        account. Relink original files on another device.
      </p>
      <h4>What your provider receives</h4>
      <p>
        Assistant requests can include prompts, selected skill instructions, recent messages, project and
        file names, notes, analysis, timeline information and tool results. Delegated work sends
        additional requests to the same model. You choose whether to share sampled frames, including
        silent video clips, and audio samples. Original files stay in your browser.
      </p>
      <p>Your provider’s pricing and data policies apply to these requests.</p>
      <h4>API key and headers</h4>
      <p>
        Loading models and testing a connection send your key and headers to the provider you choose.
        After a successful test, Widixo encrypts them on the server for future visits. Signing out keeps
        the connection saved. Choose Disconnect under API provider to remove it.
      </p>
    </>
  )
}

export function CloudWorkspaceSettings() {
  const guest = window.widixo.guest
  const { progress } = useEditor()
  const [account, setAccount] = useState<CloudAccount>()
  const [confirming, confirm] = useState(false)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  useEffect(() => {
    if (guest) return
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
      {guest ? (
        <GuestAccount />
      ) : (
        <>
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
          <p>Sign in with the same account to return to your projects and saved provider.</p>
        </>
      )}
      <h4>Storage limits</h4>
      <p>
        Browser storage depends on available device space. Keep your original files. Clearing site data
        removes local copies.
      </p>
      <h4>Delete workspace</h4>
      <p>
        {guest
          ? 'This permanently removes guest projects and media from this browser.'
          : 'This permanently removes all synced projects, this browser’s local media, conversations and saved provider credentials. Your account stays open with an empty workspace.'}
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
