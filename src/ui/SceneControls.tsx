import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Diamond,
  Image,
  Layers,
  PencilLine,
  Plus,
  Shapes,
  Trash2,
  Type,
  X,
} from 'lucide-react'
import { gainAt } from '../shared/edit'
import type { Clip, Media, Project, Scene, SceneLayer } from '../shared/model'
import { clamp, Group, NumberBox, rounded, Slider, type Change } from './InspectorFields'
import './scenes.css'

type Controls = { clip: Clip; change: Change; seek: (at: number) => void }
const layouts = {
  full: 'Full frame',
  split: 'Split screen',
  triptych: 'Three panels',
  prints: 'Photo prints',
  canvas: 'Canvas',
}
const graphics = { heart: 'Heart', star: 'Star', circle: 'Circle', tape: 'Tape', line: 'Line' }
const motions = {
  none: 'Still',
  fade: 'Fade',
  rise: 'Rise',
  pop: 'Pop',
  slide: 'Slide',
  zoom: 'Zoom',
  write: 'Write',
}
function choices(labels: Record<string, string>) {
  return Object.entries(labels).map(([key, label]) => (
    <option key={key} value={key}>
      {label}
    </option>
  ))
}

function Decision({ clip, change }: Pick<Controls, 'clip' | 'change'>) {
  const decision = clip.decision
  const [draft, setDraft] = useState<{ role: string; reason: string }>()
  const [saving, setSaving] = useState(false)
  if (draft)
    return (
      <div className="scene-note">
        <input
          type="text"
          aria-label="Story role"
          readOnly={saving}
          maxLength={80}
          placeholder="Scene role"
          value={draft.role}
          onChange={(e) => setDraft({ ...draft, role: e.target.value })}
        />
        <textarea
          aria-label="Editorial reason"
          readOnly={saving}
          placeholder="Why this moment?"
          rows={3}
          maxLength={500}
          value={draft.reason}
          onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
        />
        <div>
          <button disabled={saving} onClick={() => setDraft(undefined)}>
            Cancel
          </button>
          <button
            className="ci-action"
            disabled={saving || !draft.role.trim() || !draft.reason.trim()}
            onClick={async () => {
              setSaving(true)
              const saved = await change('explain_scene', {
                role: draft.role.trim(),
                reason: draft.reason.trim(),
              })
              setSaving(false)
              if (saved !== undefined) setDraft(undefined)
            }}
          >
            Save note
          </button>
        </div>
      </div>
    )
  return (
    <button
      className="scene-reason"
      title="Edit scene note"
      onClick={() => setDraft({ role: decision?.role ?? '', reason: decision?.reason ?? '' })}
    >
      <PencilLine />
      <span>
        {decision ? (
          <>
            <strong>{decision.role}</strong>
            {decision.reason}
          </>
        ) : (
          'Add story note'
        )}
      </span>
    </button>
  )
}

