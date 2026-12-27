import { useRef, useState } from 'react'
import { AudioLines, Check, Download, FolderOpen, Plus, Trash2 } from 'lucide-react'
import { asset } from '../shared/bridge'
import { visibleTracks, type Media } from '../shared/model'
import { initialTrack, TrackPlacement } from './TrackPlacement'
import { evaluateSync } from '../shared/edit'
import { clock, mobile, stamp, useEditor, Waveform } from './editor'
import { SourcePlayer } from './SourcePlayer'
import { cloud } from './cloud-mode'

export function ImportUrl({ onImported }: { onImported: (id: string) => void }) {
  const { run, open, notify, progress } = useEditor()
  const [url, setUrl] = useState('')
  const [busy, wait] = useState(false)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!url.trim() || busy || progress) return
        const form = e.currentTarget
        wait(true)
        const result = await run('import_url', { url: url.trim() })
        wait(false)
        if (result?.data?.mediaId) {
          if (form.isConnected) {
            open()
            onImported(result.data.mediaId)
          }
          notify('Added ' + result.data.name + ' to the library')
        } else if (form.isConnected) {
          const input = form.querySelector('input')
          input?.focus()
          input?.select()
        }
      }}
    >
      <label className="field">
        <input
          type="url"
          aria-label="Media URL"
          placeholder="https://…"
          required
          autoFocus
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          readOnly={busy}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      <div className="actions end">
        <button className="primary" type="submit" disabled={busy || !!progress || !url.trim()}>
          <Download size={15} />
          {busy ? 'Importing…' : 'Import'}
        </button>
      </div>
    </form>
  )
}

export function Source({ item }: { item: Media }) {
  const { project, missing, run, open, progress, setPanel, clip } = useEditor()
  const m = project.media.find((m) => m.id === item.id) ?? item
  const type = m.kind === 'audio' ? 'audio' : 'video'
  const [trackId, setTrack] = useState(() => initialTrack(project.timeline, type, clip))
  const [note, setNote] = useState(m.context ?? '')
  const [sheet, setSheet] = useState('')
  const [revision, refresh] = useState(0)
  const offline = missing.includes(m.id)
  const player = useRef<HTMLMediaElement>(null)
  // Only a direct Play action should start playback. Returning from a sheet
  // restores the inspected frame, while a replacement file starts paused.
  const [resumeAt, setResumeAt] = useState<number | undefined>(offline ? 0 : undefined)
  const music = m.music
  async function analyze(tool: string) {
    const result = await run(tool, { mediaId: m.id })
    if (result?.images?.length) {
      if (!sheet) setResumeAt(player.current?.currentTime ?? 0)
      setSheet(result.images[0])
    }
  }
  async function save() {
    if (note !== (m.context ?? '')) return run('context', { id: m.id, context: note })
    return true
  }
  return (
    <>
      <div className="source-player">
        {offline ? (
          <button className="btn" onClick={() => run('relink', { id: m.id })}>
            Locate missing file
          </button>
        ) : sheet ? (
          <button title="Back to source" onClick={() => setSheet('')}>
            <img src={asset(sheet)} />
          </button>
        ) : (
          <SourcePlayer
            key={m.path + ':' + revision}
            media={m}
            player={player}
            start={resumeAt}
            autoPlay={resumeAt === undefined && m.path === item.path}
          />
        )}
      </div>
      <div className="info-row">
        <span>
          {m.kind !== 'image' && clock(m.duration)}{' '}
          {m.width > 0 && (m.kind === 'image' ? '' : ' · ') + m.width + ' × ' + m.height}{' '}
          {m.fps > 0 && ' · ' + Number(m.fps.toFixed(2)) + ' fps'}
        </span>
        {!offline && (
          <button
            title="Re-probe this source or locate its replacement"
            onClick={async () => {
              if (await run('relink', { id: m.id })) {
                setResumeAt(0)
                refresh((v) => v + 1)
                setSheet('')
              }
            }}
          >
            Relink
          </button>
        )}
        <button
          title={cloud ? 'Download original' : mobile ? 'Save to device' : 'Show original'}
          onClick={() => run('reveal', { file: m.path })}
        >
          {mobile || cloud ? <Download /> : <FolderOpen />}
        </button>
      </div>
      <label className="field">
        Story notes
        <textarea
          value={note}
          maxLength={3000}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Who’s in this shot? What matters?"
          rows={2}
        />
      </label>
      {!offline && (
        <div className="actions wrap">
          {m.kind !== 'audio' && (
            <button className="btn" onClick={() => (sheet ? setSheet('') : analyze('inspect_frames'))}>
              {sheet ? 'Source' : 'Frames'}
            </button>
          )}
          {m.kind === 'video' && (
            <>
              <button className="btn" onClick={() => analyze('detect_scenes')}>
                Detect cuts
              </button>
              <button className="btn" onClick={() => analyze('analyze_motion')}>
                Motion
              </button>
            </>
          )}
          {m.hasAudio && (
            <>
              <button className="btn" onClick={() => analyze('analyze_music')}>
                Analyze music
              </button>
              {!cloud && (
                <button className="btn" onClick={() => analyze('transcribe')}>
                  Transcribe
                </button>
              )}
            </>
          )}
        </div>
      )}
      {(music || m.scenes || m.motion || m.transcript) && (
        <div className="analysis">
          {music && (
            <p>
              {music.bpm || 'No clear'} BPM · {music.beats.length} beats · {music.downbeats.length}{' '}
              downbeats · {Math.round(music.confidence * 100)}% confidence
            </p>
          )}
          {music?.sections.map((s, i) => (
            <span key={i}>
              {clock(s.start)}–{clock(s.end)} {s.label}　
            </span>
          ))}
          {m.scenes && (
            <p>
              {m.scenes.length} cuts　{m.scenes.map((t) => stamp(t, m.fps)).join(' · ')}
            </p>
          )}
          {m.motion && (
            <>
              <p>Motion</p>
              <Waveform samples={m.motion.map((m) => m.score)} />
            </>
          )}
          {m.transcript &&
            (m.transcript.length ? (
              m.transcript.map((s, i) => (
                <p key={i}>
                  {clock(s.start)}　{s.text}
                </p>
              ))
            ) : (
              <p>No speech detected</p>
            ))}
        </div>
      )}
      {!offline && <TrackPlacement type={type} value={trackId} onChange={setTrack} />}
      <div className="actions">
        <button
          className="danger"
          title="Remove from library"
          onClick={async () => {
            if (await run('remove_media', { id: m.id })) open()
          }}
        >
          <Trash2 />
          Remove
        </button>
        <div className="spacer" />
        <button
          className="btn"
          disabled={!!progress}
          onClick={async () => {
            if (await save()) open()
          }}
        >
          Done
        </button>
        <button
          className="primary"
          disabled={offline || !!progress}
          onClick={async () => {
            if (
              (await save()) &&
              (await run('insert_clip', {
                mediaId: m.id,
                ...(trackId ? { trackId } : { newTrack: true }),
              }))
            ) {
              open()
              if (mobile) setPanel('timeline')
            }
          }}
        >
          <Plus />
          Add to timeline
        </button>
      </div>
    </>
  )
}

