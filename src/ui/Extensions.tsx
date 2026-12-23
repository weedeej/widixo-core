import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  FileUp,
  Globe,
  Plug,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import type {
  ExtensionCatalog,
  LibraryItem,
  LibrarySearchResult,
  ServerConfig,
  ServerDetails,
  ServerHeader,
  ServerItem,
  SkillItem,
} from '../shared/extensions'
import { mention } from '../shared/composer'
import { skillBytes } from '../shared/extensions'
import { readSkillMarkdown } from '../shared/skill-markdown'
import { cloud } from './cloud-mode'
import { chatError, chatText } from './chatText'
import { McpHeaders, readHeaders } from './McpHeaders'
import { IconButton, invoke, mobile, useEditor } from './editor'
import { useCatalog } from './useCatalog'
import { LibraryVersion } from './LibraryVersion'
import { librarySections, matchesSettingsFilter } from './settings-search'
import './extensions.css'

type Props = { filter?: string }
type Skill = Pick<SkillItem, 'name' | 'description'> & {
  content: string
  references?: Record<string, string>
}

function mentionLabel(item: SkillItem | ServerItem) {
  return mention({ kind: 'source' in item ? 'skill' : 'server', id: item.id, label: item.name })
}

async function change(command: string, args: Record<string, unknown>) {
  const result = await invoke(command, args)
  if (command !== 'skill_import' || result) window.dispatchEvent(new Event('extensions-changed'))
  return result
}

function useExtensionAction() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(chatError(String(e).split('Error: ').at(-1) || 'Check your settings and try again.'))
    } finally {
      setBusy(false)
    }
  }
  return { run, busy, error, setError, clear: () => setError('') }
}

function useLibrary<T>(load: () => Promise<T[]>) {
  const [items, setItems] = useState<T[]>()
  const action = useExtensionAction()
  const { setError } = action
  useEffect(() => {
    let revision = 0
    const refresh = () => {
      const id = ++revision
      void load().then(
        (next) => {
          if (id === revision) setItems(next)
        },
        () => {
          if (id === revision) setError('Could not load this list. Reopen Settings to try again.')
        },
      )
    }
    refresh()
    window.addEventListener('extensions-changed', refresh)
    return () => {
      revision++
      window.removeEventListener('extensions-changed', refresh)
    }
  }, [load, setError])
  return { items, ...action }
}

function Panel({ busy, error, children }: { busy: boolean; error: string; children: ReactNode }) {
  const alert = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: 'nearest' })
  }, [error])
  return (
    <fieldset className="extensions" disabled={busy} aria-busy={busy}>
      {error && (
        <p ref={alert} role="alert">
          {error}
        </p>
      )}
      {children}
    </fieldset>
  )
}

function Back({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button className="ext-back" autoFocus onClick={onClick}>
      <ArrowLeft /> All {name}
    </button>
  )
}

function ExtensionSwitch({
  item,
  toggle,
}: {
  item: { name: string; enabled: boolean }
  toggle: () => void
}) {
  const label = (item.enabled ? 'Disable ' : 'Enable ') + item.name
  return (
    <button
      className="ext-switch"
      role="switch"
      aria-checked={item.enabled}
      aria-label={label}
      title={label}
      onClick={toggle}
    />
  )
}

function Row({
  item,
  meta,
  open,
  enable,
}: {
  item: SkillItem | ServerItem
  meta?: string
  open?: () => void
  enable?: () => void
}) {
  const content = (
    <span className="ext-summary">
      <strong>{mentionLabel(item)}</strong>
      {item.description && <span>{chatText(item.description)}</span>}
      {meta && <small>{meta}</small>}
    </span>
  )
  if (!open) return <div className="ext-row">{content}</div>
  return (
    <div className="ext-row">
      <button className="ext-open" onClick={open}>
        {content}
        <ChevronRight size={15} />
      </button>
      {enable && <ExtensionSwitch item={item} toggle={enable} />}
    </div>
  )
}

