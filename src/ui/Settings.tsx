import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  BookOpen,
  ChartColumn,
  ChevronDown,
  Cpu,
  FolderOpen,
  Monitor,
  PackageOpen,
  Palette,
  Plug,
  Puzzle,
  RotateCcw,
  Search,
  SearchX,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Unplug,
  X,
} from 'lucide-react'
import type { HttpApproval, Tokens } from '../shared/bridge'
import { invoke, mobile, useEditor } from './editor'
import { AppearanceSettings } from './Appearance'
import { CompanionSettings } from './CompanionSettings'
import { canRequestNotifications, requestNotifications } from './notifications'
import { BrowserInstall } from './browser-install'
import { WorkshopSettings } from './WorkshopSettings'
import { Updates } from './Updates'
import { InferenceButton } from './Inference'
import { LibrarySettings, ServerSettings, SkillSettings } from './Extensions'
import { searchCloudSettings, searchSettings, type SettingsCategory } from './settings-search'
import { cloud, localDesktop } from './cloud-mode'
import { CloudProviderSettings, CloudPrivacy, CloudWorkspaceSettings } from './CloudSettings'
import { useCatalog } from './useCatalog'
import './settings.css'

function MessageLimits() {
  const { run, settings, progress } = useEditor()
  const [saving, setSaving] = useState(false)
  const [changed, setChanged] = useState(cloud && !settings.apiEditLimits)
  const paired = mobile && !cloud
  const disabled = paired || !!progress || saving
  const limits = settings.apiEditLimits
  return (
    <form
      onChange={() => setChanged(true)}
      onSubmit={async (event) => {
        event.preventDefault()
        if (disabled || !changed) return
        const data = new FormData(event.currentTarget)
        const rounds = data.get('rounds')
        const actions = data.get('actions')
        setSaving(true)
        try {
          const saved = await run('api_edit_limits', {
            ...(rounds && { rounds: Number(rounds) }),
            ...(actions && { actions: Number(actions) }),
          })
          if (saved) setChanged(false)
        } finally {
          setSaving(false)
        }
      }}
    >
      <h4>{paired ? 'Desktop limits per message' : 'Limits per message'}</h4>
      <div className="fields">
        {(['rounds', 'actions'] as const).map((field) => (
          <label className="field" key={field}>
            {field === 'rounds' ? 'Rounds' : 'Actions'}
            <input
              name={field}
              type="number"
              inputMode="numeric"
              min={1}
              max={Number.MAX_SAFE_INTEGER}
              placeholder="Unlimited"
              defaultValue={limits?.[field]}
              disabled={disabled}
            />
          </label>
        ))}
      </div>
      {!paired && (
        <div className="actions end">
          <button className="primary" disabled={disabled || !changed}>
            Save limits
          </button>
        </div>
      )}
    </form>
  )
}

function ProjectUsage() {
  const { usage, provider, progress, settings } = useEditor()
  const current = progress?.apiUsage
  const turn = current ?? usage.lastTurn
  const limits = settings.apiEditLimits
  function row(name: string, read: (u: Tokens) => number, part = false) {
    return (
      <tr className={part ? 'subtotal' : undefined}>
        <th scope="row">{name}</th>
        <td>{read(usage).toLocaleString()}</td>
        {turn && <td>{read(turn).toLocaleString()}</td>}
      </tr>
    )
  }
  return (
    <>
      <h4>
        Project usage · {usage.turns.toLocaleString()} {usage.turns === 1 ? 'turn' : 'turns'}
      </h4>
      <table className="token-counts">
        <thead>
          <tr>
            <th>Tokens</th>
            <th>{current ? 'Completed' : 'Project'}</th>
            {turn && <th>{current ? 'This turn' : 'Last turn'}</th>}
          </tr>
        </thead>
        <tbody>
          {row('Input', (u) => u.input)}
          {row('Cached', (u) => u.cached, true)}
          {row('Uncached', (u) => u.input - u.cached, true)}
          {row('Output', (u) => u.output)}
        </tbody>
      </table>
      <p>
        {cloud || provider.apiId
          ? 'Totals include usage reported by your provider across requests in each turn. Cached tokens are part of the input total.'
          : 'Codex counts input across model requests within each turn. Cached tokens are included in input.'}
        {current
          ? ' This turn has used ' +
            current.rounds.toLocaleString() +
            (current.rounds === 1 ? ' round and ' : ' rounds and ') +
            current.toolCalls.toLocaleString() +
            (current.toolCalls === 1 ? ' action.' : ' actions.')
          : turn &&
            ' The last turn used ' +
              turn.toolCalls +
              (turn.toolCalls === 1 ? ' tool call.' : ' tool calls.')}
      </p>
      {(cloud || (!localDesktop && provider.apiId)) && <MessageLimits key={JSON.stringify(limits)} />}
    </>
  )
}

