import { useEffect, useState, type ReactNode } from 'react'
import { BookmarkPlus, Check, ChevronRight, FileVideo, Pencil, Plus, Trash2, X } from 'lucide-react'
import { durationOf, tracksOf } from '../shared/model'
import { asset } from '../shared/bridge'
import { clock, type Dialog, invoke, mobile, useEditor } from './editor'
import { showModal } from './dialog-motion'
import { useDialogRef } from './useDialogRef'
import { ImportUrl, Source, Sync } from './MediaDialogs'
import { Settings } from './Settings'
import { CloudProviderSettings } from './CloudSettings'
import { ComposeMusic } from './ComposeMusic'
import { InferenceSettings } from './Inference'
import { TrackActions } from './TrackActions'
import { TrackInsert } from './TrackPlacement'
import { Creative, Storyboard } from './Production'
import { Discovery } from './Discovery'
import { YouTube } from './YouTube'
import { cloud } from './cloud-mode'

const titles = {
  projects: 'Projects',
  new: 'New project',
  rename: 'Rename project',
  history: 'Checkpoints',
  story: 'Rough cut',
  discover: 'Discover moments',
  youtube: 'Import from YouTube',
  checkpoint: 'Save checkpoint',
  title: 'Add title',
  'add-track': 'Add track',
  canvas: 'Canvas',
  sync: 'Beat sync',
  export: 'Export',
  help: cloud || mobile ? 'Shortcuts' : 'Help',
  settings: 'Settings',
  inference: 'Model, reasoning and speed',
  'composer-model': cloud ? 'API provider' : 'Model, reasoning and speed',
  clear: 'Clear conversation',
  remove: 'Delete clip',
}
function Body({
  dialog: d,
}: {
  dialog: Exclude<Dialog, 'inference' | 'composer-model' | 'help' | { track: string }>
}) {
  const { project, projects, open, run, notify, checkpoints, clip } = useEditor()
  const { width, height, fps, clips } = project.timeline
  const [value, change] = useState(d === 'rename' ? project.name : '')
  const [dims, setDims] = useState({ width: String(width), height: String(height), fps })
  const [format, setFormat] = useState('mp4')
  const [renderer, setRenderer] = useState(project.timeline.renderer ?? 'quick')
  const [deleting, setDeleting] = useState('')
  if (typeof d === 'object') {
    if ('settings' in d) return <Settings initial={d.settings} />
    if ('creative' in d) return <Creative template={d.creative} />
    if ('compose' in d) return <ComposeMusic onCreated={d.compose} />
    if ('importUrl' in d) return <ImportUrl onImported={d.importUrl} />
    if ('source' in d) return <Source item={d.source} />
    return <video autoPlay playsInline controls src={asset(d.preview)} className="preview" />
  }
  switch (d) {
    case 'title':
    case 'add-track':
      return <TrackInsert titleOnly={d === 'title'} />
    case 'youtube':
      return cloud ? null : <YouTube />
    case 'discover':
      return <Discovery />
    case 'story':
      return <Storyboard />
    case 'projects':
      return (
        <>
          {cloud && (
            <p>Edits sync to your account. Relink the original media when you switch devices.</p>
          )}
          <button className="primary" onClick={() => open('new')}>
            <Plus /> New project
          </button>
          <div className="list">
            {projects.map((p) => (
              <div key={p.id} className="info-row">
                <button
                  className="fill"
                  onClick={async () => {
                    if (await run('switch', { id: p.id })) open()
                  }}
                >
                  <FileVideo />
                  {p.name}
                  {p.id === project.id && <Check />}
                </button>
                {p.id === project.id && (
                  <button title="Rename project" onClick={() => open('rename')}>
                    <Pencil />
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )
    case 'history':
      return (
        <>
          <button className="btn" onClick={() => open('checkpoint')}>
            <BookmarkPlus />
            Save checkpoint
          </button>
          {checkpoints.length === 0 ? (
            <p>Keep a version of the timeline to revisit later.</p>
          ) : (
            checkpoints.map((c) => (
              <div className="info-row" key={c.id}>
                <span>
                  {c.name}
                  <small>{new Date(c.date).toLocaleString()}</small>
                </span>
                <button
                  className="btn"
                  onClick={async () => {
                    if (await run('restore_checkpoint', { id: c.id })) open()
                  }}
                >
                  Restore
                </button>
                <button
                  title="Delete checkpoint"
                  className="danger"
                  onClick={async () => {
                    if (deleting !== c.id) setDeleting(c.id)
                    else if (await run('remove_checkpoint', { id: c.id })) setDeleting('')
                  }}
                >
                  {deleting === c.id ? 'Confirm' : <Trash2 />}
                </button>
              </div>
            ))
          )}
        </>
      )
    case 'remove':
      return (
        <>
          <p>Move later clips on this track to fill the gap?</p>
          <div className="actions end">
            {[false, true].map((ripple) => (
              <button
                key={String(ripple)}
                className={ripple ? 'primary' : 'btn'}
                disabled={!clip}
                onClick={async () => {
                  if (clip && (await run('remove_clip', { clipId: clip.id, ripple }))) open()
                }}
              >
                {ripple ? 'Close gap' : 'Leave gap'}
              </button>
            ))}
          </div>
        </>
      )
    case 'clear':
      return (
        <>
          <p>
            Clear this project’s chat, tool history and assistant memory? Edits and usage totals stay
            saved.
          </p>
          <div className="actions end">
            <button className="btn" onClick={() => open()}>
              Cancel
            </button>
            <button
              className="primary"
              onClick={async () => {
                if (await run('clear_chat')) open()
              }}
            >
              Clear chat
            </button>
          </div>
        </>
      )
    case 'settings':
      return <Settings />
    case 'sync':
      return <Sync />
    case 'export':
      return (
        <>
          <div className="export-summary">
            <FileVideo />
            <strong>{project.name}</strong>
            <span>
              {clock(durationOf(project.timeline))} · {width} × {height} · {fps} fps
            </span>
          </div>
          <label className="field">
            Format
            <select value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="mp4">MP4 · H.264 + AAC</option>
              <option value="otio">OpenTimelineIO · .otio</option>
            </select>
          </label>
          {format === 'otio' && (
            <p>
              {cloud
                ? 'This edit list references the original filenames. Keep the media beside the downloaded file or relink it in your editor.'
                : 'References your originals. Widixo-specific styling travels as metadata.'}
            </p>
          )}
          <div className="actions end">
            <button className="btn" onClick={() => open('canvas')}>
              Canvas settings
            </button>
            <button
              className="primary"
              disabled={!clips.length}
              onClick={async () => {
                open()
                if (await run('export', { format })) notify('Export complete')
              }}
            >
              {cloud ? 'Export and download' : mobile ? 'Save to device' : 'Choose destination'}
            </button>
          </div>
        </>
      )
    case 'canvas':
      return (
        <>
          {cloud ? (
            <p>Remotion previews and exports run on this device. Keep the tab open while exporting.</p>
          ) : (
            <>
              <label className="field">
                Renderer
                <select
                  value={renderer}
                  onChange={(e) => setRenderer(e.target.value as typeof renderer)}
                >
                  <option value="production">Production · Remotion</option>
                  <option value="quick" disabled={clips.some((c) => c.scene || c.envelope?.length)}>
                    Quick edit · FFmpeg
                  </option>
                </select>
              </label>
              <p>
                {renderer === 'production'
                  ? 'Layered scenes, animated graphics and titles. Previews can take longer.'
                  : 'For simple cuts. Adding a layered scene switches to Production.'}
              </p>
            </>
          )}
          <div className="actions wrap">
            {[
              [1920, 1080],
              [1080, 1920],
              [1080, 1080],
              [1280, 720],
              [3840, 2160],
            ].map(([w, h], i) => (
              <button
                key={i}
                className="btn"
                onClick={() => setDims({ ...dims, width: String(w), height: String(h) })}
              >
                {['16:9', '9:16', '1:1', '720p', '4K'][i]}
              </button>
            ))}
          </div>
          <div className="fields">
            {(['width', 'height', 'fps'] as const).map((field) => (
              <label className="field" key={field}>
                {{ width: 'Width', height: 'Height', fps: 'Frame rate' }[field]}
                <input
                  type="number"
                  value={dims[field]}
                  onChange={({ target: { value } }) =>
                    setDims({ ...dims, [field]: field === 'fps' ? Number(value) : value })
                  }
                />
              </label>
            ))}
          </div>
          <div className="actions end">
            <button
              className="primary"
              onClick={async () => {
                if (
                  await run('set_renderer', {
                    width: Number(dims.width),
                    height: Number(dims.height),
                    fps: dims.fps,
                    renderer,
                  })
                )
                  open()
              }}
            >
              Apply
            </button>
          </div>
        </>
      )
    default: {
      const command = {
        new: 'create',
        checkpoint: 'checkpoint',
        rename: 'rename',
      }[d]
      async function save() {
        const result = await run(command, { name: value })
        if (!result) return
        open()
      }
      return (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <label className="field">
            Name
            <input autoFocus value={value} maxLength={80} onChange={(e) => change(e.target.value)} />
          </label>
          <div className="actions end">
            <button type="button" className="btn" onClick={() => open()}>
              Cancel
            </button>
            <button className="primary" disabled={!value.trim()}>
              {d === 'new' ? 'Create' : 'Save'}
            </button>
          </div>
        </form>
      )
    }
  }
}
function Help({ saving, setSaving }: { saving: boolean; setSaving: (value: boolean) => void }) {
  const { tour } = useEditor()
  const [feedback, showFeedback] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const disabled = saving || !title.trim() || !body.trim()

  async function review() {
    if (disabled) return
    setSaving(true)
    setError('')
    try {
      await invoke('open_feedback', { title: title.trim(), body: body.trim() })
    } catch (e) {
      setError(
        String(e).includes('Feedback is too long')
          ? 'Feedback is too long. Shorten the issue title or feedback and try again.'
          : 'Could not open GitHub. Check your default browser and try again.',
      )
    } finally {
      setSaving(false)
    }
  }

  if (feedback)
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void review()
        }}
      >
        <label className="field">
          Issue title
          <input
            autoFocus
            required
            disabled={saving}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="field">
          Feedback
          <textarea
            required
            rows={8}
            disabled={saving}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="danger">
            {error}
          </p>
        )}
        <div className="actions end">
          <button type="button" className="btn" disabled={saving} onClick={() => showFeedback(false)}>
            Back
          </button>
          <button type="submit" className="primary" disabled={disabled}>
            Review public issue on GitHub
          </button>
        </div>
      </form>
    )
  return (
    <>
      {Object.entries({
        'Play / pause': 'Space',
        'Step a frame': '←  →',
        'Step a second': 'Shift + ←  →',
        'Split selected clip': 'S',
        'Delete and close gap': 'Shift + Delete',
        'Undo / redo': 'Ctrl + Z / Ctrl + Shift + Z',
        ...(!cloud && { 'New project': 'Ctrl + N' }),
        Import: 'Ctrl + I',
        Export: 'Ctrl + E',
      }).map(([key, val]) => (
        <div key={key} className="info-row">
          <span>{key}</span>
          <kbd>{val}</kbd>
        </div>
      ))}
      <div className="actions end">
        {!cloud && !mobile && (
          <button
            className="btn"
            onClick={() => {
              setError('')
              showFeedback(true)
            }}
          >
            Send feedback
          </button>
        )}
        <button className="primary" onClick={tour}>
          Replay tour <ChevronRight />
        </button>
      </div>
    </>
  )
}

