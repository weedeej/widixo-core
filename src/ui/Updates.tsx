import { useEffect, useState } from 'react'
import { ArrowDownToLine, FolderOpen, RefreshCw } from 'lucide-react'
import type { UpdateStatus } from '../shared/updates'
import { invoke, useEditor } from './editor'

// Rendered only after the project state has loaded. A blank window or a
// failed React boot must not advance the launcher's active version.
export function UpdateNotice() {
  const { open, notify } = useEditor()
  const [available, setAvailable] = useState('')
  useEffect(() => {
    let active = true
    void invoke('editor_ready')
      .then((reason) => {
        if (reason && active) notify(reason)
      })
      .catch(() => {})
    const check = () =>
      invoke('check_update')
        .then((status: UpdateStatus) => {
          if (active) setAvailable(status.state === 'available' ? status.latest : '')
        })
        .catch(() => {
          if (active) setAvailable('')
        })
    void check()
    const timer = setInterval(check, 5 * 60 * 1000)
    window.addEventListener('updates-changed', check)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('updates-changed', check)
    }
  }, [])
  if (!available) return null
  return (
    <button className="btn version-alert" onClick={() => open({ settings: 'updates' })}>
      <ArrowDownToLine size={14} />
      Update to {available}
    </button>
  )
}

function amount(bytes: number) {
  if (!bytes) return 'Reuses local files'
  return (
    (bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.ceil(bytes / 1024) + ' KB') +
    ' to copy'
  )
}
export function Updates() {
  const { progress } = useEditor()
  const [status, set] = useState<UpdateStatus>()
  const [waiting, wait] = useState(false)
  const [error, report] = useState('')
  async function request(tool: string, version?: string) {
    wait(true)
    report('')
    try {
      const value = await invoke(tool, version ? { version } : {})
      if (value && tool !== 'apply_update') {
        set(value)
        if (tool !== 'check_update' || status) window.dispatchEvent(new Event('updates-changed'))
      }
    } catch (e) {
      const text = String(e).split('Error: ').at(-1) ?? ''
      report(
        /^(Wait for|The available|This update|The new host|Another build|Stopped|The release folder)/.test(
          text,
        )
          ? text
          : /ENOSPC/.test(text)
            ? 'Free some disk space and try again.'
            : 'Could not verify the update. Choose a complete, signed Widixo release folder.',
      )
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    void request('check_update')
  }, [])
  const disabled = waiting || !!progress
  const available = status?.state === 'available' ? status : undefined
  return (
    <section className="version-settings">
      <div className="info-row">
        <span>
          <strong>Widixo {status?.current}</strong>
          <small>
            {waiting
              ? 'Checking release…'
              : available
                ? 'Version ' + available.latest + ' available · ' + amount(available.bytes)
                : status?.state === 'current'
                  ? 'Up to date'
                  : status?.state === 'unmanaged'
                    ? 'Use the desktop launcher for automatic checks.'
                    : status?.state === 'no-feed'
                      ? 'Choose the folder containing your releases.'
                      : ''}
          </small>
        </span>
        {status?.state !== 'unmanaged' && (
          <button className="btn" disabled={disabled} onClick={() => request('check_update')}>
            <RefreshCw size={14} />
            Check for updates
          </button>
        )}
      </div>
      {status?.state !== 'unmanaged' && (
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
      {available && (
        <div className="actions end">
          <button
            className="primary"
            disabled={disabled}
            onClick={() => request('apply_update', available.latest)}
          >
            Update and restart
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
