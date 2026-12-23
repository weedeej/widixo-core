import { useState, type FormEvent } from 'react'
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ChevronsLeftRight,
  ChevronRight,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Pencil,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { trackIdOf, visibleTracks, type TimelineTrack } from '../shared/model'
import { IconButton, useEditor } from './editor'

const operations = {
  shift_track: { label: 'Shift clips', icon: ArrowLeftRight },
  close_track_gaps: { label: 'Close gaps', icon: ChevronsLeftRight },
  set_track_volume: { label: 'Set volume', icon: Volume2 },
  clear_track: { label: 'Clear track', icon: Trash2 },
}
type Operation = keyof typeof operations | 'rename' | 'remove'

export function TrackActions({
  track,
  saving,
  setSaving,
}: {
  track: TimelineTrack
  saving: boolean
  setSaving: (value: boolean) => void
}) {
  const { project, run, progress, open, notify } = useEditor()
  const { id: trackId, name: title, type, muted, hidden, locked } = track
  const clips = project.timeline.clips.filter((c) => trackIdOf(c) === trackId)
  const count = clips.length
  const siblings = visibleTracks(project.timeline).filter((row) => row.type === type)
  const index = siblings.findIndex((row) => row.id === trackId)
  const label = count + (count === 1 ? ' clip' : ' clips')
  const [action, choose] = useState<Operation>()
  const [name, rename] = useState(title)
  const [earlier, setEarlier] = useState(false)
  const [seconds, setSeconds] = useState('1')
  const [keep, setKeep] = useState(false)
  const [percent, setPercent] = useState('100')
  const busy = !!progress || saving
  async function change(tool: string, args: Record<string, unknown>) {
    if (busy) return
    setSaving(true)
    const result = await run(tool, { trackId, ...args })
    setSaving(false)
    if (result) open()
    return result
  }
  const start = Math.min(...clips.map((c) => c.start))
  const tooEarly = action === 'shift_track' && earlier && Number(seconds) > start + 1e-6
  const summaries = {
    shift_track: 'Move the entire track earlier or later.',
    close_track_gaps: 'Bring clips together in playback order.',
    set_track_volume:
      type === 'video'
        ? 'Adjust the original sound of every shot.'
        : 'Set the same level for every audio clip.',
    clear_track: 'Remove all clips from this track.',
  }
  if (!action)
    return (
      <>
        <div className="actions">
          <IconButton label="Rename track" disabled={busy} onClick={() => choose('rename')}>
            <Pencil />
          </IconButton>
          {type !== 'audio' && (
            <IconButton
              label={hidden ? 'Show track' : 'Hide track'}
              disabled={busy}
              active={hidden}
              onClick={() => change('update_track', { hidden: !hidden })}
            >
              {hidden ? <EyeOff /> : <Eye />}
            </IconButton>
          )}
          {type !== 'title' && (
            <IconButton
              label={muted ? 'Unmute track' : 'Mute track'}
              disabled={busy}
              active={muted}
              onClick={() => change('update_track', { muted: !muted })}
            >
              {muted ? <VolumeX /> : <Volume2 />}
            </IconButton>
          )}
          <IconButton
            label={locked ? 'Unlock track' : 'Lock track'}
            disabled={busy}
            active={locked}
            onClick={() => change('update_track', { locked: !locked })}
          >
            {locked ? <Lock /> : <LockOpen />}
          </IconButton>
          {siblings.length > 1 && (
            <>
              <div className="spacer" />
              <IconButton
                label="Move track up"
                disabled={busy || locked || !siblings[index - 1]}
                onClick={() => change('reorder_track', { targetId: siblings[index - 1].id })}
              >
                <ArrowUp />
              </IconButton>
              <IconButton
                label="Move track down"
                disabled={busy || locked || !siblings[index + 1]}
                onClick={() => change('reorder_track', { targetId: siblings[index + 1].id })}
              >
                <ArrowDown />
              </IconButton>
            </>
          )}
        </div>
        <div className="track-actions">
          {count > 0 &&
            (Object.keys(operations) as (keyof typeof operations)[])
              .filter((key) => key !== 'set_track_volume' || type !== 'title')
              .map((key) => {
                const { label, icon: Icon } = operations[key]
                return (
                  <button
                    key={key}
                    className={key === 'clear_track' ? 'destructive' : ''}
                    onClick={() => choose(key)}
                    disabled={busy || locked}
                  >
                    <Icon />
                    <span>
                      <strong>{label}</strong>
                      <small>{summaries[key]}</small>
                    </span>
                    <ChevronRight />
                  </button>
                )
              })}
          {trackId !== type && (
            <button className="destructive" disabled={busy || locked} onClick={() => choose('remove')}>
              <Trash2 />
              <span>
                <strong>Delete track</strong>
              </span>
              <ChevronRight />
            </button>
          )}
        </div>
      </>
    )
  const operation = action
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || tooEarly) return
    if (operation === 'rename') return change('update_track', { name: name.trim() })
    if (operation === 'remove') return change('remove_track', {})
    const args = {
      shift_track: { seconds: Number(seconds) * (earlier ? -1 : 1) },
      close_track_gaps: { preserveLeadingGap: keep },
      set_track_volume: { volume: Number(percent) / 100 },
      clear_track: {},
    }[operation]
    const result = await change(operation, args)
    if (!result?.data) return
    const n = result.data.affected
    const verb = {
      clear_track: 'removed',
      shift_track: 'moved',
      close_track_gaps: 'moved',
      set_track_volume: 'updated',
    }[operation]
    notify(n ? title + ' · ' + n + (n === 1 ? ' clip ' : ' clips ') + verb : 'No changes needed')
  }
  return (
    <form onSubmit={submit}>
      {action === 'rename' && (
        <label className="field">
          Track name
          <input autoFocus required value={name} onChange={(e) => rename(e.target.value)} />
        </label>
      )}
      {action === 'remove' && (
        <p>
          Delete “{title}” and {label}?
        </p>
      )}
      {action === 'clear_track' && (
        <p>
          Remove {label} from “{title}”? Your media and other tracks will stay intact. You can undo this
          in one step.
        </p>
      )}
      {action === 'shift_track' && (
        <>
          <p>Move {label} together, keeping the gaps between them.</p>
          <div className="fields">
            <label className="field">
              Direction
              <select
                value={earlier ? 'earlier' : 'later'}
                onChange={(e) => setEarlier(e.target.value === 'earlier')}
              >
                <option value="later">Later</option>
                <option value="earlier" disabled={!start}>
                  Earlier
                </option>
              </select>
            </label>
            <label className="field">
              Seconds
              <input
                required
                type="number"
                min="0.001"
                step="any"
                value={seconds}
                inputMode="decimal"
                onChange={(e) => setSeconds(e.target.value)}
              />
            </label>
          </div>
          {tooEarly && (
            <p role="alert">
              The first clip starts at {Number(start.toFixed(4))} s. Choose a smaller shift.
            </p>
          )}
        </>
      )}
      {action === 'close_track_gaps' && (
        <>
          <p>
            Move {label} together in playback order. The first clip will start at{' '}
            {keep ? Number(start.toFixed(4)) : 0} s.
          </p>
          {start > 0 && (
            <label className="track-keep">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep
              the gap before the first clip
            </label>
          )}
        </>
      )}
      {action === 'set_track_volume' && (
        <>
          <p>
            {summaries[action]} This replaces individual clip levels. Use 0% to mute or 100% for the
            original level.
          </p>
          <label className="field">
            Volume (%)
            <input
              type="number"
              min={0}
              max={400}
              required
              step="any"
              value={percent}
              inputMode="decimal"
              onChange={(e) => setPercent(e.target.value)}
            />
          </label>
          <input
            className="track-volume"
            type="range"
            aria-label="Adjust volume"
            min={0}
            max={400}
            step={1}
            value={Number(percent)}
            onChange={(e) => setPercent(e.target.value)}
          />
        </>
      )}
      <div className="actions end">
        <button type="button" className="btn" disabled={saving} onClick={() => choose(undefined)}>
          Back
        </button>
        <button
          type="submit"
          disabled={busy || tooEarly || (action === 'rename' && !name.trim())}
          className={action === 'clear_track' || action === 'remove' ? 'primary clear-track' : 'primary'}
        >
          {saving
            ? 'Applying…'
            : action === 'rename'
              ? 'Rename track'
              : action === 'remove'
                ? 'Delete track'
                : action === 'clear_track'
                  ? 'Remove ' + label
                  : operations[action].label}
        </button>
      </div>
    </form>
  )
}