function Confirm({
  label,
  warning,
  onConfirm,
  danger,
  iconLabel,
}: {
  label: string
  warning: string
  onConfirm: () => void
  danger?: boolean
  iconLabel?: string
}) {
  const [asking, ask] = useState(false)
  const Icon = danger ? Trash2 : RefreshCw
  if (!asking && iconLabel)
    return (
      <IconButton label={iconLabel} onClick={() => ask(true)}>
        <Icon />
      </IconButton>
    )
  if (!asking)
    return (
      <button className={'ext-link' + (danger ? ' danger' : '')} onClick={() => ask(true)}>
        <Icon />
        {label}
      </button>
    )
  return (
    <div className="ext-confirm">
      <p>{warning}</p>
      <div className="actions wrap">
        <button className="btn" onClick={() => ask(false)}>
          Cancel
        </button>
        <button className={danger ? 'primary clear-track' : 'primary'} onClick={onConfirm}>
          {label}
        </button>
      </div>
    </div>
  )
}

export function ExtensionsButton() {
  const { open } = useEditor()
  const { catalog } = useCatalog()
  if (!catalog.libraries) return null
  return (
    <IconButton label="Extensions" onClick={() => open({ settings: 'libraries' })}>
      <Puzzle />
    </IconButton>
  )
}

function LibraryRow({
  item,
  run,
}: {
  item: LibraryItem | LibrarySearchResult
  run: ReturnType<typeof useExtensionAction>['run']
}) {
  const { name } = item
  const installed = 'enabled' in item
  const [version, edit] = useState(item.version)
  const changed = version !== item.version
  function install(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (installed && !changed) return
    void run(() => change('library_install', { name, version }))
  }
  return (
    <div className="ext-row ext-library">
      <a
        href={'https://www.npmjs.com/package/' + name}
        target={'CutlineAndroid' in window ? '_self' : '_blank'}
        rel="noopener noreferrer"
        onClick={(e) => {
          if (mobile) return
          e.preventDefault()
          void run(() => invoke('library_open', { name }))
        }}
      >
        {name} <ExternalLink size={13} />
      </a>
      <form onSubmit={install}>
        <LibraryVersion name={name} label={'Version of ' + name} value={version} change={edit} />
        {(!installed || changed) && (
          <button className="btn" disabled={!version}>
            {installed ? 'Update' : 'Install'}
          </button>
        )}
        {installed && changed && (
          <IconButton label="Cancel version change" onClick={() => edit(item.version)}>
            <X />
          </IconButton>
        )}
      </form>
      {installed && !changed && (
        <>
          <ExtensionSwitch
            item={item}
            toggle={() => run(() => change('library_toggle', { name, enabled: !item.enabled }))}
          />
          <Confirm
            label="Uninstall"
            iconLabel={'Uninstall ' + name}
            warning={'Uninstall ' + name + ' from all projects?'}
            onConfirm={() => run(() => change('library_remove', { name }))}
            danger
          />
        </>
      )}
    </div>
  )
}

export function LibrarySettings({ items, filter = '' }: Props & { items: LibraryItem[] }) {
  const { busy, error, run, clear } = useExtensionAction()
  const [query, setQuery] = useState('')
  const [results, show] = useState<LibrarySearchResult[]>()
  const { visible, recommended } = librarySections(items, filter, results)
  return (
    <Panel busy={busy} error={error}>
      <form
        className="ext-search"
        onSubmit={(e) => {
          e.preventDefault()
          if (!query.trim()) return
          void run(async () => show(await invoke('library_search', { query: query.trim() })))
        }}
      >
        <input
          type="search"
          aria-label="Search npm registry"
          placeholder="Search npm registry"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            show(undefined)
            clear()
          }}
        />
        <button className="btn" disabled={!query.trim()}>
          <Search /> Search
        </button>
      </form>
      {!error && !visible.length && !recommended.length && (
        <p role="status">{results || filter ? 'No matching libraries.' : 'No libraries installed.'}</p>
      )}
      {visible.map((item) => (
        <LibraryRow key={item.name + '@' + item.version} item={item} run={run} />
      ))}
      {recommended.length > 0 && (
        <>
          <h4>Recommended</h4>
          {recommended.map((item) => (
            <LibraryRow key={item.name} item={item} run={run} />
          ))}
        </>
      )}
    </Panel>
  )
}

