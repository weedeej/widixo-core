import { useEffect, useState } from 'react'
import { Download, FolderOpen, RotateCcw } from 'lucide-react'
import type { WorkshopStatus } from '../shared/bridge'
import { mobile, useEditor } from './editor'

type Task = 'check' | 'prepare'

function workspaceLabel(task?: Task, status?: WorkshopStatus, failed = false) {
  if (task === 'prepare') return 'Preparing workspace…'
  if (task === 'check') return 'Checking desktop…'
  if (failed) return 'Check the desktop and try again'
  if (!status) return 'Check when the current task finishes'
  if (status.ready) return 'Ready'
  return status.node ? 'Setup available' : 'Install Node.js and npm for custom scripts'
}

export function WorkshopSettings() {
  const { progress, run } = useEditor()
  const [status, setStatus] = useState<WorkshopStatus>()
  const [task, setTask] = useState<Task>()
  const [failed, setFailed] = useState(false)
  const busy = !!task || !!progress

  async function refresh(action: Task) {
    if (busy) return
    setTask(action)
    setFailed(false)
    try {
      const next = await run(action === 'prepare' ? 'prepare_workshop' : 'workshop_status')
      if (typeof next?.ready === 'boolean') setStatus(next)
      else {
        setStatus(undefined)
        setFailed(true)
      }
    } finally {
      setTask(undefined)
    }
  }

  useEffect(() => {
    void refresh('check')
  }, [])

  return (
    <section className="workshop-settings">
      <div className="info-row" role="status">
        <i className={status?.ready && !task ? 'online' : ''} />
        <span>
          <strong>{workspaceLabel(task, status, failed)}</strong>
          {status && !task && (
            <small>
              Remotion {status.version} · {status.cpus} CPU {status.cpus === 1 ? 'thread' : 'threads'} ·{' '}
              {status.memoryGB} GB RAM · {status.freeGB} GB disk space free
            </small>
          )}
        </span>
        <button
          type="button"
          aria-label="Check workspace again"
          title="Check workspace again"
          className="icon"
          disabled={busy}
          onClick={() => refresh('check')}
        >
          <RotateCcw />
        </button>
      </div>
      {status?.detail && !task && <p>{status.detail}</p>}
      <p>
        Timeline renders run on your desktop. Custom Remotion projects use Node.js and npm on this
        computer. Prepare downloads the project dependencies.
      </p>
      <p>
        Custom scripts and package installs require approval on the desktop. They run with your account’s
        file and network access. Review the instructions before granting access.
      </p>
      <p>
        The assistant can search public documentation without opening a browser. Parallel reviews use
        additional Codex tokens.
      </p>
      <div className="actions wrap">
        {status?.node && !status.ready && (
          <button type="button" className="primary" disabled={busy} onClick={() => refresh('prepare')}>
            <Download /> Prepare workspace
          </button>
        )}
        {!mobile && (
          <button type="button" className="btn" disabled={busy} onClick={() => run('open_workshop')}>
            <FolderOpen /> Open folder
          </button>
        )}
      </div>
    </section>
  )
}
