import { useState, type FormEvent } from 'react'
import { AudioLines, Clapperboard, Disc3, Guitar, LoaderCircle, Music2 } from 'lucide-react'
import { durationOf } from '../shared/model'
import {
  keys,
  musicPromptLimit,
  musicSettings,
  presets,
  scoreLength,
  styles as genres,
} from '../shared/music'
import { useEditor } from './editor'
import './music.css'

const icons = { electronic: AudioLines, lofi: Disc3, cinematic: Clapperboard, funk: Guitar }
const styles = genres.map((id) => ({ id, ...presets[id], icon: icons[id] }))

export function ComposeMusic({ onCreated }: { onCreated: (mediaId: string) => void }) {
  const { project, run, open, notify, progress } = useEditor()
  const cut = durationOf(project.timeline)
  const cutLength = scoreLength(cut) === cut ? String(Number(cut.toFixed(6))) : undefined
  const [prompt, setPrompt] = useState('')
  const [style, choose] = useState<(typeof genres)[number]>()
  const [duration, setDuration] = useState(cutLength ?? '30')
  const [tempo, setTempo] = useState<string>()
  const [meter, setMeter] = useState<string>()
  const [level, setLevel] = useState<number>()
  const [key, setKey] = useState<(typeof keys)[number] | 'auto'>('auto')
  const [mode, setMode] = useState<'major' | 'minor' | 'auto'>('auto')
  const suggested = musicSettings({ prompt, style, key, mode })
  const intensity = level ?? Math.round(suggested.intensity * 100)
  const [busy, setBusy] = useState(false)

  function followPrompt() {
    choose(undefined)
    setTempo(undefined)
    setMeter(undefined)
    setLevel(undefined)
    setKey('auto')
    setMode('auto')
  }

  async function generate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || progress) return
    const form = e.currentTarget
    const data = new FormData(form)
    const seed = data.get('seed')
    setBusy(true)
    const result = await run('generate_music', {
      ...(prompt.trim() && { prompt: prompt.trim() }),
      style,
      duration: Number(duration),
      meter: meter === undefined ? undefined : Number(meter),
      bpm: tempo === undefined ? undefined : Number(tempo),
      key,
      mode,
      intensity: level === undefined ? undefined : level / 100,
      ...(seed ? { seed: Number(seed) } : {}),
    })
    if (!form.isConnected) return
    setBusy(false)
    if (!result?.data?.mediaId) return
    onCreated(result.data.mediaId)
    open()
    notify('Music added to Media')
  }

  return (
    <form className="music-form" onSubmit={generate} aria-busy={busy}>
      <fieldset disabled={busy || !!progress}>
        <label className="field music-prompt">
          Prompt (optional)
          <textarea
            rows={2}
            maxLength={musicPromptLimit}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Soft lo-fi in D minor at 84 BPM"
          />
        </label>
        <div className="music-hint">
          <span>Describe how you want the music to sound. Manual choices take priority.</span>
          {(style ||
            tempo !== undefined ||
            meter !== undefined ||
            level !== undefined ||
            key !== 'auto' ||
            mode !== 'auto') && (
            <button type="button" onClick={followPrompt}>
              Reset choices
            </button>
          )}
        </div>
        <fieldset>
          <legend>Style</legend>
          <div className="music-styles">
            {styles.map((option) => (
              <label key={option.id}>
                <input
                  type="radio"
                  name="style"
                  value={option.id}
                  checked={option.id === suggested.style}
                  onChange={() => choose(option.id)}
                  onClick={() => choose(option.id)}
                />
                <option.icon />
                {option.name}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="fields music-timing">
          <div className="field">
            <div className="music-duration">
              <label htmlFor="music-length">Duration (s)</label>
              {cutLength && (
                <button
                  type="button"
                  aria-label="Match timeline duration"
                  onClick={() => setDuration(cutLength)}
                >
                  Match cut
                </button>
              )}
            </div>
            <input
              id="music-length"
              type="number"
              inputMode="decimal"
              required
              min={2}
              step="any"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            />
          </div>
          <label className="field">
            Tempo (BPM)
            <input
              type="number"
              inputMode="numeric"
              required
              min={60}
              max={180}
              value={tempo ?? suggested.bpm}
              onChange={(e) => setTempo(e.target.value)}
            />
          </label>
          <label className="field">
            Beats per bar
            <input
              type="number"
              inputMode="numeric"
              required
              min={1}
              value={meter ?? suggested.meter}
              onChange={(e) => setMeter(e.target.value)}
            />
          </label>
        </div>
        <div className="fields music-pitch">
          <label className="field">
            Key
            <select name="key" value={key} onChange={(e) => setKey(e.target.value as typeof key)}>
              <option value="auto">Auto</option>
              {keys.map((key) => (
                <option key={key}>{key}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Mode
            <select name="mode" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              <option value="auto">Auto</option>
              <option value="major">Major</option>
              <option value="minor">Minor</option>
            </select>
          </label>
          <label className="field">
            Seed
            <input
              name="seed"
              type="number"
              inputMode="numeric"
              min={0}
              max={2147483647}
              placeholder="Random"
              title="Use the same seed and settings to repeat a track."
            />
          </label>
        </div>
        <label className="field music-intensity">
          Intensity
          <input
            type="range"
            min={0}
            max={100}
            value={intensity}
            aria-valuetext={intensity + '%'}
            onChange={(e) => setLevel(e.target.valueAsNumber)}
          />
          <span aria-hidden>{intensity}%</span>
        </label>
      </fieldset>
      <p>
        Composes in{' '}
        <strong>
          {suggested.key} {suggested.mode}
        </strong>
        . Open the track in Media to listen.
      </p>
      <div className="actions end">
        <button className="btn" type="button" onClick={() => open()}>
          {busy ? 'Close' : 'Cancel'}
        </button>
        <button className="primary" disabled={busy || !!progress}>
          {busy ? (
            <>
              <LoaderCircle className="spin" /> Composing…
            </>
          ) : (
            <>
              <Music2 /> Generate music
            </>
          )}
        </button>
      </div>
    </form>
  )
}