function NameFields({ skill }: { skill?: Skill }) {
  return (
    <>
      <label className="field">
        Name
        <input
          name="name"
          required
          pattern={skill ? '[a-z0-9]+(-[a-z0-9]+)*' : '[a-z][a-z0-9]*(-[a-z0-9]+)*'}
          maxLength={64}
          spellCheck={false}
          title={
            skill
              ? 'Use lowercase letters, numbers and single dashes.'
              : 'Start with a lowercase letter. Use lowercase letters, numbers and single dashes.'
          }
          defaultValue={skill?.name}
          placeholder={skill ? 'travel-montage' : 'my-server'}
        />
        <small>
          {!skill && 'Start with a letter. '}Use lowercase letters, numbers and single dashes, up to 64
          characters.
        </small>
      </label>
      <label className="field">
        {skill ? 'When to use this skill' : 'Description (optional)'}
        <input
          name="description"
          required={!!skill}
          maxLength={skill ? 1024 : 500}
          defaultValue={skill?.description}
          placeholder={skill ? 'Edit a travel story around candid moments' : 'What does this server do?'}
        />
      </label>
    </>
  )
}

async function loadSkills() {
  const catalog: ExtensionCatalog = await invoke('extensions')
  return catalog.skills
}

function SkillCategory({ items, item }: { items?: SkillItem[]; item?: SkillItem }) {
  const categories = new Set(items?.map((skill) => skill.category).filter(Boolean))
  return (
    <label className="field">
      Category (optional)
      <input
        list="skill-categories"
        name="category"
        maxLength={48}
        defaultValue={item?.category}
        placeholder="Choose a category or type a new one"
      />
      <datalist id="skill-categories">
        {[...categories].map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </label>
  )
}

export function SkillSettings({ filter = '' }: Props) {
  const { items, busy, error, run, clear } = useLibrary(loadSkills)
  const picker = useRef<HTMLInputElement>(null)
  const [view, show] = useState<{ skill: Skill; item?: SkillItem }>()
  const [installing, setInstalling] = useState(false)
  const [summary, setSummary] = useState('')
  const [category, setCategory] = useState('')
  function back() {
    clear()
    show(undefined)
    setInstalling(false)
  }
  function inspect(item: SkillItem) {
    return run(async () => show({ item, skill: await invoke('skill_inspect', { id: item.id }) }))
  }
  function save(e: FormEvent<HTMLFormElement>, command = 'skill_save') {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    void run(async () => {
      await change(command, { ...data, id: view?.item?.id })
      setCategory('')
      back()
    })
  }
  function install(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    void run(async () => {
      const result: { installed: string[]; skipped: string[] } = await change('skill_install', data)
      const count = result.installed.length
      const installed =
        count === 1 ? 'Installed $' + result.installed[0] + '.' : 'Installed ' + count + ' skills.'
      const skipped = result.skipped.length
        ? ' Skipped ' + result.skipped.length + ' duplicates or invalid skills.'
        : ''
      setSummary(installed + skipped)
      setCategory('')
      back()
    })
  }
  if (installing)
    return (
      <Panel busy={busy} error={error}>
        <Back name="skills" onClick={back} />
        <form onSubmit={install}>
          <h4>Install from a package</h4>
          <label className="field">
            Skill package
            <span className="skill-source">
              <code>npx skills add</code>
              <input
                name="package"
                aria-label="Skill package"
                required
                spellCheck={false}
                autoComplete="off"
                maxLength={512}
                placeholder="owner/repository"
              />
            </span>
            <small>
              Enter a repository, an HTTPS link or owner/repo@skill for a single skill. You can also
              paste the full command.
            </small>
          </label>
          <SkillCategory items={items} />
          <p>
            Use a trusted source. Widixo runs npx on this desktop and imports Markdown instructions and
            text references. Existing skills stay in place.
          </p>
          <div className="actions end">
            <button className="btn" type="button" onClick={back}>
              Cancel
            </button>
            <button className="primary">{busy ? 'Installing…' : 'Install'}</button>
          </div>
        </form>
      </Panel>
    )
  if (view) {
    const { item, skill } = view
    const editable = !item || item.source === 'custom'
    return (
      <Panel busy={busy} error={error}>
        <Back name="skills" onClick={back} />
        {editable ? (
          <form onSubmit={save}>
            <h4>{item ? 'Edit skill' : 'Create skill'}</h4>
            <NameFields skill={skill} />
            <SkillCategory items={items} item={item} />
            <label className="field">
              Instructions · Markdown
              <textarea
                name="content"
                rows={8}
                required
                defaultValue={skill.content}
                placeholder="Describe the approach and the checks the assistant should make."
              />
            </label>
            <div className="actions end">
              <button type="button" className="btn" onClick={back}>
                Cancel
              </button>
              <button className="primary">Save skill</button>
            </div>
          </form>
        ) : (
          <>
            <h4>{mentionLabel(item)}</h4>
            <p>{skill.description}</p>
            {item.source === 'installed' && (
              <form onSubmit={(e) => save(e, 'skill_category')}>
                <SkillCategory items={items} item={item} />
                <div className="actions end">
                  <button className="btn">Save category</button>
                </div>
              </form>
            )}
            <pre className="ext-instructions">{skill.content}</pre>
            {skill.references && (
              <details className="skill-files">
                <summary>Reference files · {Object.keys(skill.references).length}</summary>
                {Object.entries(skill.references).map(([name, content]) => (
                  <details key={name}>
                    <summary>{name}</summary>
                    <pre className="ext-instructions">{content}</pre>
                  </details>
                ))}
              </details>
            )}
          </>
        )}
        {item && item.source !== 'bundled' && (
          <Confirm
            label="Remove skill"
            danger
            warning={
              'Remove ' +
              mentionLabel(item) +
              (cloud ? ' from this browser?' : ' from this desktop?') +
              ' This deletes its saved instructions.'
            }
            onConfirm={() =>
              run(async () => {
                await change('skill_remove', { id: item.id })
                back()
              })
            }
          />
        )}
      </Panel>
    )
  }
  const visible = items?.filter((item) => matchesSettingsFilter(filter, item))
  const groups = new Map<string, SkillItem[]>()
  for (const item of visible ?? []) {
    const key = item.category || (item.source === 'bundled' ? 'Remotion' : 'Personal')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(item)
  }
  const chosen = groups.has(category) ? category : ''
  return (
    <Panel busy={busy} error={error}>
      <div className="actions wrap">
        <button
          className="primary"
          onClick={() => {
            clear()
            show({ skill: { name: '', description: '', content: '' } })
          }}
        >
          <Plus /> New skill
        </button>
        {!cloud && (
          <button
            className="btn"
            onClick={() => {
              clear()
              setInstalling(true)
            }}
          >
            <Terminal /> Install package
          </button>
        )}
        {(cloud || mobile) && (
          <input
            ref={picker}
            hidden
            type="file"
            accept=".md,text/markdown"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file)
                void run(async () => {
                  if (file.size > skillBytes) throw new Error('Choose a Markdown file up to 64 KiB.')
                  show({ skill: readSkillMarkdown(file.name, await file.text()) })
                })
            }}
          />
        )}
        <button
          className="btn"
          onClick={() =>
            cloud || mobile
              ? picker.current?.click()
              : run(async () => {
                  const item: SkillItem | undefined = await change('skill_import', {})
                  if (item) show({ item, skill: await invoke('skill_inspect', { id: item.id }) })
                })
          }
        >
          <FileUp /> Import Markdown
        </button>
      </div>
      <p>
        Import a trusted SKILL.md or Markdown file up to 64 KiB. Widixo copies only the selected file and
        shares its instructions when you use the skill.
      </p>
      {summary && <p role="status">{summary}</p>}
      {groups.size > 1 && (
        <label className="skill-filter">
          Category
          <select value={chosen} onChange={(event) => setCategory(event.target.value)}>
            <option value="">All skills ({visible?.length})</option>
            {[...groups].map(([name, entries]) => (
              <option key={name} value={name}>
                {name} ({entries.length})
              </option>
            ))}
          </select>
        </label>
      )}
      {!visible && !error && <p role="status">Loading skills…</p>}
      {visible?.length === 0 && <p>{filter ? 'No matching skills.' : 'No skills enabled.'}</p>}
      {[...groups].map(([group, groupItems]) => {
        if (chosen && chosen !== group) return null
        return (
          <div key={group}>
            <h4>
              {group} <small>· {groupItems.length}</small>
            </h4>
            {groupItems.map((item) => (
              <Row
                key={item.id}
                item={item}
                open={() => inspect(item)}
                meta={
                  item.source === 'installed'
                    ? 'Installed'
                    : item.source === 'custom'
                      ? 'Custom'
                      : undefined
                }
                enable={() => run(() => change('skill_enable', { id: item.id, enabled: !item.enabled }))}
              />
            ))}
          </div>
        )
      })}
    </Panel>
  )
}

