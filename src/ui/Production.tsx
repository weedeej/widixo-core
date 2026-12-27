import { useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronRight,
  Clapperboard,
  Lock,
  LockOpen,
  Pencil,
  Play,
  Puzzle,
  Sparkles,
  Trash2,
  WandSparkles,
} from 'lucide-react'
import { asset } from '../shared/bridge'
import {
  templateDirection,
  missingDirection,
  captureLibraries,
  candid,
  fields,
  requiredLibrariesSchema,
  type CreativeTemplate,
  type Direction,
} from '../shared/direction'
import type { LibraryItem, LibraryRequirement } from '../shared/extensions'
import { durationOf, type Media } from '../shared/model'
import { scenes, unmetLibraries, type ShotEvidence } from '../shared/production'
import { sourceTime } from '../shared/edit/timing'
import { mobile, stamp, clock, useEditor } from './editor'
import { cloud } from './cloud-mode'
import { useCatalog } from './useCatalog'
import { LibraryVersion } from './LibraryVersion'
import './production.css'

export function StoryLink() {
  const { story, open } = useEditor()
  if (!story) return null
  return (
    <button className="story-link" onClick={() => open('story')}>
      <Clapperboard />
      <span>
        {story.review ? 'Review rough cut' : 'Storyboard'}
        <small>
          {scenes(story.timeline).length} scenes · {clock(durationOf(story.timeline))}
        </small>
      </span>
      <ChevronRight />
    </button>
  )
}

function Rules({
  value,
  change,
  suggestions,
}: {
  value: Direction
  change?: (d: Direction) => void
  suggestions?: Direction
}) {
  const unanswered = missingDirection(value)
  const unavailable = suggestions && missingDirection(suggestions)
  return (
    <div className="direction-rules">
      {(Object.keys(fields) as (keyof Direction)[]).map((key) =>
        change ? (
          <div key={key}>
            <label className="field">
              {fields[key]}
              <textarea
                required
                maxLength={500}
                rows={3}
                value={value[key]}
                onChange={(e) => change({ ...value, [key]: e.target.value })}
              />
            </label>
            {suggestions && unanswered.includes(key) && !unavailable?.includes(key) && (
              <>
                <p>{suggestions[key]}</p>
                <button className="btn" onClick={() => change({ ...value, [key]: suggestions[key] })}>
                  Use suggestion
                </button>
              </>
            )}
          </div>
        ) : (
          <div key={key}>
            <strong>{fields[key]}</strong>
            <p>{value[key]}</p>
          </div>
        ),
      )}
    </div>
  )
}

