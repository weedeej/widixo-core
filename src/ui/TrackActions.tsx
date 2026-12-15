import { useState, type FormEvent } from 'react'
import { ArrowLeftRight, ChevronsLeftRight, ChevronRight, Trash2, Volume2 } from 'lucide-react'
import type { Track } from '../shared/model'
import { useEditor } from './editor'

const operations = {
  shift_track: { label: 'Shift clips', icon: ArrowLeftRight },
  close_track_gaps: { label: 'Close gaps', icon: ChevronsLeftRight },
  set_track_volume: { label: 'Set volume', icon: Volume2 },
  clear_track: { label: 'Clear track', icon: Trash2 },
}
type Operation = keyof typeof operations
export const trackNames = { video: 'Video', title: 'Title', audio: 'Audio' }

export function TrackActions({
  track,
  saving,
  setSaving,
}: {
  track: Track
  saving: boolean
  setSaving: (value: boolean) => void
}) {
  const { project, run, progress, open, notify } = useEditor()
  const clips = project.timeline.clips.filter((c) => c.track === track)
  const count = clips.length
  const title = trackNames[track]
  const label = count + (count === 1 ? ' clip' : ' clips')
  const [action, choose] = useState<Operation>()
  const [earlier, setEarlier] = useState(false)
  const [seconds, setSeconds] = useState('1')
  const [keep, setKeep] = useState(false)
  const [percent, setPercent] = useState('100')
  if (!count) return <p>This track is empty. Add a clip to use track actions.</p>
  const start = Math.min(...clips.map((c) => c.start))
  const tooEarly = action === 'shift_track' && earlier && Number(seconds) > start + 1e-6
  const summaries = {
    shift_track: 'Move the entire track earlier or later.',
    close_track_gaps: 'Bring clips together in playback order.',
    set_track_volume:
      track === 'video'
        ? 'Adjust the original sound of every shot.'
        : 'Set the same level for every audio clip.',
    clear_track: 'Remove all clips from this track.',
  }
  if (!action)
    return (
      <div className="track-actions">
        <p>{label} · Other tracks stay in place. Undo reverses the entire change.</p>
        {(Object.keys(operations) as Operation[])
          .filter((key) => key !== 'set_track_volume' || track !== 'title')
          .map((key) => {
            const { label, icon: Icon } = operations[key]
            return (
              <button
                key={key}
                className={key === 'clear_track' ? 'destructive' : ''}
                onClick={() => choose(key)}
                disabled={!!progress}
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
      </div>
    )
  const operation = action
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (progress || saving || tooEarly) return
    const args = {
      shift_track: { seconds: Number(seconds) * (earlier ? -1 : 1) },
      close_track_gaps: { preserveLeadingGap: keep },
      set_track_volume: { volume: Number(percent) / 100 },
      clear_track: {},
    }[operation]
    setSaving(true)
    const result = await run(operation, { track, ...args })
    setSaving(false)
    if (!result?.data) return
    open()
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
      {action === 'clear_track' && (
        <p>
          Remove {label} from the {title.toLowerCase()} track? Your media and other tracks will stay
          intact. You can undo this in one step.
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
          disabled={!!progress || saving || tooEarly}
          className={action === 'clear_track' ? 'primary clear-track' : 'primary'}
        >
          {saving
            ? 'Applying…'
            : action === 'clear_track'
              ? 'Remove ' + label
              : operations[action].label}
        </button>
      </div>
    </form>
  )
}
