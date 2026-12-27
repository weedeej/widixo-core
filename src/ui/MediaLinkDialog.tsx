import { useLayoutEffect, useState } from 'react'
import { invoke } from './editor'
import { presentDialog } from './dialog-motion'
import { useDialogRef } from './useDialogRef'
import './brief.css'

export function MediaLinkDialog({ id, kind = 'media' }: { id: string; kind?: 'media' | 'web' }) {
  const [dialog, attach] = useDialogRef()
  const [url, setUrl] = useState('')
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  useLayoutEffect(() => presentDialog(dialog.current!), [])
  async function submit(stop = false) {
    if (busy) return
    wait(true)
    try {
      if (stop) await invoke('cancel')
      else await invoke('answer_media_link', { id, url: url.trim() })
    } catch {
      report(stop ? 'Could not stop the edit. Try again.' : 'Check the public HTTPS link and try again.')
      wait(false)
    }
  }
  return (
    <dialog
      ref={attach}
      className="brief-dialog"
      aria-labelledby="media-link-question"
      onCancel={(event) => event.preventDefault()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <form
        className="brief-inner"
        style={{ paddingTop: 'var(--pad)' }}
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <h2 id="media-link-question">This link requires sign-in. Enter a public HTTPS {kind} link.</h2>
        <label className="field">
          <input
            type="url"
            required
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-label={`Public ${kind} URL`}
            placeholder="https://…"
            readOnly={busy}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button className="btn" type="button" disabled={busy} onClick={() => submit(true)}>
            Stop
          </button>
          <button className="primary" type="submit" disabled={busy || !url.trim()}>
            {kind === 'web' ? 'Continue' : 'Import'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