function ServerForm({
  busy,
  connect,
}: {
  busy: boolean
  connect: (config: ServerConfig & { token?: string; headers?: ServerHeader[] }) => void
}) {
  const [transport, select] = useState<ServerConfig['transport']>('http')
  const local = transport === 'stdio'
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const value = (key: string) => String(form.get(key) ?? '').trim()
    connect({
      name: value('name'),
      description: value('description'),
      transport,
      url: value('url'),
      command: value('command'),
      args: value('args')
        .split(/\r?\n/)
        .map((arg) => arg.trim())
        .filter(Boolean),
      env: value('env')
        .split(/[,\s]+/)
        .filter(Boolean),
      token: value('token') || undefined,
      headers: local ? undefined : readHeaders(form),
    })
  }
  return (
    <form onSubmit={submit} autoComplete="off">
      <h4>Add MCP server</h4>
      <NameFields />
      <label className="field">
        Connection
        <select value={transport} onChange={(e) => select(e.target.value as ServerConfig['transport'])}>
          <option value="http">Streamable HTTP</option>
          <option value="stdio">Local program (stdio)</option>
        </select>
      </label>
      <div key={transport}>
        {local ? (
          <>
            <label className="field">
              Program
              <input
                name="command"
                required
                spellCheck={false}
                placeholder="Executable name or full path"
              />
            </label>
            <label className="field">
              Arguments · one per line
              <textarea
                name="args"
                rows={3}
                spellCheck={false}
                placeholder="Keep credentials out of arguments."
              />
            </label>
            <label className="field">
              Environment variable names · comma separated
              <input name="env" spellCheck={false} placeholder="API_KEY, ACCOUNT_ID" />
              <small>Enter names only. Widixo passes their desktop values to the program.</small>
            </label>
            <p className="ext-warning">
              <TriangleAlert />
              Connecting starts this program now on your desktop. Only run programs you trust. Never put
              credentials in arguments.
            </p>
          </>
        ) : (
          <>
            <label className="field">
              Server URL
              <input
                name="url"
                type="url"
                required
                spellCheck={false}
                placeholder="https://example.com/mcp"
              />
              <small>Use HTTPS or localhost. Leave out query parameters and credentials.</small>
            </label>
            <label className="field">
              Bearer token (optional)
              <input name="token" type="password" autoComplete="new-password" />
              <small>
                Leave blank to detect OAuth automatically. Finish sign-in on the desktop, where
                credentials are encrypted.
              </small>
            </label>
            <McpHeaders />
          </>
        )}
      </div>
      <p>
        {mobile
          ? 'Approve the connection on the desktop, then choose which tools to enable.'
          : 'Connecting lists the available tools. The server stays off until you approve tools.'}
      </p>
      <button className="primary">
        {local ? <Terminal /> : <Globe />}
        {busy ? 'Connecting…' : local ? 'Start and list tools' : 'Connect and list tools'}
      </button>
    </form>
  )
}

