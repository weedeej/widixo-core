import { useRef, useState } from 'react'
import { ArrowLeft, AudioLines, ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react'
import { asset } from '../shared/bridge'
import type { Media } from '../shared/model'
import type { MomentPage, CueMap } from '../shared/discovery'
import { clock, mobile, stamp, useEditor } from './editor'
import { SourcePlayer } from './SourcePlayer'
import './discovery.css'

type Moment = MomentPage['moments'][number]
const size = 6

// Reuse the same small sheet the assistant sees. A cached library poster would
// give every moment of a long take an identical thumbnail.
function Tile({ file, number, count }: { file: string; number: number; count: number }) {
  const cols = Math.min(count, 3)
  const rows = Math.ceil(count / cols)
  const x = (((number - 1) % cols) * 100) / Math.max(1, cols - 1)
  const y = (Math.floor((number - 1) / cols) * 100) / Math.max(1, rows - 1)
  return (
    <i
      className="discovery-tile"
      aria-hidden
      style={{
        backgroundImage: 'url("' + asset(file) + '")',
        backgroundPosition: x + '% ' + y + '%',
        backgroundSize: cols * 100 + '% ' + rows * 100 + '%',
      }}
    />
  )
}

export function Discovery() {
  const { project, progress, run, mediaSelection } = useEditor()
  const [query, filter] = useState('')
  const [excluded, omit] = useState<string[]>(() =>
    mediaSelection.length
      ? project.media.filter((m) => !mediaSelection.includes(m.id)).map((m) => m.id)
      : [],
  )
  const [page, show] = useState<MomentPage>()
  const [sheet, display] = useState<string>()
  const [offset, move] = useState(0)
  const [selected, choose] = useState<Moment>()
  const pool = project.media.filter((m) => !excluded.includes(m.id)).map((m) => m.id)
  const current = project.media.find((m) => m.id === selected?.mediaId)
  const count = page?.moments.filter((m) => m.tile).length ?? 0
  const inactive = !!progress || !pool.length
  async function search(from = 0, q = query) {
    const response = await run('discover_moments', {
      mediaIds: pool,
      query: q,
      offset: from,
      limit: size,
      frames: true,
    })
    if (response) {
      show(response.data)
      display(response.images?.[0])
      move(from)
      choose(undefined)
    }
  }
  function select(ids: string[]) {
    omit(ids)
    show(undefined)
  }
  if (current && selected)
    return (
      <Review
        media={current}
        moment={selected}
        back={() => choose(undefined)}
        refresh={() => search()}
      />
    )
  return (
    <div className="discover">
      <details>
        <summary>
          {pool.length === project.media.length ? 'All sources' : pool.length + ' selected'} ·{' '}
          {project.media.length} in library
        </summary>
        <div className="source-pool">
          <label>
            <input
              type="checkbox"
              checked={!excluded.length}
              disabled={!!progress}
              onChange={(e) => select(e.target.checked ? [] : project.media.map((m) => m.id))}
            />
            Select all
          </label>
          {project.media.map((m) => (
            <label key={m.id}>
              <input
                type="checkbox"
                disabled={!!progress}
                checked={!excluded.includes(m.id)}
                onChange={(e) =>
                  select(e.target.checked ? excluded.filter((id) => id !== m.id) : [...excluded, m.id])
                }
              />
              <span>{m.name}</span>
            </label>
          ))}
        </div>
      </details>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!inactive) void search()
        }}
      >
        <input
          type="search"
          maxLength={180}
          aria-label="Find a moment"
          placeholder="Notes, speech, color, motion…"
          disabled={!!progress}
          value={query}
          onChange={(e) => {
            filter(e.target.value)
            show(undefined)
          }}
        />
        <button className="primary" disabled={inactive}>
          <Search />
          Find
        </button>
      </form>
      {!page ? (
        <>
          <p>
            Search the selected shots, photos and audio. Leave the field empty to explore highlights. The
            first scan may take a few minutes.
          </p>
          <div className="actions wrap">
            {['Action', 'Portrait', 'Warm', 'Speech', 'Annotated'].map((word) => (
              <button
                className="btn"
                key={word}
                disabled={inactive}
                onClick={() => {
                  filter(word)
                  void search(0, word)
                }}
              >
                {word}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <p>
            {page.total
              ? offset + 1 + '–' + (offset + page.moments.length) + ' of ' + page.total
              : 'No matching moments'}{' '}
            · {page.indexed} scanned
            {page.skipped > 0 && (
              <span className="unavailable">
                Couldn’t read {page.skipped} · {page.unavailable.join(', ')}
              </span>
            )}
          </p>
          <div className="moment-list">
            {page.moments.map((moment, i) => {
              const m = project.media.find((m) => m.id === moment.mediaId)
              return (
                m && (
                  <button key={i} disabled={!!progress} onClick={() => choose(moment)}>
                    {sheet && moment.tile ? (
                      <Tile file={sheet} number={moment.tile} count={count} />
                    ) : m.poster ? (
                      <img src={asset(m.poster)} alt="" />
                    ) : (
                      <AudioLines />
                    )}
                    <span>
                      <strong>{m.name}</strong>
                      <small>{moment.note || moment.speech || moment.tags.join(' · ')}</small>
                    </span>
                    <time>{m.kind === 'image' ? 'Photo' : clock(moment.time)}</time>
                    <ChevronRight />
                  </button>
                )
              )
            })}
          </div>
          {page.total > size && (
            <div className="actions">
              <button
                className="btn"
                disabled={!offset || inactive}
                onClick={() => search(offset - size)}
              >
                <ChevronLeft />
                Previous
              </button>
              <div className="spacer" />
              <button
                className="btn"
                disabled={page.nextOffset == null || inactive}
                onClick={() => search(offset + size)}
              >
                Next
                <ChevronRight />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Review({
  media: m,
  moment,
  back,
  refresh,
}: {
  media: Media
  moment: Moment
  back: () => void
  refresh: () => Promise<void>
}) {
  const { run, progress, open, notify, setPanel } = useEditor()
  const [note, write] = useState(moment.note ?? '')
  const [time, mark] = useState(moment.time)
  const [cues, map] = useState<CueMap>()
  const [failed, fail] = useState(false)
  const [sheet, display] = useState('')
  const player = useRef<HTMLMediaElement | null>(null)
  const image = m.kind === 'image'
  const dirty = note.trim() !== (moment.note ?? '')
  function jump(at: number) {
    if (player.current) player.current.currentTime = at
  }
  async function save() {
    if (!dirty) return true
    return !!(await run('annotate_moment', { mediaId: m.id, time, note }))
  }
  async function add() {
    if (!(await save())) return
    const duration = moment.end - moment.start
    if (
      await run('insert_clip', { mediaId: m.id, sourceIn: moment.start, ...(!image && { duration }) })
    ) {
      open()
      if (mobile) setPanel('timeline')
      notify('Added to timeline')
    }
  }
  async function analyze(from = 0) {
    const result = await run('music_map', { mediaId: m.id, time: from })
    if (result) map(result.data)
  }
  return (
    <div className="discover">
      <button className="moment-back" onClick={back}>
        <ArrowLeft />
        Results
      </button>
      <strong className="moment-name">{m.name}</strong>
      <div className="source-player">
        {sheet ? (
          <img alt="Sampled source frames" src={asset(sheet)} />
        ) : (
          <SourcePlayer key={m.path} media={m} player={player} start={time} unavailable={fail} />
        )}
      </div>
      <p>
        {!image && stamp(moment.start, m.fps || 30) + ' – ' + stamp(moment.end, m.fps || 30) + ' · '}
        {moment.tags.join(' · ')}
      </p>
      {moment.speech && <p>{moment.speech}</p>}
      <div className="actions wrap">
        {!image && !failed && !sheet && (
          <button className="btn" onClick={() => jump(time)}>
            {moment.note ? 'Go to note' : 'Go to moment'}
          </button>
        )}
        {m.kind === 'video' && (
          <button
            className="btn"
            disabled={!!progress}
            onClick={async () => {
              if (sheet) return display('')
              const result = await run('inspect_frames', {
                mediaId: m.id,
                times: [moment.start, time, Math.max(time, moment.end - 1 / (m.fps || 24))],
              })
              if (result?.images?.[0]) display(result.images[0])
            }}
          >
            {sheet ? 'Source' : 'Frames'}
          </button>
        )}
        {m.hasAudio && (
          <button
            className="btn"
            disabled={!!progress}
            onClick={() => (cues ? map(undefined) : analyze())}
          >
            {cues ? 'Hide cues' : 'Music map'}
          </button>
        )}
      </div>
      {cues && !sheet && (
        <div className="music-map">
          <p>
            {cues.engine} · {cues.bpm || 'No clear'} BPM · {Math.round(cues.confidence * 100)}%
            confidence
          </p>
          {cues.tempo.map((t) => (
            <button key={t.start} disabled={failed} onClick={() => jump(t.start)}>
              {clock(t.start)}–{clock(t.end)} ·{' '}
              {t.bpm
                ? Math.round(t.bpm) + ' BPM · ' + Math.round(t.confidence * 100) + '%'
                : 'Free timing'}
            </button>
          ))}
          {cues.sections.map((t) => (
            <button key={'s' + t.start} disabled={failed} onClick={() => jump(t.start)}>
              {clock(t.start)} · {t.label}
            </button>
          ))}
          {!!cues.accents.length && (
            <>
              <p>Accents</p>
              {cues.accents.map((t) => (
                <button key={t.time} disabled={failed} onClick={() => jump(t.time)}>
                  {t.time}s
                </button>
              ))}
            </>
          )}
          {cues.nextTime != null && (
            <button disabled={!!progress} onClick={() => analyze(cues.nextTime)}>
              More cues
            </button>
          )}
        </div>
      )}
      <label className="field">
        {image ? 'Photo note' : 'Moment note · ' + stamp(time, m.fps || 30)}
        <textarea
          maxLength={400}
          value={note}
          rows={2}
          placeholder="What happens here?"
          onChange={(e) => write(e.target.value)}
        />
      </label>
      {!image && !sheet && !failed && !moment.note && (
        <button
          className="moment-mark"
          onClick={() => {
            const at = player.current?.currentTime
            if (at != null && at < m.duration) mark(at)
          }}
        >
          Use playhead time
        </button>
      )}
      <div className="actions end">
        <button
          className="btn"
          disabled={!!progress || !dirty}
          onClick={async () => {
            if (await save()) await refresh()
          }}
        >
          Save note
        </button>
        <button className="primary" disabled={!!progress} onClick={add}>
          <Plus />
          {image ? 'Add photo' : 'Add range'}
        </button>
      </div>
    </div>
  )
}