function LayerFields({
  layer,
  panel,
  layout,
  media,
  duration,
  frame,
  update,
}: {
  layer: SceneLayer
  panel: number
  layout: Scene['layout']
  media: Media[]
  duration: number
  frame: number
  update: (changes: Partial<SceneLayer>) => void
}) {
  const [words, setWords] = useState<string>()
  const timed = media.find((m) => m.id === layer.mediaId && m.kind === 'video')
  const available = timed ? timed.duration - (layer.sourceIn ?? 0) : Infinity
  const automatic = layer.kind === 'media' && !['full', 'canvas'].includes(layout)
  const print = automatic && layout === 'prints'
  const size = Math.min(frame, layer.duration)
  return (
    <div className="scene-fields">
      {layer.kind === 'media' && (
        <select
          aria-label="Layer source"
          value={layer.mediaId}
          onChange={(e) => {
            const source = media.find((m) => m.id === e.target.value)!
            update({
              mediaId: source.id,
              sourceIn: 0,
              duration:
                source.kind === 'video' ? Math.min(source.duration, layer.duration) : layer.duration,
            })
          }}
        >
          {media.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      )}
      {layer.kind === 'text' && (
        <textarea
          rows={2}
          aria-label="Layer text"
          maxLength={2000}
          value={words ?? layer.text ?? ''}
          onChange={(e) => setWords(e.target.value)}
          onBlur={() => {
            if (words?.trim() && words.trim() !== layer.text) update({ text: words.trim() })
            setWords(undefined)
          }}
        />
      )}
      {layer.kind !== 'media' && (
        <div className="ci-title-style">
          {layer.kind === 'graphic' ? (
            <select
              aria-label="Graphic"
              value={layer.graphic}
              onChange={(e) => update({ graphic: e.target.value as SceneLayer['graphic'] })}
            >
              {choices(graphics)}
            </select>
          ) : (
            <NumberBox
              label="Text size"
              min={8}
              max={512}
              step={1}
              unit="px"
              value={layer.fontSize ?? 64}
              set={(v) => update({ fontSize: Math.round(v) })}
            />
          )}
          <input
            type="color"
            aria-label="Layer color"
            value={
              layer.color ??
              (layer.kind === 'graphic'
                ? '#ffd462'
                : layer.frame && layer.frame !== 'none'
                  ? '#28241e'
                  : '#ffffff')
            }
            onChange={(e) => update({ color: e.target.value })}
          />
        </div>
      )}
      <div className="ci-timing">
        <label>
          Delay
          <NumberBox
            label="Layer delay"
            min={0}
            max={duration - size}
            value={layer.start}
            set={(start) =>
              update({
                start,
                duration: Math.min(
                  duration - start,
                  available,
                  Math.abs(layer.start + layer.duration - duration) < 1e-6 ? Infinity : layer.duration,
                ),
              })
            }
          />
        </label>
        <label>
          Length
          <NumberBox
            label="Layer length"
            min={size}
            max={Math.min(available, duration - layer.start)}
            value={layer.duration}
            set={(length) => update({ duration: length })}
          />
        </label>
        {timed && (
          <label>
            Source in
            <NumberBox
              label="Layer source in"
              min={0}
              max={Math.max(0, timed.duration - size)}
              value={layer.sourceIn ?? 0}
              set={(sourceIn) =>
                update({ sourceIn, duration: Math.min(timed.duration - sourceIn, layer.duration) })
              }
            />
          </label>
        )}
      </div>
      <div className="ci-timing">
        <label>
          Entrance
          <select
            aria-label="Layer motion"
            value={layer.motion ?? 'none'}
            onChange={(e) => update({ motion: e.target.value as SceneLayer['motion'] })}
          >
            {choices(motions)}
          </select>
        </label>
        {layer.kind === 'media' && (
          <label>
            Fit
            <select
              aria-label="Layer fit"
              value={layer.fit ?? 'contain'}
              onChange={(e) => update({ fit: e.target.value as SceneLayer['fit'] })}
            >
              <option value="cover">Fill</option>
              <option value="contain">Fit</option>
            </select>
          </label>
        )}
        {layer.kind !== 'graphic' && (
          <label>
            Frame
            <select
              aria-label="Layer frame"
              value={
                layer.kind === 'text' && layer.frame === 'instant'
                  ? 'paper'
                  : (layer.frame ?? (print ? 'instant' : 'none'))
              }
              onChange={(e) => update({ frame: e.target.value as SceneLayer['frame'] })}
            >
              <option value="none">None</option>
              <option value="paper">Paper</option>
              {layer.kind === 'media' && <option value="instant">Print</option>}
            </select>
          </label>
        )}
      </div>
      {!automatic && (
        <div className="scene-transform">
          {(['x', 'y', 'width', 'height'] as const).map((key) => {
            const position = key === 'x' || key === 'y'
            const label = { x: 'Center X', y: 'Center Y', width: 'Width', height: 'Height' }[key]
            return (
              <label key={key}>
                {label}
                <NumberBox
                  label={label}
                  min={position ? 0 : 1}
                  max={position ? 100 : 200}
                  unit="%"
                  step={1}
                  value={layer[key] * 100}
                  set={(v) => update({ [key]: v / 100 })}
                />
              </label>
            )
          })}
        </div>
      )}
      <Slider
        label="Rotation"
        min={-360}
        max={360}
        value={layer.rotation ?? (print ? (panel % 2 ? 4 : -3) : 0)}
        unit="°"
        set={(rotation) => update({ rotation })}
      />
      <Slider
        label="Opacity"
        min={0}
        max={100}
        value={(layer.opacity ?? 1) * 100}
        set={(v) => update({ opacity: v / 100 })}
      />
    </div>
  )
}

export function SceneControls({ project, clip, change, seek }: Controls & { project: Project }) {
  const [selected, setSelected] = useState<string>()
  const media = project.media.filter((m) => m.kind !== 'audio')
  const layers = clip.scene?.layers ?? []
  const layout = clip.scene?.layout ?? 'full'
  const count = layers.filter((l) => l.kind === 'media').length
  function add(value: string) {
    const layer =
      value === 'text'
        ? { kind: 'text', text: 'Your title', motion: 'rise' }
        : value.startsWith('graphic:')
          ? { kind: 'graphic', graphic: value.slice(8), motion: 'pop', color: '#ffcb76' }
          : { kind: 'media', mediaId: value.slice(6), frame: layout === 'prints' ? 'instant' : 'none' }
    change('add_layer', { layer })
    setSelected('last')
  }
  return (
    <Group
      icon={<Layers />}
      label="Scene"
      action={
        <span>
          {layers.length + 1} {layers.length ? 'layers' : 'layer'}
        </span>
      }
    >
      <Decision {...{ clip, change }} />
      <div className="ci-title-style">
        <select
          aria-label="Scene layout"
          value={layout}
          onChange={(e) => change('set_scene', { layout: e.target.value })}
        >
          {Object.entries(layouts).map(([key, label]) => (
            <option
              value={key}
              key={key}
              disabled={count > ({ split: 1, triptych: 2, prints: 5 }[key] ?? 32)}
            >
              {label}
            </option>
          ))}
        </select>
        {!['full', 'canvas'].includes(layout) && (
          <input
            type="color"
            aria-label="Scene background"
            value={clip.scene?.background ?? (layout === 'prints' ? '#eadfce' : '#08090b')}
            onChange={(e) => change('set_scene', { background: e.target.value })}
          />
        )}
      </div>
      {count === 0 && !['full', 'canvas'].includes(layout) && (
        <span className="ci-caption">Add another photo or video to fill this layout.</span>
      )}
      {layers.map((layer, index) => {
        const layerId = layer.id
        const expanded = selected === 'last' ? index === layers.length - 1 : selected === layerId
        const name =
          layer.text ??
          (layer.graphic && graphics[layer.graphic]) ??
          media.find((m) => m.id === layer.mediaId)?.name ??
          'Media'
        const Icon = layer.kind === 'text' ? Type : layer.kind === 'graphic' ? Shapes : Image
        const update = (changes: Partial<SceneLayer>, order?: number) =>
          change('update_layer', { layerId, changes, order })
        return (
          <div className={'scene-layer' + (expanded ? ' expanded' : '')} key={layerId}>
            <div className="scene-tools">
              <button
                aria-expanded={expanded}
                title={name}
                onClick={() => {
                  setSelected(expanded ? undefined : layerId)
                  if (!expanded) seek(clip.start + layer.start + Math.min(0.5, layer.duration / 2))
                }}
              >
                {expanded ? <ChevronDown /> : <ChevronRight />}
                <Icon />
                <span>{name}</span>
              </button>
              {expanded && layers.length > 1 && (
                <>
                  <button
                    aria-label="Move layer up the list"
                    title="Move earlier in layer order"
                    disabled={index === 0}
                    onClick={() => {
                      setSelected(layerId)
                      update({}, index - 1)
                    }}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    aria-label="Move layer down the list"
                    title="Move later in layer order"
                    disabled={index === layers.length - 1}
                    onClick={() => {
                      setSelected(layerId)
                      update({}, index + 1)
                    }}
                  >
                    <ArrowDown />
                  </button>
                </>
              )}
              <button
                aria-label={'Remove layer ' + name}
                title="Remove layer"
                onClick={() => {
                  if (expanded) setSelected(undefined)
                  change('remove_layer', { layerId })
                }}
              >
                <Trash2 />
              </button>
            </div>
            {expanded && (
              <LayerFields
                {...{ layer, layout, media, update }}
                panel={
                  layer.panel ?? layers.slice(0, index + 1).filter((l) => l.kind === 'media').length
                }
                duration={clip.duration}
                frame={1 / project.timeline.fps}
              />
            )}
          </div>
        )
      })}
      <select
        aria-label="Add scene layer"
        className="scene-add"
        value=""
        disabled={layers.length >= 32}
        onChange={(e) => add(e.target.value)}
      >
        <option value="" disabled>
          ＋ Add layer
        </option>
        <option value="text">Text</option>
        <optgroup label="Graphics">
          {Object.entries(graphics).map(([key, label]) => (
            <option key={key} value={'graphic:' + key}>
              {label}
            </option>
          ))}
        </optgroup>
        {count < { split: 1, triptych: 2, prints: 5, full: 32, canvas: 32 }[layout] && (
          <optgroup label="Photos and silent video">
            {media.map((m) => (
              <option key={m.id} value={'media:' + m.id}>
                {m.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </Group>
  )
}

export function Envelope({ clip, change, seek, time }: Controls & { time: number }) {
  const points = clip.envelope ?? []
  const local = clamp(time - clip.start, 0, clip.duration)
  function adjust(at: number, gain?: number) {
    const next = points.filter((point) => point.time !== at)
    if (gain !== undefined) next.push({ time: at, gain })
    change('set_audio_envelope', { points: next.sort((a, b) => a.time - b.time) })
  }
  return (
    <>
      <div className="ci-heading">
        <strong>Gain curve</strong>
        <button
          className="ci-point-add"
          disabled={points.length >= 128 || points.some((p) => Math.abs(p.time - local) < 1e-6)}
          onClick={() => adjust(local, gainAt(clip, local))}
        >
          <Plus />
          Point · {local.toFixed(2)}s
        </button>
      </div>
      {!!points.length && (
        <div className="ci-points">
          {points.map((p) => (
            <div
              key={p.time}
              className={'ci-point' + (Math.abs(p.time - local) < 1e-6 ? ' active' : '')}
            >
              <button title="Go to gain point" onClick={() => seek(clip.start + p.time)}>
                <Diamond />
                {rounded(p.time)}s
              </button>
              <NumberBox
                label={'Gain at ' + rounded(p.time) + 's'}
                min={0}
                max={400}
                unit="%"
                step={1}
                value={p.gain * 100}
                set={(v) => adjust(p.time, v / 100)}
              />
              <button
                title="Remove gain point"
                aria-label={'Remove gain point at ' + rounded(p.time) + 's'}
                onClick={() => adjust(p.time)}
              >
                <X />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