function ToolChoices({ server, save }: { server: ServerDetails; save: (allowed: string[]) => void }) {
  const [allowed, pick] = useState(server.allowed)
  const [query, search] = useState('')
  const filtered = server.tools.filter((tool) =>
    matchesSettingsFilter(query, { ...tool, id: tool.name }),
  )
  const count = allowed.length
  return (
    <>
      <h4>
        Tool access <small>· {count} selected</small>
      </h4>
      <p>
        The assistant can use these tools when you mention @{server.name}. Tools can receive project data
        and take actions on your behalf. Each request supports up to 48 tools across all servers.
      </p>
      {server.tools.length > 5 && (
        <label className="ext-search">
          <Search size={15} />
          <input
            type="search"
            aria-label="Find tools"
            placeholder="Find tools"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      )}
      <div className="ext-tools">
        {filtered.map((tool) => (
          <label key={tool.name}>
            <input
              type="checkbox"
              checked={allowed.includes(tool.name)}
              disabled={count >= 48 && !allowed.includes(tool.name)}
              onChange={(e) =>
                pick(
                  e.target.checked
                    ? [...allowed, tool.name]
                    : allowed.filter((name) => name !== tool.name),
                )
              }
            />
            <span className="ext-summary">
              <strong>{tool.name}</strong>
              <span>
                {tool.unavailable
                  ? 'Unavailable'
                  : tool.changed
                    ? 'Changed since approval. Review on next use.'
                    : chatText(tool.description) || 'No description provided.'}
              </span>
            </span>
          </label>
        ))}
        {!filtered.length && <p>No matching tools.</p>}
      </div>
      <div className="actions wrap">
        <button className="btn" disabled={!count} onClick={() => pick([])}>
          Clear selection
        </button>
        <div className="spacer" />
        <button
          className="primary"
          disabled={!count && !server.allowed.length}
          onClick={() => save(allowed)}
        >
          {!count && server.allowed.length
            ? 'Revoke access'
            : server.enabled
              ? 'Save tool access'
              : 'Save and enable'}
        </button>
      </div>
    </>
  )
}

