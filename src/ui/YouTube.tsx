import { useState } from 'react'
import { Download } from 'lucide-react'
import { useEditor } from './editor'

export function YouTube() {
  const { run, open, notify, progress } = useEditor()
  const [url, setUrl] = useState('')
  const [format, setFormat] = useState('mp4')
  const [height, setHeight] = useState(1080)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [busy, wait] = useState(false)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!url.trim() || busy || progress) return
        const form = e.currentTarget
        wait(true)
        const result = await run('import_youtube', {
          url: url.trim(),
          format,
          maxHeight: height,
          start: start ? Number(start) : undefined,
          end: end ? Number(end) : undefined,
        })
        wait(false)
        if (result?.data?.mediaId) {
          // A long import can finish after the user opens another dialog.
          if (form.isConnected) open()
          notify('Added ' + result.data.name + ' to the library')
        }
      }}
    >
      <label className="field">
        YouTube video or Short
        <input
          type="url"
          autoFocus
          required
          placeholder="https://youtu.be/…"
          maxLength={2048}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      <div className="fields">
        <label className="field">
          Format
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="mp4">MP4 · Video</option>
            {['mp3', 'm4a', 'wav'].map((f) => (
              <option value={f} key={f}>
                {f.toUpperCase()} · Audio
              </option>
            ))}
          </select>
        </label>
        {format === 'mp4' && (
          <label className="field">
            Max video height
            <select value={height} onChange={(e) => setHeight(Number(e.target.value))}>
              {[360, 720, 1080, 1440, 2160].map((n) => (
                <option key={n} value={n}>
                  {n} px
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="fields">
        <label className="field">
          Start (seconds)
          <input
            type="number"
            min={0}
            max={86400}
            step="any"
            placeholder="0"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label className="field">
          End (seconds)
          <input
            type="number"
            min={0}
            max={86400}
            step="any"
            placeholder="End of video"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
      </div>
      <p>Widixo saves a converted copy in your project on the desktop.</p>
      <div className="actions end">
        <button className="primary" type="submit" disabled={busy || !!progress || !url.trim()}>
          <Download size={15} />
          {busy ? 'Importing…' : 'Import'}
        </button>
      </div>
    </form>
  )
}
