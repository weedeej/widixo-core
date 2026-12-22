import { useLayoutEffect, useRef, useState } from 'react'
import { libraryRequirementSchema } from '../shared/extensions'
import { invoke } from './editor'

export function LibraryVersion({
  name,
  label,
  value,
  change,
}: {
  name: string
  label: string
  value: string
  change: (version: string) => void
}) {
  const control = useRef<HTMLSelectElement>(null)
  const pending = useRef(false)
  const open = useRef(false)
  const [versions, setVersions] = useState<string[] | null>()
  const valid = libraryRequirementSchema.shape.name.safeParse(name).success

  async function load() {
    if (!valid || pending.current || versions) return
    pending.current = true
    setVersions(undefined)
    try {
      const list: string[] = await invoke('library_versions', { name })
      setVersions(list.length ? list : null)
    } catch {
      setVersions(null)
    } finally {
      pending.current = false
    }
  }

  // Some native pickers snapshot their options when opened. Wait for the
  // first response to commit, and never steal focus back from another field.
  useLayoutEffect(() => {
    if (!open.current || versions === undefined) return
    open.current = false
    const select = control.current
    if (select && document.activeElement === select && !select.matches(':disabled')) {
      try {
        select.showPicker()
      } catch {
        // A slow response can outlive user activation. The next tap opens it normally.
      }
    }
  }, [versions])

  return (
    <select
      ref={control}
      aria-label={label}
      title={value || label}
      value={value}
      disabled={!valid}
      onFocus={load}
      onPointerDown={load}
      onMouseDown={(event) => {
        if (versions || event.button !== 0 || !event.currentTarget.showPicker) return
        event.preventDefault()
        open.current = true
        event.currentTarget.focus()
        void load()
      }}
      onBlur={() => (open.current = false)}
      onChange={(event) => {
        if (event.target.value === 'retry') void load()
        else change(event.target.value)
      }}
    >
      {!value && (
        <option value="" disabled>
          Version
        </option>
      )}
      {value && !versions?.includes(value) && <option value={value}>{value}</option>}
      {versions?.map((version) => (
        <option key={version}>{version}</option>
      ))}
      {versions === null && <option value="retry">Retry loading versions</option>}
      {versions === undefined && valid && <option disabled>Loading…</option>}
    </select>
  )
}