function LibraryRequirements({
  libraries,
  value,
  change,
}: {
  libraries: LibraryItem[]
  value: LibraryRequirement[]
  change: (value: LibraryRequirement[]) => void
}) {
  const available = libraries.filter((lib) => !value.some((req) => req.name === lib.name))
  const validation = requiredLibrariesSchema.safeParse(value)
  function update(index: number, item: LibraryRequirement) {
    change(value.map((req, i) => (i === index ? item : req)))
  }
  return (
    <div className="field template-requirements">
      Required libraries
      {value.map((item, index) => (
        <div className="fields" key={index}>
          <input
            aria-label={'Package name ' + (index + 1)}
            placeholder="Package name"
            autoCapitalize="none"
            spellCheck={false}
            value={item.name}
            onChange={(e) => {
              const name = e.target.value.trim()
              if (name !== item.name)
                update(index, {
                  name,
                  version: libraries.find((lib) => lib.name === name)?.version ?? '',
                })
            }}
          />
          <LibraryVersion
            key={item.name}
            name={item.name}
            label={'Version for ' + (item.name || 'package ' + (index + 1))}
            value={item.version}
            change={(version) => update(index, { ...item, version })}
          />
          <button
            className="icon"
            aria-label={'Remove requirement ' + (item.name || index + 1)}
            onClick={() => change(value.filter((_, i) => i !== index))}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {!validation.success && <span role="alert">{validation.error.issues[0].message}</span>}
      <select
        aria-label="Add library"
        value=""
        onChange={(e) => {
          const item = available.find((lib) => lib.name === e.target.value)
          change([...value, { name: item?.name ?? '', version: item?.version ?? '' }])
        }}
      >
        <option value="" disabled>
          Add library…
        </option>
        {available.map((lib) => (
          <option key={lib.name} value={lib.name}>
            {lib.name}@{lib.version}
          </option>
        ))}
        <option value=":custom">Other package…</option>
      </select>
    </div>
  )
}

export function Creative({ template: t }: { template?: CreativeTemplate }) {
  const { open, project, missing, run, notify, provider, setPanel, progress, story, mediaSelection } =
    useEditor()
  const [editing, edit] = useState(!t)
  const [suggesting, suggest] = useState(false)
  const [confirm, remove] = useState(false)
  const [name, setName] = useState(t?.name ?? '')
  const [initialDirection] = useState(() => templateDirection(t ?? project.timeline))
  const [direction, change] = useState(initialDirection)
  const [suggestions, setSuggestions] = useState<Direction>()
  const incomplete = missingDirection(direction).length > 0
  const { catalog } = useCatalog()
  const libraries = cloud ? undefined : catalog.libraries
  const [requirements, setRequirements] = useState(() =>
    t ? (t.requiredLibraries ?? []) : captureLibraries(project),
  )
  const invalidRequirements = !!libraries && !requiredLibrariesSchema.safeParse(requirements).success
  const cannotSave = !name.trim() || invalidRequirements || incomplete || suggesting || !!progress
  const unmet = unmetLibraries(requirements, libraries ?? [])
  const [instructions, setInstructions] = useState('')
  const available = project.media.filter((m) => !missing.includes(m.id))
  const [ids, choose] = useState(() =>
    mediaSelection.length ? mediaSelection : available.map((m) => m.id),
  )
  const canWrite = t && t.id !== candid.id
  async function save(copy: boolean) {
    if (
      await run('save_direction', {
        ...(!copy && canWrite ? { id: t.id, version: t.version } : {}),
        name: name.trim(),
        direction,
        ...(libraries && { requiredLibraries: requirements }),
      })
    ) {
      open()
      notify('Saved to creative templates')
    }
  }
  if (editing)
    return (
      <>
        <label className="field">
          Template name
          <input
            autoFocus
            maxLength={80}
            value={name}
            placeholder="e.g. Weekend stories"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <p>
          {libraries
            ? 'The name, rules and required libraries are shared across projects.'
            : 'Only these rules and the name are shared across projects.'}{' '}
          Rules can name a soundtrack or beat or include a YouTube link. Reuse original media only when
          projects share a media library. Check the selected sources in the new project.
        </p>
        {libraries && (
          <LibraryRequirements libraries={libraries} value={requirements} change={setRequirements} />
        )}
        {!t && !!project.timeline.clips.length && (
          <div className="actions wrap">
            <button
              className="btn"
              disabled={!!progress || suggesting || !incomplete}
              onClick={async () => {
                if (!provider.connected) {
                  notify(
                    cloud || provider.apiId
                      ? 'Connect an API provider in Settings first.'
                      : 'Connect Codex in Settings first.',
                  )
                  return
                }
                suggest(true)
                const suggested = await run('suggest_direction')
                if (suggested) setSuggestions(suggested)
                suggest(false)
              }}
            >
              <Sparkles />
              {suggesting
                ? 'Reading the cut…'
                : cloud || provider.apiId
                  ? 'Suggest rules with Assistant'
                  : 'Suggest rules with Codex'}
            </button>
            {suggesting ? (
              <button className="btn" onClick={() => run('cancel')}>
                Stop
              </button>
            ) : (
              <button
                className="btn"
                onClick={() => {
                  change(initialDirection)
                  setSuggestions(undefined)
                }}
              >
                Reset rules
              </button>
            )}
          </div>
        )}
        <Rules value={direction} change={change} suggestions={suggestions} />
        <div className="actions end wrap">
          {canWrite && (
            <button className="btn" disabled={cannotSave} onClick={() => save(true)}>
              Save a copy
            </button>
          )}
          <button className="primary" disabled={cannotSave} onClick={() => save(false)}>
            <Check />
            {canWrite ? 'Update template' : t ? 'Save a copy' : 'Save creative template'}
          </button>
        </div>
      </>
    )
  const promptOnly = !!libraries && !ids.length
  const canStart = promptOnly
    ? !!instructions.trim()
    : available.some((m) => ids.includes(m.id) && m.kind !== 'audio')
  function start() {
    if (!provider.connected) {
      open({ settings: 'assistant' })
      return
    }
    if (!t) return
    open()
    setPanel('assistant')
    void run('assist', {
      prompt:
        (promptOnly
          ? 'Create a video from my selected creative template and prompt without imported media. Generate the visuals, build a separate draft and review the preview. Leave the live timeline unchanged.'
          : 'Make a new production rough cut with my selected creative template. Inspect the selected sources, build a fresh storyboard and review the preview. Leave the live timeline unchanged.') +
        (instructions.trim() ? ' ' + instructions.trim() : ''),
      selection: { templateId: t.id, version: t.version, mediaIds: ids },
    })
  }
  return (
    <>
      <div className="direction-summary">
        <Sparkles />
        <p>{direction.story}</p>
      </div>
      {libraries && !!requirements.length && (
        <div className="field template-requirements">
          Required libraries
          {requirements.map((item) => {
            const installed = libraries.find((lib) => lib.name === item.name)
            return (
              <div className="info-row" key={item.name}>
                <span>
                  {item.name}@{item.version}
                </span>
                {!installed ? (
                  <strong>Not installed</strong>
                ) : installed.version !== item.version ? (
                  <strong>Installed {installed.version}</strong>
                ) : !installed.enabled ? (
                  <strong>Disabled</strong>
                ) : (
                  <Check aria-label="Available" />
                )}
              </div>
            )
          })}
          {!!unmet.length && (
            <button className="btn" onClick={() => open({ settings: 'libraries' })}>
              <Puzzle /> Libraries
            </button>
          )}
        </div>
      )}
      <details className="prod-details">
        <summary>Creative direction</summary>
        <Rules value={direction} />
      </details>
      {(!libraries || available.length > 0) && (
        <details className="prod-details">
          <summary>
            Selected sources · {ids.length} of {available.length}
          </summary>
          <div className="actions">
            <button className="btn" onClick={() => choose(available.map((m) => m.id))}>
              All
            </button>
            <button className="btn" onClick={() => choose([])}>
              None
            </button>
          </div>
          <div className="prod-sources">
            {available.map((m) => (
              <label key={m.id} className="track-keep">
                <input
                  type="checkbox"
                  checked={ids.includes(m.id)}
                  onChange={(e) =>
                    choose(e.target.checked ? [...ids, m.id] : ids.filter((id) => id !== m.id))
                  }
                />
                {m.poster ? <img src={asset(m.poster)} alt="" /> : <span>♫</span>}
                <span>{m.name}</span>
              </label>
            ))}
          </div>
        </details>
      )}
      <label className="field">
        {promptOnly ? 'Prompt' : 'Notes for this project'}
        <textarea
          rows={2}
          maxLength={2200}
          placeholder={
            promptOnly
              ? 'Describe the video you want to make…'
              : 'Length, soundtrack, or a moment to include…'
          }
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
        />
      </label>
      <p>
        {!canStart && !promptOnly
          ? 'Choose at least one available video or photo.'
          : story
            ? 'Review or discard the existing rough cut before starting another.'
            : (cloud || provider.apiId ? 'Assistant' : 'Codex') +
              ' will create a separate draft. Your timeline stays in place until you apply it.'}
      </p>
      <div className="actions wrap">
        <button className="btn" onClick={() => edit(true)}>
          <Pencil />
          {canWrite ? 'Edit' : 'Customize'}
        </button>
        {canWrite && (
          <button
            className="btn danger"
            aria-label="Delete template"
            onClick={async () => {
              if (!confirm) remove(true)
              else if (await run('remove_direction', { id: t!.id })) open()
            }}
          >
            {confirm ? 'Delete template?' : <Trash2 />}
          </button>
        )}
        <div className="spacer" />
        {story ? (
          <button className="primary" onClick={() => open('story')}>
            Review draft
          </button>
        ) : (
          <button
            className="primary"
            disabled={!canStart || !!progress || (!cloud && !!unmet.length)}
            onClick={start}
          >
            <WandSparkles />
            {provider.connected
              ? promptOnly
                ? 'Create from prompt'
                : 'Make rough cut'
              : cloud || provider.apiId
                ? 'Connect provider'
                : 'Connect Codex'}
          </button>
        )}
      </div>
    </>
  )
}

function ShotObservations({ notes, media }: { notes: ShotEvidence[]; media: Map<string, Media> }) {
  return (
    <details className="shot-observations">
      <summary>
        Source notes · {notes.length}
        {notes.some((n) => n.uncertainty) && <span> · Uncertain details</span>}
      </summary>
      {notes.map((note) => {
        const source = media.get(note.mediaId)
        return (
          <div key={note.layerId ?? note.clipId}>
            <small>
              {note.layerId && 'Layer · '}
              {source?.name ?? 'Source'}
              {source?.kind === 'video' && ' · ' + note.time.toFixed(2) + 's'}
            </small>
            <strong>{note.event}</strong>
            <p>{note.observation}</p>
            {note.uncertainty && <p className="uncertain">Uncertain · {note.uncertainty}</p>}
            {source?.kind === 'video' && note.samples.length > 0 && (
              <small>Sampled at {note.samples.map((s) => s.toFixed(2) + 's').join(', ')}</small>
            )}
          </div>
        )
      })}
    </details>
  )
}

export function Storyboard() {
  const { story, project, open, run, notify, setPanel, select, seek, progress, provider } = useEditor()
  const player = useRef<HTMLVideoElement>(null)
  const [notes, change] = useState('')
  const [discard, confirm] = useState(false)
  const [highlight, mark] = useState(0)
  const context = story?.context
  const media = useMemo(() => new Map(project.media.map((m) => [m.id, m])), [project.media])
  const observations = useMemo(() => {
    const byShot = new Map<string, ShotEvidence[]>()
    for (const note of context?.evidence ?? []) {
      if (!note.observation) continue
      const notes = byShot.get(note.clipId)
      if (notes) notes.push(note)
      else byShot.set(note.clipId, [note])
    }
    return byShot
  }, [context])
  if (!story) return <p>No rough cut is open.</p>
  const { timeline, revision, review } = story
  const shots = scenes(timeline)
  const busy = !!progress
  const fps = timeline.fps
  const revise = () => {
    if (!provider.connected) {
      open('settings')
      return
    }
    open()
    setPanel('assistant')
    void run('assist', {
      revision,
      prompt: 'Revise the current rough cut, preserve locked shots and review again. ' + notes.trim(),
    })
  }
  return (
    <>
      <div className="prod-meta">
        {shots.length} scenes · {clock(durationOf(timeline))} · {timeline.width} × {timeline.height} ·{' '}
        {fps} fps
      </div>
      {review && (
        <video
          className="prod-video"
          ref={player}
          src={asset(review.file)}
          controls
          playsInline
          preload="metadata"
          onTimeUpdate={(e) => mark(e.currentTarget.currentTime)}
        />
      )}
      {context && (
        <details className="prod-details">
          <summary>
            Story context · {context.surveyed} of {context.total}{' '}
            {context.total === 1 ? 'source' : 'sources'} sampled
            {context.unavailable.length > 0 && ' · ' + context.unavailable.length + ' unavailable'}
          </summary>
          <p>{context.story}</p>
          {context.unavailable.length > 0 && <p>Unavailable · {context.unavailable.join(', ')}</p>}
        </details>
      )}
      {review && (
        <details className="prod-details">
          <summary>
            Timing checked
            {review.findings.length > 0
              ? ' · ' + review.findings.length + (review.findings.length === 1 ? ' note' : ' notes')
              : ''}
          </summary>
          <p>Picture and sound match the expected duration.</p>
          {review.findings.map((f, i) => (
            <p key={i}>{f}</p>
          ))}
        </details>
      )}
      {timeline.direction && (
        <details className="prod-details">
          <summary>Creative direction</summary>
          <Rules value={timeline.direction} />
        </details>
      )}
      <div className="prod-shots">
        {shots.map((c, i) => {
          const source = c.mediaId ? media.get(c.mediaId) : undefined
          const evidence = observations.get(c.id)
          const featured = highlight >= c.start && highlight < c.start + c.duration
          const lock = c.decision?.locked
          return (
            <article key={c.id} className={featured ? 'current' : ''}>
              <button
                type="button"
                className="shot-info"
                disabled={!review}
                onClick={() => {
                  if (player.current) {
                    player.current.currentTime = c.start
                    player.current.scrollIntoView({ block: 'nearest' })
                  }
                }}
              >
                <div>
                  {source?.poster ? <img src={asset(source.poster)} alt="" /> : <Clapperboard />}
                  <small>{stamp(c.start, fps)}</small>
                </div>
                <div>
                  <strong>
                    {i + 1}. {c.decision?.role ?? 'Shot'}
                  </strong>
                  <small>
                    {source?.name ?? c.text}{' '}
                    {source?.kind === 'video' &&
                      ' · ' + c.sourceIn.toFixed(2) + '–' + sourceTime(c, c.duration).toFixed(2) + 's'}
                  </small>
                  {c.decision && <span>{c.decision.reason}</span>}
                </div>
              </button>
              <button
                className="icon"
                aria-label={(lock ? 'Unlock' : 'Lock') + ' scene ' + (i + 1)}
                title={lock ? 'Unlock scene' : 'Keep this scene during revisions'}
                disabled={busy}
                onClick={() => run('lock_scene', { revision, id: c.id, locked: !lock })}
              >
                {lock ? <Lock color="var(--accent)" /> : <LockOpen />}
              </button>
              {evidence && <ShotObservations notes={evidence} media={media} />}
            </article>
          )
        })}
      </div>
      <div className="actions wrap story-actions">
        <button
          className="btn danger"
          disabled={busy}
          aria-label="Discard rough cut"
          onClick={async () => {
            if (!discard) confirm(true)
            else if (await run('discard_storyboard', { revision })) open()
          }}
        >
          {discard ? 'Discard draft?' : <Trash2 />}
        </button>
        <div className="spacer" />
        <button
          className={review ? 'btn' : 'primary'}
          disabled={busy}
          onClick={() => run('review_storyboard', { revision })}
        >
          <Play />
          {review ? 'Recheck' : 'Render preview'}
        </button>
        {review && (
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              if (await run('apply_storyboard', { revision })) {
                open()
                select(undefined)
                seek(0)
                if (mobile) setPanel('timeline')
                notify('Rough cut applied · Undo to restore the previous cut')
              }
            }}
          >
            <Check />
            {project.timeline.clips.length ? 'Replace timeline' : 'Apply cut'}
          </button>
        )}
      </div>
      {busy && (
        <p>
          {progress.label}{' '}
          {progress.fraction !== undefined ? Math.round(progress.fraction * 100) + '%' : ''}{' '}
          <button className="btn" onClick={() => run('cancel')}>
            Stop
          </button>
        </p>
      )}
      <label className="field">
        Revision notes
        <textarea
          rows={2}
          maxLength={2000}
          value={notes}
          onChange={(e) => change(e.target.value)}
          placeholder="Lock favorites above, then describe your changes…"
        />
      </label>
      <div className="actions end">
        <button className="btn" disabled={busy || !notes.trim()} onClick={revise}>
          <Sparkles />
          {cloud || provider.apiId ? 'Revise with Assistant' : 'Revise with Codex'}
        </button>
      </div>
    </>
  )
}
