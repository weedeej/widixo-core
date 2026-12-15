import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { ServerHeader } from '../shared/extensions'

export function readHeaders(data: FormData): ServerHeader[] {
  const values = data.getAll('headerValue')
  return data.getAll('headerName').map((name, index) => ({
    name: String(name).trim(),
    value: String(values[index]).trim(),
  }))
}

export function McpHeaders({ count = 0 }: { count?: number }) {
  const [enabled, enable] = useState(!!count)
  const [rows, setRows] = useState([0])
  const next = useRef(1)
  return (
    <section className="mcp-headers">
      <div className="ext-row">
        <strong>Custom headers</strong>
        <button
          type="button"
          role="switch"
          className="ext-switch"
          aria-label="Custom headers"
          aria-checked={enabled}
          onClick={() => enable(!enabled)}
        />
      </div>
      {enabled ? (
        <>
          <p>
            {count ? 'Re-enter all headers to replace the saved set. ' : ''}
            Values are encrypted on this desktop and sent only to the server URL.
          </p>
          {rows.map((id, index) => (
            <div className="mcp-header" key={id}>
              <input
                aria-label={'Header name ' + (index + 1)}
                name="headerName"
                placeholder="X-API-Key"
                required
                autoComplete="off"
                spellCheck={false}
                maxLength={128}
              />
              <input
                aria-label={'Header value ' + (index + 1)}
                name="headerValue"
                type="password"
                autoComplete="new-password"
                placeholder="Value"
                required
                maxLength={8192}
              />
              <button
                type="button"
                className="btn"
                aria-label={'Remove header ' + (index + 1)}
                onClick={() => {
                  if (rows.length === 1) enable(false)
                  else setRows(rows.filter((row) => row !== id))
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <button
            className="ext-link"
            type="button"
            disabled={rows.length >= 24}
            onClick={() => setRows([...rows, next.current++])}
          >
            <Plus size={15} /> Add header
          </button>
        </>
      ) : count ? (
        <p>Reconnecting will remove all saved headers.</p>
      ) : null}
    </section>
  )
}
