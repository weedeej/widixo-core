import { useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Cloud, CloudAlert, UserRound, X } from 'lucide-react'
import type { DesktopAccountState } from '../shared/bridge'
import { IconButton, invoke, useEditor } from './editor'
import { presentDialog } from './dialog-motion'
import { useDialogRef } from './useDialogRef'

export function DesktopAccount({ onOpen }: { onOpen: (open: boolean) => void }) {
  const { progress } = useEditor()
  const [account, setAccount] = useState<DesktopAccountState>({})
  const [shown, show] = useState(false)
  const [command, setCommand] = useState('')
  const [error, report] = useState('')
  const [ref, attach] = useDialogRef()
  useEffect(() => {
    let current = true
    const update = (value: DesktopAccountState) => {
      setAccount(value)
      if (value.welcome) show(true)
    }
    const off = window.widixo.listen((event) => {
      if (event.type !== 'desktop_account') return
      current = false
      update(event.value)
    })
    void invoke('desktop_account')
      .then((value) => {
        if (current) update(value)
      })
      .catch(() => onOpen(false))
    return () => {
      current = false
      off()
    }
  }, [onOpen])
  useLayoutEffect(() => {
    const dialog = ref.current
    onOpen(shown)
    if (!dialog) return
    return presentDialog(dialog)
  }, [shown, onOpen])
  const connecting = command === 'desktop_signin'
  async function run(tool: string) {
    if (command) return
    report('')
    setCommand(tool)
    try {
      await invoke(tool)
      if (tool === 'desktop_sync' || tool === 'desktop_recover') show(false)
    } catch (e) {
      report(
        String(e)
          .replace(/^.*?Error invoking remote method '[^']+': /, '')
          .replace(/^Error: /, ''),
      )
    } finally {
      setCommand('')
    }
  }
  async function close() {
    if (connecting) return invoke('desktop_cancel_signin')
    if (command) return
    if (account.welcome) await invoke('desktop_guest')
    show(false)
    report('')
  }
  const busy = !!progress || !!command
  const warn = error || account.error
  return (
    <>
      <button className="saved" title="Widixo account" onClick={() => show(true)}>
        {account.email ? (
          account.error ? (
            <>
              <CloudAlert size={14} /> Sync needed
            </>
          ) : (
            <>
              <Cloud size={14} /> {account.pending || account.saving ? 'Syncing…' : 'Synced projects'}
            </>
          )
        ) : (
          <>
            <UserRound size={14} /> As guest
          </>
        )}
      </button>
      {shown &&
        createPortal(
          <dialog
            ref={attach}
            aria-labelledby="desktop-account-title"
            onKeyDown={(e) => e.stopPropagation()}
            onCancel={(e) => {
              e.preventDefault()
              void close()
            }}
          >
            <div className="dialog-inner">
              <div className="dialog-title">
                <h2 id="desktop-account-title">{account.email ?? 'Widixo account'}</h2>
                <IconButton label="Close dialog" disabled={!!command && !connecting} onClick={close}>
                  <X />
                </IconButton>
              </div>
              {warn && <p role="alert">{warn}</p>}
              <div className="actions end">
                {connecting ? (
                  <button className="btn" onClick={close}>
                    Cancel sign-in
                  </button>
                ) : (
                  <>
                    {account.email ? (
                      <button className="btn" disabled={busy} onClick={() => run('desktop_logout')}>
                        Sign out
                      </button>
                    ) : (
                      <button className="btn" disabled={!!command} onClick={close}>
                        As guest
                      </button>
                    )}
                    {!account.email || account.expired ? (
                      <button className="primary" disabled={busy} onClick={() => run('desktop_signin')}>
                        Sign in
                      </button>
                    ) : account.conflict ? (
                      <button className="primary" disabled={busy} onClick={() => run('desktop_recover')}>
                        Load synced copy
                      </button>
                    ) : (
                      <button
                        className="primary"
                        disabled={busy || account.saving}
                        onClick={() => run('desktop_sync')}
                      >
                        {command === 'desktop_sync' || account.saving ? 'Syncing…' : 'Sync now'}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </dialog>,
          document.querySelector('.app') ?? document.body,
        )}
    </>
  )
}