async function loadServers(): Promise<ServerDetails[]> {
  return invoke('server_list')
}

export function ServerSettings({ filter = '' }: Props) {
  const { items, busy, error, run, clear } = useLibrary(loadServers)
  const [view, show] = useState<ServerDetails | 'add'>()
  const [revision, reset] = useState(0)
  const [editingHeaders, editHeaders] = useState(false)
  useEffect(() => {
    if (!items) return
    show((current) => {
      if (!current || current === 'add') return current
      return items.find((item) => item.id === current.id)
    })
  }, [items])
  function back() {
    clear()
    editHeaders(false)
    show(undefined)
  }
  if (view === 'add')
    return (
      <Panel busy={busy} error={error}>
        <Back name="servers" onClick={back} />
        <ServerForm
          busy={busy}
          connect={(config) =>
            run(async () => {
              show(await change('server_connect', { ...config }))
            })
          }
        />
      </Panel>
    )
  if (view) {
    const { id, name, transport } = view
    const local = transport === 'stdio'
    // Older paired hosts omit signedOut and clear every selection on refresh.
    const legacyRefresh = mobile && view.signedOut === undefined
    const refresh = (headers?: ServerHeader[]) =>
      run(async () => {
        show(await change('server_refresh', { id, headers }))
        editHeaders(false)
        if (headers !== undefined || legacyRefresh) reset(revision + 1)
      })
    return (
      <Panel key={revision} busy={busy} error={error}>
        <Back name="servers" onClick={back} />
        <h4>
          @{name} <small>· {view.enabled ? 'Enabled' : 'Off'}</small>
        </h4>
        <p>
          {local
            ? mobile
              ? 'Desktop program'
              : 'Local program · ' + view.command
            : view.url +
              (view.hasToken
                ? ' · Bearer token'
                : view.hasOAuth
                  ? ' · OAuth signed in'
                  : ' · Automatic sign-in')}
          {!!view.headerCount &&
            ' · ' + view.headerCount + (view.headerCount === 1 ? ' custom header' : ' custom headers')}
        </p>
        {!local &&
          (editingHeaders ? (
            <form
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault()
                void refresh(readHeaders(new FormData(e.currentTarget)))
              }}
            >
              <McpHeaders count={view.headerCount} />
              <p>Reconnect with these headers and review tool access again. You may need to sign in.</p>
              <div className="actions wrap">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    clear()
                    editHeaders(false)
                  }}
                >
                  Cancel
                </button>
                <button className="primary">{busy ? 'Connecting…' : 'Reconnect and review'}</button>
              </div>
            </form>
          ) : (
            <button className="ext-link" onClick={() => editHeaders(true)}>
              {view.headerCount ? 'Change custom headers' : 'Add custom headers'}
            </button>
          ))}
        {local && (
          <p className="ext-warning">
            <TriangleAlert />
            Refreshing or mentioning this server starts the program directly on your desktop.
          </p>
        )}
        {!editingHeaders &&
          (view.tools.length ? (
            <ToolChoices
              key={view.reviewId}
              server={view}
              save={(allowed) =>
                run(async () => {
                  await change('server_allow', { id, allowed, reviewId: view.reviewId })
                  back()
                })
              }
            />
          ) : view.signedOut === false ? (
            <p>No tools available.</p>
          ) : (
            <p>Signed out on this desktop. Refresh tools to sign in again.</p>
          ))}
        {!editingHeaders && (
          <div className="ext-manage">
            {legacyRefresh ? (
              <Confirm
                label="Refresh tools"
                warning="Reconnect, turn this server off and clear all approvals? You’ll need to review the tools again."
                onConfirm={() => refresh()}
              />
            ) : (
              <button className="ext-link" onClick={() => refresh()}>
                <RefreshCw /> Refresh tools
              </button>
            )}
            {view.hasOAuth && (
              <Confirm
                label="Sign out"
                warning="Clear the saved OAuth credentials and tool approvals on this desktop? To revoke access at the provider, use your account settings there."
                onConfirm={() =>
                  run(async () => {
                    show(await change('server_sign_out', { id }))
                    reset(revision + 1)
                  })
                }
              />
            )}
            <Confirm
              label="Remove server"
              danger
              warning={'Remove @' + name + ' and its saved connection and tool approvals?'}
              onConfirm={() =>
                run(async () => {
                  await change('server_remove', { id })
                  back()
                })
              }
            />
          </div>
        )}
      </Panel>
    )
  }
  const visible = items?.filter((item) => matchesSettingsFilter(filter, item))
  return (
    <Panel busy={busy} error={error}>
      <button
        className="primary"
        onClick={() => {
          clear()
          editHeaders(false)
          show('add')
        }}
      >
        <Plus /> Add server
      </button>
      <p>Servers stay idle until you mention one. Only approved tools are available for that request.</p>
      {!visible && !error && <p role="status">Loading servers…</p>}
      {visible?.length === 0 && (
        <div className="ext-empty">
          <Plug size={22} />
          <strong>{filter ? 'No matching servers' : 'No servers added'}</strong>
          <p>
            Connect tools from a service or a trusted local program on your desktop. Skills work
            independently.
          </p>
        </div>
      )}
      {visible?.map((item) => {
        const meta =
          (item.transport === 'stdio' ? 'Local program' : 'Streamable HTTP') +
          ' · ' +
          (item.allowed.length
            ? item.allowed.length + ' of ' + item.tools.length + ' tools selected'
            : 'Choose tools to enable')
        return (
          <Row
            key={item.id}
            item={item}
            meta={meta}
            open={() => {
              clear()
              show(item)
            }}
            enable={
              item.allowed.length
                ? () => run(() => change('server_enable', { id: item.id, enabled: !item.enabled }))
                : undefined
            }
          />
        )
      })}
    </Panel>
  )
}