export function Dialogs({ dialog, children }: { dialog: Dialog; children: ReactNode }) {
  const { open, project } = useEditor()
  const track =
    typeof dialog === 'object' && 'track' in dialog
      ? tracksOf(project.timeline).find((row) => row.id === dialog.track)
      : undefined
  const [ref, attach] = useDialogRef()
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    showModal(ref.current!)
  }, [])
  const isSettings = dialog === 'settings' || (typeof dialog === 'object' && 'settings' in dialog)
  const title =
    typeof dialog === 'string'
      ? titles[dialog]
      : 'settings' in dialog
        ? titles.settings
        : 'creative' in dialog
          ? (dialog.creative?.name ?? 'Save creative template')
          : 'track' in dialog
            ? (track?.name ?? 'Track')
            : 'compose' in dialog
              ? 'Compose music'
              : 'importUrl' in dialog
                ? 'Import from URL'
                : 'source' in dialog
                  ? dialog.source.name
                  : 'Review'
  return (
    <dialog
      ref={attach}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!saving) open()
      }}
      onClick={(e) => {
        if (!saving && e.target === ref.current) open()
      }}
      className={
        dialog === 'composer-model'
          ? 'composer-model'
          : isSettings
            ? 'settings-dialog'
            : dialog === 'discover' ||
                dialog === 'story' ||
                (typeof dialog === 'object' &&
                  ('source' in dialog || 'preview' in dialog || 'creative' in dialog))
              ? 'wide'
              : ''
      }
    >
      <div className="dialog-inner">
        <div className="dialog-title">
          <h2 id="dialog-title">{title}</h2>
          {isSettings && typeof __WIDIXO_VERSION__ === 'string' && <small>v{__WIDIXO_VERSION__}</small>}
          <button disabled={saving} className="icon" aria-label="Close dialog" onClick={() => open()}>
            <X />
          </button>
        </div>
        {dialog === 'inference' || dialog === 'composer-model' ? (
          cloud ? (
            <CloudProviderSettings />
          ) : (
            <InferenceSettings
              composer={dialog === 'composer-model'}
              saving={saving}
              setSaving={setSaving}
            />
          )
        ) : dialog === 'help' ? (
          <Help saving={saving} setSaving={setSaving} />
        ) : typeof dialog === 'object' && 'track' in dialog ? (
          track && <TrackActions track={track} saving={saving} setSaving={setSaving} />
        ) : (
          <Body dialog={dialog} />
        )}
      </div>
      {children}
    </dialog>
  )
}
