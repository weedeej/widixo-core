import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  AudioLines,
  ChevronRight,
  Eye,
  Film,
  Image,
  Import,
  Library as LibraryIcon,
  Link2,
  Music2,
  Play,
  ScanSearch,
  Sparkles,
  Plus,
  Search,
  SquarePlay,
  X,
} from 'lucide-react'
import type { Media } from '../shared/model'
import { asset } from '../shared/bridge'
import { clock, mobile, useEditor, Waveform } from './editor'
import { cloud } from './cloud-mode'
import { pickMedia, toggleVisible } from './media-selection'
import { StoryLink } from './Production'

function sourceLabel(m: Media, offline: boolean) {
  return (offline ? 'Locate ' : m.kind === 'image' ? 'View ' : 'Play ') + m.name
}

export function Library() {
  const {
    project,
    run,
    open,
    directions = [],
    missing,
    notify,
    mediaSelection,
    setMediaSelection,
    setPanel,
    progress,
  } = useEditor()
  const [styles, setStyles] = useState(false)
  const [picking, pick] = useState(false)
  const [adding, wait] = useState(false)
  const [query, search] = useState('')
  const [created, reveal] = useState<string>()
  const track = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    pick(false)
    search('')
    setStyles(false)
    reveal(undefined)
  }, [project.id])
  // The Android state event can arrive after the command reply.
  useEffect(() => {
    if (created && track.current) {
      track.current.scrollIntoView({ block: 'nearest' })
      track.current.focus({ preventScroll: true })
      reveal(undefined)
    }
  }, [created, project.media, query, styles])
  function contains({ name }: { name: string }) {
    return name.toLowerCase().includes(query.toLowerCase())
  }
  const items = project.media.filter(contains)
  const creative = directions.filter(contains)
  const selecting = !styles && (picking || mediaSelection.length > 0)
  const offline = new Set(missing)
  const visible = items.filter((m) => !offline.has(m.id)).map((m) => m.id)
  const order = new Map(mediaSelection.map((id, i) => [id, i + 1]))
  const allVisible = !!visible.length && visible.every((id) => order.has(id))
  function exitSelection() {
    pick(false)
    setMediaSelection([])
  }
  function showSource(id: string) {
    search('')
    reveal(id)
  }
  async function appendSelection() {
    wait(true)
    try {
      if (!(await run('append_clips', { mediaIds: mediaSelection }))) return
      notify('Added ' + order.size + (order.size === 1 ? ' source' : ' sources') + ' to the timeline')
      exitSelection()
      if (mobile) setPanel('timeline')
    } finally {
      wait(false)
    }
  }
  async function append(m: Media) {
    const added = await run('insert_clip', { mediaId: m.id })
    if (mobile && added) notify('Added ' + m.name + ' to the timeline')
  }
  return (
    <section
      className="library"
      id="library"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && selecting && !adding) {
          e.stopPropagation()
          exitSelection()
        }
      }}
    >
      <div className="tabs">
        <button
          className={!styles ? 'chosen' : ''}
          onClick={() => {
            setStyles(false)
            search('')
          }}
        >
          <LibraryIcon />
          Media
        </button>
        <button
          className={styles ? 'chosen' : ''}
          onClick={() => {
            setStyles(true)
            search('')
          }}
        >
          <Sparkles />
          Templates
        </button>
        {!styles && (project.media.length > 0 || selecting) && (
          <button
            className="library-select"
            disabled={adding}
            aria-pressed={selecting}
            title={selecting ? 'Clear selection (Esc)' : 'Select multiple sources in order'}
            onClick={() => (selecting ? exitSelection() : pick(true))}
          >
            {selecting ? 'Cancel' : 'Select'}
          </button>
        )}
      </div>
      <div className="library-tools">
        <label className="search">
          <Search />
          <input
            type="text"
            placeholder={styles ? 'Find templates' : 'Find media'}
            aria-label="Search library"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {query && (
            <button aria-label="Clear search" onClick={() => search('')}>
              <X />
            </button>
          )}
        </label>
        {selecting ? (
          <button
            className="btn"
            disabled={!visible.length || adding}
            title={query ? 'Toggle matching sources' : 'Toggle all available sources'}
            onClick={() => setMediaSelection(toggleVisible(mediaSelection, visible))}
          >
            {allVisible ? (query ? 'Clear shown' : 'Clear all') : query ? 'All shown' : 'Select all'}
          </button>
        ) : (
          <button
            className="btn"
            title={styles ? 'Save this edit as a template' : mobile ? 'Import' : 'Import (Ctrl+I)'}
            onClick={() => (styles ? open({ creative: undefined }) : run('import'))}
          >
            <Plus />
            {styles ? 'Save' : 'Import'}
          </button>
        )}
      </div>
      <div className="library-content">
        {styles ? (
          <div className="styles">
            <StoryLink />
            {!!creative.length && <div className="prod-label">Creative direction</div>}
            {creative.map((t) => (
              <button key={t.id} className="style-row" onClick={() => open({ creative: t })}>
                <div className="style-swatch">
                  <Sparkles />
                </div>
                <div>
                  <strong>{t.name}</strong>
                  <small>Adaptive · {t.id === 'candid' ? 'Built in' : 'v' + t.version}</small>
                </div>
                <ChevronRight />
              </button>
            ))}
          </div>
        ) : (
          <>
            {!!project.media.length && (
              <button className="music-launch moment-button" onClick={() => open('discover')}>
                <ScanSearch />
                Discover moments
                <ChevronRight />
              </button>
            )}
            {!selecting && (
              <div className="library-create">
                <button className="music-launch" onClick={() => open({ compose: showSource })}>
                  <Music2 /> Compose music
                </button>
                {!cloud && (
                  <>
                    <button
                      className="btn"
                      title="Import from URL"
                      aria-label="Import from URL"
                      onClick={() => open({ importUrl: showSource })}
                    >
                      <Link2 /> Import URL
                    </button>
                    <button
                      className="music-launch youtube"
                      title="Import from YouTube"
                      aria-label="Import from YouTube"
                      onClick={() => open('youtube')}
                    >
                      <SquarePlay /> YouTube
                    </button>
                  </>
                )}
              </div>
            )}
            <div className="assets">
              {items.map((m) => (
                <div
                  key={m.id}
                  draggable={!mobile && !selecting}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'copy'
                    e.dataTransfer.setData('cutline/media', m.id)
                  }}
                  className={order.has(m.id) ? 'asset picked' : 'asset'}
                >
                  <button
                    ref={created === m.id ? track : undefined}
                    disabled={adding || (selecting && offline.has(m.id))}
                    aria-pressed={selecting ? order.has(m.id) : undefined}
                    aria-label={
                      selecting
                        ? m.name + (order.has(m.id) ? ' · Selection ' + order.get(m.id) : '')
                        : sourceLabel(m, offline.has(m.id))
                    }
                    title={
                      selecting ? m.name + ' · Toggle selection' : sourceLabel(m, offline.has(m.id))
                    }
                    onKeyDown={(e) => {
                      if (e.key === ' ') e.stopPropagation()
                    }}
                    onClick={(e) => {
                      if (!selecting && !(e.ctrlKey || e.metaKey || e.shiftKey))
                        return open({ source: m })
                      if (offline.has(m.id)) return notify('Relink this source before selecting it.')
                      pick(true)
                      setMediaSelection(pickMedia(mediaSelection, visible, m.id, e.shiftKey))
                    }}
                  >
                    <div className={'thumbnail ' + m.kind}>
                      {m.poster ? (
                        <img draggable={false} src={asset(m.poster)} />
                      ) : (
                        <Waveform samples={m.waveform} />
                      )}
                      {m.kind !== 'image' && <span>{clock(m.duration)}</span>}
                      {!selecting && !offline.has(m.id) && (
                        <i className="source-open" aria-hidden>
                          {m.kind === 'image' ? <Eye /> : <Play fill="currentColor" />}
                        </i>
                      )}
                      {selecting && !offline.has(m.id) && (
                        <b className="pick-number" aria-hidden>
                          {order.get(m.id)}
                        </b>
                      )}
                      {offline.has(m.id) && (
                        <div className="offline">
                          <AlertTriangle /> Offline
                        </div>
                      )}
                    </div>
                    <div className="asset-name">
                      {m.kind === 'audio' ? <AudioLines /> : m.kind === 'image' ? <Image /> : <Film />}
                      <span>{m.name}</span>
                    </div>
                  </button>
                  {!selecting && (
                    <button
                      className="append"
                      title={'Add ' + m.name + ' to timeline'}
                      aria-label={'Add ' + m.name + ' to timeline'}
                      disabled={offline.has(m.id)}
                      onClick={() => append(m)}
                    >
                      <Plus />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {!selecting && !query && (!mobile || !items.length) && (
              <button
                className={'drop-hint' + (!items.length ? ' large' : '')}
                onClick={() => run('import')}
              >
                <Import />{' '}
                {cloud
                  ? mobile
                    ? 'Choose files to import'
                    : 'Drop files to import'
                  : mobile
                    ? 'Choose media on this device'
                    : 'Drop files here'}
              </button>
            )}
          </>
        )}
        {query && !(styles ? creative.length : items.length) && (
          <div className="no-results">No matches</div>
        )}
      </div>
      {selecting ? (
        <div className="library-selection">
          <span role="status">{order.size ? order.size + ' selected' : 'Select sources in order'}</span>
          {!!order.size && (
            <div>
              <button
                className="btn"
                disabled={adding}
                aria-label="Use selection in Assistant"
                title="Use selection in Assistant"
                onClick={() => {
                  pick(false)
                  setPanel('assistant')
                  requestAnimationFrame(() =>
                    document.querySelector<HTMLTextAreaElement>('.compose textarea')?.focus(),
                  )
                }}
              >
                <Sparkles /> Assistant
              </button>
              <button
                className="primary"
                disabled={adding || !!progress}
                title="Append selected media in order"
                onClick={appendSelection}
              >
                <Plus /> Add to timeline
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="library-footer">
          {styles
            ? directions.length +
              (directions.length === 1 ? ' creative template' : ' creative templates')
            : project.media.length + ' sources'}
          <div className="spacer" />
          {!styles && <span>{clock(project.media.reduce((s, m) => s + m.duration, 0))} total</span>}
        </div>
      )}
    </section>
  )
}
