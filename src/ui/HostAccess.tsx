import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ShieldAlert, ShieldCheck } from 'lucide-react'
import type { HostApproval } from '../shared/bridge'
import { invoke, mobile, useEditor } from './editor'
import { presentDialog } from './dialog-motion'
import './host-access.css'

function Decision({
  title,
  detail,
  code = false,
  canRemember = false,
  mcpToolUpdate = false,
  decide,
}: {
  title: string
  detail: string
  code?: boolean
  canRemember?: boolean
  mcpToolUpdate?: boolean
  decide: (accept: boolean, always?: boolean) => Promise<void>
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, wait] = useState(false)
  const [error, report] = useState(false)
  useLayoutEffect(() => presentDialog(ref.current!), [])
  async function answer(accept: boolean, always?: boolean) {
    if (busy) return
    wait(true)
    try {
      await decide(accept, always)
    } catch {
      report(true)
      wait(false)
    }
  }
  return createPortal(
    <dialog
      ref={ref}
      className="host-decision wide"
      aria-labelledby="host-decision-title"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void answer(false)
      }}
    >
      <div className="dialog-inner">
        <h2 id="host-decision-title">{title}</h2>
        {code ? <pre tabIndex={0}>{detail}</pre> : <p>{detail}</p>}
        {error && <p role="alert">Could not save your decision. Try again.</p>}
        <div className="actions end">
          <button type="button" className="btn" disabled={busy} onClick={() => answer(false)}>
            Cancel
          </button>
          {canRemember && (
            <button type="button" className="btn" disabled={busy} onClick={() => answer(true, true)}>
              Allow always
            </button>
          )}
          <button type="button" className="primary" disabled={busy} onClick={() => answer(true)}>
            {mcpToolUpdate ? 'Approve update' : code ? 'Allow once' : 'Allow full access'}
          </button>
        </div>
      </div>
    </dialog>,
    document.querySelector('.app') ?? document.body,
  )
}

export function HostAccess() {
  const { settings, progress, run } = useEditor()
  const [confirm, setConfirm] = useState(false)
  const full = settings.hostAccess === 'full'
  return (
    <>
      <label className="host-access" data-full={full || undefined}>
        {full ? <ShieldAlert size={14} /> : <ShieldCheck size={14} />}
        {full ? 'Full access' : 'Request approval'}
        {!mobile && (
          <>
            <ChevronDown size={13} />
            <select
              aria-label="Host access"
              value={full ? 'full' : 'ask'}
              disabled={!!progress}
              onChange={(e) => {
                if (e.target.value === 'full') setConfirm(true)
                else void run('host_access', { mode: 'ask' })
              }}
            >
              <option value="ask">Request approval</option>
              <option value="full">Full access</option>
            </select>
          </>
        )}
      </label>
      {confirm && (
        <Decision
          title="Allow full access?"
          detail="The assistant can use your files and network to send HTTP requests, install packages, run scripts and render custom compositions from any enabled provider. It can apply a reviewed cut when you ask. Widixo skips these prompts for all projects and paired devices until you switch back to Request approval."
          decide={async (accept) => {
            if (accept) await invoke('host_access', { mode: 'full' })
            setConfirm(false)
          }}
        />
      )}
    </>
  )
}

export function HostApprovalDialog() {
  const [pending, setPending] = useState<HostApproval | null>(null)
  useEffect(() => {
    // Recover a pending decision if the renderer reloaded during an edit.
    let current = true
    const off = window.widixo.listen((event) => {
      if (event.type !== 'host_approval') return
      current = false
      setPending(event.value)
    })
    void invoke('pending_host_approval').then((value) => {
      if (current) setPending(value)
    })
    return () => {
      current = false
      off()
    }
  }, [])
  return pending ? (
    <Decision
      key={pending.id}
      title={pending.title}
      detail={pending.detail}
      code
      canRemember={!!pending.httpOriginKey}
      mcpToolUpdate={pending.mcpToolUpdate}
      decide={(accept, always) =>
        invoke('answer_host_approval', { id: pending.id, accept, ...(always && { always }) })
      }
    />
  ) : null
}