function AssistantSettings() {
  const { provider, settings, run, progress } = useEditor()
  const [waiting, setWaiting] = useState(false)
  async function link(tool: string) {
    setWaiting(true)
    await run(tool, { linked: !settings.linked })
    setWaiting(false)
  }
  return (
    <>
      <h4>Inference provider</h4>
      {!localDesktop && provider.apiId ? (
        <>
          {!mobile && (
            <div className="info-row">
              <strong>Codex CLI</strong>
              <div className="spacer" />
              <button className="btn" disabled={waiting || !!progress} onClick={() => link('use_codex')}>
                Use
              </button>
            </div>
          )}
          {mobile && (
            <div className="info-row">
              <i className={provider.connected ? 'online' : ''} />
              <strong>{provider.label}</strong>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="info-row">
            <i className={provider.connected ? 'online' : ''} />
            <strong>Codex CLI</strong>
            <div className="spacer" />
            {!mobile && (
              <button className="btn" disabled={waiting} onClick={() => link('link')}>
                {settings.linked ? 'Unlink' : 'Link'}
              </button>
            )}
            {!mobile && !provider.connected && settings.linked && (
              <button className="primary" disabled={waiting} onClick={() => link('login')}>
                {localDesktop ? 'Sign in to Codex' : 'Sign in'}
              </button>
            )}
            <button
              title="Refresh status"
              className="icon"
              disabled={waiting}
              onClick={() => link('provider')}
            >
              <RotateCcw />
            </button>
          </div>
          <p>{waiting ? 'Connecting…' : provider.label}</p>
          {mobile ? (
            <p>Link or manage Codex in Widixo on your desktop.</p>
          ) : (
            settings.linked && <p>Unlinking here keeps your CLI session intact.</p>
          )}
          {provider.connected && (
            <>
              <h4>Model, reasoning and speed</h4>
              <InferenceButton />
              <p>These preferences apply to the next request on the desktop and companion.</p>
            </>
          )}
        </>
      )}
      {!mobile && !localDesktop && provider.accountProviders && <CloudProviderSettings />}
      {mobile && provider.apiId && <p>Manage API providers on the paired desktop.</p>}
    </>
  )
}

function HttpApprovals() {
  const { notify, progress } = useEditor()
  const [approvals, setApprovals] = useState<HttpApproval[]>([])
  const [state, setState] = useState<'loading' | 'idle' | 'saving' | 'cleared'>('loading')
  const busy = !!progress
  useEffect(() => {
    if (busy) return
    let active = true
    setState('loading')
    invoke('list_http_approvals')
      .then((sites) => {
        if (active) setApprovals(sites)
      })
      .catch(() => {
        if (active) notify('Could not load HTTP approvals.')
      })
      .finally(() => {
        if (active) setState('idle')
      })
    return () => {
      active = false
    }
  }, [busy])
  async function revoke(key?: string) {
    setState('saving')
    try {
      if (key) {
        setApprovals(await invoke('revoke_http_approval', { key }))
        setState('idle')
      } else {
        await invoke('clear_http_approvals')
        setApprovals([])
        setState('cleared')
      }
    } catch {
      notify(key ? 'Could not revoke HTTP approval.' : 'Could not clear HTTP approvals.')
      setState('idle')
    }
  }
  const disabled = busy || state !== 'idle'
  return (
    <>
      {approvals.length > 0 && <h4>Always allowed sites</h4>}
      {approvals.map(({ key, origin }) => {
        const label = origin ?? `Unknown site (${key.slice(0, 8)})`
        return (
          <div className="ext-row" key={key}>
            <span className="ext-summary">
              <strong>{label}</strong>
            </span>
            <button
              type="button"
              className="btn"
              aria-label={`Revoke ${label}`}
              disabled={disabled}
              onClick={() => revoke(key)}
            >
              Revoke
            </button>
          </div>
        )
      })}
      <button type="button" className="btn" disabled={disabled} onClick={() => revoke()}>
        {state === 'cleared' ? 'HTTP approvals cleared' : 'Clear HTTP approvals'}
      </button>
    </>
  )
}

function DataSharing() {
  const { settings, run, progress, provider } = useEditor()
  const [saving, setSaving] = useState(false)
  async function share(preference: 'shareAudio' | 'shareVideo', enabled: boolean) {
    setSaving(true)
    try {
      await run('media_sharing', { [preference]: enabled })
    } finally {
      setSaving(false)
    }
  }
  if (!localDesktop && provider.apiId) return <CloudPrivacy />
  return (
    <>
      <h4>What Codex receives</h4>
      {!mobile && (
        <>
          <label className="media-sharing">
            <input
              type="checkbox"
              checked={!!settings.shareAudio}
              disabled={saving || !!progress}
              onChange={(e) => share('shareAudio', e.target.checked)}
            />
            Share audio samples with Codex
          </label>
          <label className="media-sharing">
            <input
              type="checkbox"
              checked={!!settings.shareVideo}
              disabled={saving || !!progress}
              onChange={(e) => share('shareVideo', e.target.checked)}
            />
            Share original videos with Codex, including their audio
          </label>
        </>
      )}
      <p>
        Before editing, a separate Codex request uses your prompt, recent dialogue, source counts, canvas
        and creative direction to decide whether to ask five tailored questions. This uses tokens
        included in the turn total. You can skip any question or let the agent decide.
      </p>
      <p>
        Widixo sends your request, editing instructions and tool definitions. It can include recent
        dialogue and summaries of earlier messages, plus the project name, filenames, media notes,
        analysis summaries, timeline, selection and playhead.
      </p>
      <p>
        Up to five sources supply images initially. When surveying footage, Codex can receive sampled
        frames from every selected video and photo. Tools can also send this project’s saved
        observations, source annotations, transcripts, preview sheets, analysis, edit results, storyboard
        decisions and checkpoint names and dates.
      </p>
      <p>
        The editor can delegate work to up to three background subagents. They receive a focused
        assignment and can inspect assigned source samples and bundled references. Their tokens and tool
        calls count toward the same turn. Stop ends their work too.
      </p>
      <p>
        Widixo sends search terms to YouTube through yt-dlp. Codex receives public video titles, links,
        channels and durations. Search uses no browser or signed-in YouTube account.
      </p>
      <p>
        Codex can also request saved creative rules, template names and settings shared across projects.
        Custom production tasks can send script results and preview frames to Codex. Widixo excludes full
        media files and app source from the default request.
      </p>
      <h4>Skills and MCP servers</h4>
      <p>
        Codex can find enabled skills and approved MCP tools and reuse them in follow-ups. Skills share
        their instructions with Codex. MCP tools can send arguments to their server and return results to
        Codex. Only enable sources you trust.
      </p>
    </>
  )
}

function Usage() {
  const { provider } = useEditor()
  return (
    <>
      {provider.limits?.map((limit, i) => (
        <div className="limit" key={i}>
          <span>
            {limit.minutes >= 1440 ? limit.minutes / 1440 + 'd' : limit.minutes / 60 + 'h'} limit ·{' '}
            {limit.percent}% used
          </span>
          <progress max={100} value={limit.percent} />
          {limit.resetsAt && <small>Resets {new Date(limit.resetsAt * 1000).toLocaleString()}</small>}
        </div>
      ))}
      <ProjectUsage />
    </>
  )
}

function Devices() {
  const { run } = useEditor()
  return mobile ? (
    <>
      <div className="desktop-connection">
        <Monitor />
        <div>
          <strong>Desktop connected</strong>
          <small>Edits save on your computer</small>
        </div>
        <button className="btn" onClick={() => run('disconnect')}>
          <Unplug />
          Disconnect
        </button>
      </div>
      {canRequestNotifications() && (
        <button className="btn" onClick={requestNotifications}>
          Enable notifications
        </button>
      )}
      <BrowserInstall />
    </>
  ) : (
    <CompanionSettings />
  )
}

function YoutubeDownloader() {
  const { run, progress } = useEditor()
  const [path, setPath] = useState<string>()
  async function update(command: string) {
    const result = await run(command)
    if (typeof result === 'string') setPath(result)
  }
  useEffect(() => {
    void update('youtube_downloader')
  }, [])
  return (
    <>
      <h4>YouTube downloader</h4>
      <p>
        {path ? (
          <>
            Using <span style={{ overflowWrap: 'anywhere' }}>{path}</span>. Select it again after
            updating it.
          </>
        ) : (
          <>
            Setup downloads yt-dlp during installation. Portable downloads it as needed. Widixo checks
            its SHA-256 before each use.
          </>
        )}
      </p>
      <p>Only choose a local executable you trust. It runs on your computer.</p>
      <div className="actions wrap">
        <button className="btn" disabled={!!progress} onClick={() => update('choose_downloader')}>
          <FolderOpen /> Choose yt-dlp
        </button>
        {path !== '' && (
          <button className="btn" disabled={!!progress} onClick={() => update('reset_downloader')}>
            <RotateCcw /> Use automatic download
          </button>
        )}
      </div>
    </>
  )
}

function Processing() {
  const { run } = useEditor()
  const [versions, setVersions] = useState<string[]>()
  useEffect(() => {
    void run('engines').then((v) => setVersions(v ?? []))
  }, [])
  return (
    <>
      <h4>Media engines</h4>
      {!versions ? (
        <p role="status">Checking versions…</p>
      ) : versions.length ? (
        versions.map((v) => <p key={v}>{v}</p>)
      ) : (
        <p>Engine information unavailable.</p>
      )}
      {!mobile && (
        <button className="btn" onClick={() => run('exports')}>
          <FolderOpen /> Agent exports
        </button>
      )}
      {!mobile && <YoutubeDownloader />}
    </>
  )
}

const icons = {
  assistant: SlidersHorizontal,
  usage: ChartColumn,
  privacy: ShieldCheck,
  skills: BookOpen,
  mcp: Plug,
  libraries: Puzzle,
  appearance: Palette,
  workspace: PackageOpen,
  processing: Cpu,
  devices: mobile ? Monitor : Smartphone,
  updates: RotateCcw,
}

function Section({ id, filter }: { id: SettingsCategory; filter: string }) {
  if (id === 'appearance') return <AppearanceSettings />
  if (id === 'privacy')
    return (
      <>
        {cloud ? <CloudPrivacy /> : <DataSharing />}
        {(cloud || !mobile) && <HttpApprovals />}
      </>
    )
  if (cloud && id !== 'skills') {
    if (id === 'usage') return <ProjectUsage />
    if (id === 'workspace') return <CloudWorkspaceSettings />
    return <CloudProviderSettings />
  }
  switch (id) {
    case 'assistant':
      return <AssistantSettings />
    case 'usage':
      return <Usage />
    case 'skills':
      return (
        <>
          <p>
            Type <kbd>$</kbd> in the assistant to use a skill.
          </p>
          <SkillSettings filter={filter} />
        </>
      )
    case 'mcp':
      return (
        <>
          <p>
            Type <kbd>@</kbd> in the assistant to mention a server.
          </p>
          <ServerSettings filter={filter} />
        </>
      )
    case 'workspace':
      return <WorkshopSettings />
    case 'processing':
      return <Processing />
    case 'devices':
      return <Devices />
    case 'updates':
      return <Updates />
  }
}

export function Settings({ initial = 'assistant' }: { initial?: SettingsCategory }) {
  const { provider } = useEditor()
  const { catalog, status, reload } = useCatalog()
  const [selected, select] = useState(initial)
  const [query, setQuery] = useState('')
  const results = cloud
    ? searchCloudSettings(query, provider.models, catalog)
    : searchSettings(query, mobile, catalog, provider.models, !!provider.apiId)
  const current = results.find((item) => item.id === selected) ?? results[0]
  const search = useRef<HTMLInputElement>(null)
  const activeButton = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)

  function clear() {
    setQuery('')
    search.current?.focus()
  }
  useEffect(() => {
    function shortcuts(e: globalThis.KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        search.current?.focus()
        search.current?.select()
      } else if (e.key === 'Escape' && query && (e.target === search.current || e.target === window)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        clear()
      }
    }
    window.addEventListener('keydown', shortcuts, true)
    return () => window.removeEventListener('keydown', shortcuts, true)
  }, [query])

  // Loading the Desktop catalog can add a row above Updates after the dialog opens.
  const updateRows = current?.id === 'updates' ? results.length : undefined
  useEffect(() => {
    const options = {
      block: 'nearest',
      inline: 'nearest',
      container: updateRows ? 'nearest' : undefined,
    } as const
    const frame = requestAnimationFrame(() => activeButton.current?.scrollIntoView(options))
    return () => cancelAnimationFrame(frame)
  }, [current?.id, updateRows])

  useEffect(() => {
    panel.current?.scrollTo(0, 0)
  }, [current?.id])

  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (!current || event.nativeEvent.isComposing) return
    if (event.target === search.current) {
      if (event.key === 'Enter') panel.current?.focus()
      else if (event.key === 'ArrowDown') activeButton.current?.focus()
      else return
    } else if (event.target instanceof HTMLButtonElement) {
      const options = Array.from(
        event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-category]'),
      )
      const index = options.indexOf(event.target)
      if (index < 0) return
      const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight'
      const back = event.key === 'ArrowUp' || event.key === 'ArrowLeft'
      if (event.key === 'Home') options[0].focus()
      else if (event.key === 'End') options.at(-1)?.focus()
      else if (back && index === 0 && event.key === 'ArrowUp') search.current?.focus()
      else if (forward || back)
        options[(index + (forward ? 1 : -1) + options.length) % options.length].focus()
      else return
    } else return
    event.preventDefault()
  }

  return (
    <div className="settings-layout">
      <div className="settings-rail" onKeyDown={navigate}>
        <div className="settings-search">
          <Search size={15} />
          <input
            ref={search}
            type="search"
            aria-label="Search settings"
            placeholder="Search settings"
            spellCheck={false}
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button className="icon" aria-label="Clear search" onClick={clear}>
              <X />
            </button>
          )}
        </div>
        {current && (
          <div className="settings-choices">
            <nav aria-label="Settings categories">
              {results.map(({ id, group, name }, index) => {
                const Icon = icons[id]
                const active = current.id === id
                return (
                  <Fragment key={id}>
                    {group !== results[index - 1]?.group && <span>{group}</span>}
                    <button
                      data-category={id}
                      ref={active ? activeButton : undefined}
                      aria-current={active ? 'page' : undefined}
                      aria-controls="settings-panel"
                      onClick={() => select(id)}
                    >
                      <Icon /> {name}
                    </button>
                  </Fragment>
                )
              })}
            </nav>
            <div className="settings-picker">
              <ChevronDown />
              <select
                aria-label="Choose settings category"
                value={current.id}
                onChange={(e) => select(e.target.value as SettingsCategory)}
              >
                {results.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>
      <section
        ref={panel}
        tabIndex={-1}
        id="settings-panel"
        className="settings-panel"
        aria-labelledby="settings-heading"
      >
        {current ? (
          <>
            <h3 aria-live="polite" id="settings-heading" className="settings-heading">
              {current.name}
            </h3>
            {current.id === 'libraries' && catalog.libraries ? (
              <LibrarySettings items={catalog.libraries} filter={current.filter} />
            ) : (
              <Section id={current.id} filter={current.filter} />
            )}
          </>
        ) : (
          <div className="settings-empty">
            <SearchX size={28} />
            <h3 role="status" id="settings-heading" className="settings-heading">
              {status === 'loading' ? 'Searching extensions…' : 'No matching settings'}
            </h3>
            {status === 'failed' ? (
              <>
                <p>
                  {cloud
                    ? 'Skills and servers couldn’t be searched.'
                    : 'Extensions couldn’t be searched.'}
                </p>
                <button className="btn" onClick={reload}>
                  Retry
                </button>
              </>
            ) : (
              status === 'loaded' && (
                <>
                  <p>
                    {cloud
                      ? 'Try another category, model or control.'
                      : 'Try another category, control or extension name.'}
                  </p>
                  <button className="btn" onClick={clear}>
                    Clear search
                  </button>
                </>
              )
            )}
          </div>
        )}
      </section>
    </div>
  )
}
