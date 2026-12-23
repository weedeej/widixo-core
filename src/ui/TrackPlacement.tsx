import { useState, type FormEvent } from 'react'
import { visibleTracks, trackIdOf, type Timeline, type Track, type Clip } from '../shared/model'
import { useEditor } from './editor'

export function initialTrack(timeline: Timeline, type: Track, clip?: Clip) {
  const id = clip?.track === type ? trackIdOf(clip) : type
  const target = visibleTracks(timeline).find((row) => row.id === id)
  return target && !target.locked ? id : ''
}

// The empty select value requests an atomic insert or move onto a new track.
// No empty row or intermediate undo step is created.
export function TrackPlacement({
  type,
  value,
  onChange,
  move,
}: {
  type: Track
  value: string
  onChange: (id: string) => void
  move?: boolean
}) {
  const { project } = useEditor()
  const choices = visibleTracks(project.timeline).filter((row) => row.type === type)
  return (
    <label className={move ? 'ci-transition' : 'field'}>
      {move ? 'Move to track' : 'Track'}
      <select
        aria-label={move ? 'Move to track' : 'Track'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {choices.map((row) => (
          <option key={row.id} value={row.id} disabled={row.locked}>
            {row.name}
          </option>
        ))}
        <option value="">New {type} track</option>
      </select>
    </label>
  )
}

export function TrackInsert({ titleOnly }: { titleOnly: boolean }) {
  const { project, clip, time, run, open, progress, missing, mediaSelection } = useEditor()
  const [type, setType] = useState<Track>(titleOnly ? 'title' : (clip?.track ?? 'video'))
  const [text, setText] = useState('')
  const [source, setSource] = useState(mediaSelection[0])
  const [destination, setDestination] = useState(() =>
    titleOnly ? initialTrack(project.timeline, 'title', clip) : '',
  )
  const [saving, setSaving] = useState(false)
  const sources = project.media.filter(
    (m) => !missing.includes(m.id) && (type === 'audio' ? m.hasAudio : m.kind !== 'audio'),
  )
  const mediaId = sources.find((m) => m.id === source)?.id ?? sources[0]?.id
  const busy = saving || !!progress
  const needMedia = type !== 'title' && !mediaId
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (needMedia) return run('import')
    setSaving(true)
    const args = destination ? { trackId: destination } : { newTrack: true }
    const result =
      type === 'title'
        ? await run('add_title', { text, start: time, ...args })
        : await run('insert_clip', { mediaId, start: time, track: type, ...args })
    setSaving(false)
    if (result) open()
  }
  return (
    <form onSubmit={submit}>
      {!titleOnly && (
        <label className="field">
          Track type
          <select value={type} onChange={(e) => setType(e.target.value as Track)}>
            <option value="video">Video</option>
            <option value="audio">Audio</option>
            <option value="title">Title</option>
          </select>
        </label>
      )}
      {type === 'title' ? (
        <label className="field">
          Text
          <input
            autoFocus
            required
            value={text}
            maxLength={2000}
            placeholder="Your title"
            onChange={(e) => setText(e.target.value)}
          />
        </label>
      ) : (
        !needMedia && (
          <label className="field">
            Source
            <select value={mediaId} onChange={(e) => setSource(e.target.value)}>
              {sources.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )
      )}
      {titleOnly && <TrackPlacement type={type} value={destination} onChange={setDestination} />}
      <div className="actions end">
        <button type="button" className="btn" disabled={saving} onClick={() => open()}>
          Cancel
        </button>
        <button className="primary" disabled={busy || (type === 'title' && !text.trim())}>
          {titleOnly ? 'Add title' : needMedia ? 'Import' : 'Add track'}
        </button>
      </div>
    </form>
  )
}
