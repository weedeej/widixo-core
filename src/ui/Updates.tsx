import { useEffect, useSyncExternalStore } from 'react'
import { ArrowDownToLine, FolderOpen, RefreshCw } from 'lucide-react'
import type { UpdateStatus } from '../shared/updates'
import { invoke, useEditor } from './editor'

type Action = 'check_update' | 'choose_updates' | 'apply_update'
type UpdateView = {
  status?: UpdateStatus
  pending?: Action
  error?: string
  downloaded?: boolean
}

// The title bar and settings share the same check, even if the user opens or
// closes settings during a download. A manual refresh bypasses the host cache.
let view: UpdateView = {}
const changed = 'updates-changed'
function subscribe(listener: () => void) {
  window.addEventListener(changed, listener)
  return () => window.removeEventListener(changed, listener)
}
function publish(next: UpdateView) {
  view = next
  window.dispatchEvent(new Event(changed))
}
function useUpdates() {
  return useSyncExternalStore(subscribe, () => view)
}

function updateError(e: unknown, github: boolean) {
  const text = String(e).split('Error: ').at(-1) ?? ''
  if (
    /^(Wait for|The available|This update|The new host|Another build|Stopped|The release folder|Could not download|Could not check GitHub)/.test(
      text,
    )
  )
    return text
  if (/ENOSPC/.test(text)) return 'Free some disk space and try again.'
  return github
    ? 'Could not verify the GitHub download. Check for updates and try again.'
    : 'Could not verify the update. Choose a complete, signed Widixo release folder.'
}

async function request(action: Action, args: { manual?: true; version?: string } = {}) {
  const { status, pending } = view
  if (pending) return
  publish({ status, pending: action })
  try {
    const result = await invoke(action, args)
    if (action === 'apply_update') {
      publish({ status, downloaded: result?.downloaded })
    } else {
      publish({ status: result })
    }
  } catch (e) {
    publish({
      status: action === 'apply_update' ? status : undefined,
      error: updateError(e, !!status?.github),
    })
  }
}

// Rendered only after the project state has loaded. A blank window or a
// failed React boot must not advance the launcher's active version.
export function UpdateNotice() {
  const { open, notify } = useEditor()
  const { status } = useUpdates()
  useEffect(() => {
    let active = true
    void invoke('editor_ready')
      .then((reason) => {
        if (reason && active) notify(reason)
      })
      .catch(() => {})
    const check = () => request('check_update')
    void check()
    const timer = setInterval(check, 5 * 60 * 1000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [])
  if (status?.state !== 'available') return null
  return (
    <button className="btn version-alert" onClick={() => open({ settings: 'updates' })}>
      <ArrowDownToLine size={14} />
      Update to {status.latest}
    </button>
  )
}

function description({ status, pending, downloaded }: UpdateView) {
  if (pending === 'apply_update') return status?.github ? 'Downloading update…' : 'Verifying update…'
  if (pending) return 'Checking release…'
  if (downloaded) return 'Extract the downloaded ZIP into a new folder.'
  switch (status?.state) {
    case 'available': {
      const { bytes, latest, github } = status
      const amount =
        bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.ceil(bytes / 1024) + ' KB'
      const size = bytes ? amount + (github ? ' to download' : ' to copy') : 'Reuses local files'
      return 'Version ' + latest + ' available · ' + size
    }
    case 'current':
      return 'Up to date'
    case 'unmanaged':
      return 'Use the desktop launcher for automatic checks.'
    case 'no-feed':
      return 'Choose the folder containing your releases.'
    case 'offline':
      return 'Could not reach GitHub. Try again later.'
    case 'invalid':
      return 'Could not verify the GitHub release.'
  }
}

export function Updates() {
  const { progress } = useEditor()
  const current = useUpdates()
  const { status, pending, error } = current
  const disabled = !!pending || !!progress
  const github = status?.github
  return (
    <section className="version-settings">
      <div className="info-row">
        <span>
          <strong>Widixo {status?.current}</strong>
          <small role="status">{description(current)}</small>
        </span>
        {status?.state !== 'unmanaged' && (
          <button
            className="btn"
            disabled={disabled}
            onClick={() => request('check_update', { manual: true })}
          >
            <RefreshCw size={14} />
            Check for updates
          </button>
        )}
      </div>
      {!github && status?.state !== 'unmanaged' && (status || error) && (
        <div className="info-row">
          <span className="release-folder" title={status?.folder}>
            {status?.folder || 'Update folder'}
          </span>
          <button className="btn" disabled={disabled} onClick={() => request('choose_updates')}>
            <FolderOpen size={14} />
            Choose folder
          </button>
        </div>
      )}
      {status?.state === 'available' && (
        <div className="actions end">
          <button
            className="primary"
            disabled={disabled}
            onClick={() => request('apply_update', { version: status.latest })}
          >
            {github === 'Setup'
              ? 'Download and install'
              : github === 'Portable'
                ? 'Download ZIP'
                : 'Update and restart'}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
    </section>
  )
}