export function Sync() {
  const { project, run, open, seek } = useEditor()
  const stats = evaluateSync(project)
  const sources = project.media.filter((m) => m.hasAudio)
  const tracks = visibleTracks(project.timeline).filter((t) => t.type !== 'title')
  return (
    <>
      <label className="field">
        Beat track
        <select
          value={project.timeline.beatTrackId ?? ''}
          onChange={(e) => run('set_beat_track', e.target.value ? { trackId: e.target.value } : {})}
        >
          <option value="">Automatic</option>
          {tracks.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      </label>
      {sources.length ? (
        sources.map((m) => (
          <div key={m.id} className="info-row">
            <AudioLines />
            <span>{m.name}</span>
            {m.music ? (
              <small>
                {m.music.bpm || 'No clear'} BPM · {m.music.beats.length} beats
              </small>
            ) : (
              <button className="btn" onClick={() => run('analyze_music', { mediaId: m.id })}>
                Analyze
              </button>
            )}
          </div>
        ))
      ) : (
        <p>Import a soundtrack or a clip with audio.</p>
      )}
      {stats.score === null ? (
        <p>Analyze an audible track on the timeline to compare its beats with video cuts.</p>
      ) : (
        <>
          <h4>
            {Math.round(stats.score * 100)}% of cuts within {stats.toleranceMs} ms
          </h4>
          {stats.cuts.map((c) => (
            <div key={c.clipId + '-' + c.time} className="info-row">
              <button
                onClick={() => {
                  seek(c.time)
                  open()
                }}
              >
                {stamp(c.time, project.timeline.fps)}
              </button>
              <div className="spacer" />
              {c.onBeat && <Check />}
              {c.offsetMs} ms
              <button
                className="btn"
                onClick={() => run('snap_to_beat', { clipId: c.clipId, edge: c.edge })}
              >
                Snap
              </button>
            </div>
          ))}
        </>
      )}
    </>
  )
}
