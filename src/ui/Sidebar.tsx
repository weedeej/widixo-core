import { useEffect, useRef, useState } from 'react'
import { StoryLink } from './Production'
import {
  AudioLines,
  ChartNoAxesColumn,
  ChevronDown,
  ChevronRight,
  Film,
  ListRestart,
  LoaderCircle,
  PanelRight,
  SlidersHorizontal,
  Sparkles,
  TextCursorInput,
  WandSparkles,
} from 'lucide-react'
import { useEditor, IconButton, mobile, stamp } from './editor'
import { Inspector } from './Inspector'
import { Composer, emptyDraft } from './Composer'
import type { Reference } from '../shared/extensions'
import { asset } from '../shared/bridge'
import { ActivityText, ChatHistory } from './ChatHistory'
import { cloud } from './cloud-mode'
import { HostAccess } from './HostAccess'

function ClipPicker() {
  const { project, select, seek, setPlaying, setPanel } = useEditor()
  const ordered = [...project.timeline.clips].sort((a, b) => a.start - b.start)
  return (
    <div className="clip-picker">
      <h2>{ordered.length ? 'Choose a clip' : 'No clips yet'}</h2>
      {!ordered.length && (
        <button className="btn" onClick={() => setPanel('library')}>
          Open library
        </button>
      )}
      {ordered.map((c) => {
        const source = project.media.find((m) => m.id === c.mediaId)
        return (
          <button
            key={c.id}
            onClick={() => {
              setPlaying(false)
              select(c)
              seek(c.start)
            }}
          >
            {source?.poster ? (
              <img src={asset(source.poster)} alt="" />
            ) : (
              <i>{c.track === 'title' ? <TextCursorInput /> : <AudioLines />}</i>
            )}
            <span>
              <strong>{c.text ?? source?.name}</strong>
              <small>
                {stamp(c.start, project.timeline.fps)} · {c.duration.toFixed(2)} s
              </small>
            </span>
            <ChevronRight />
          </button>
        )
      })}
    </div>
  )
}

export function Sidebar() {
  const {
    project,
    clip,
    run,
    time,
    seek,
    panel,
    setPanel,
    messages,
    mediaSelection,
    partial,
    provider,
    progress,
    usage,
    settings,
    open,
  } = useEditor()
  const [draft, setDraft] = useState(emptyDraft)
  const [pending, setPending] = useState<string>()
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    setDraft(emptyDraft)
    setPending(undefined)
  }, [project.id])
  // Only clear this device's draft when the host has actually saved it in chat.
  useEffect(() => {
    if (pending && messages.some((m) => m.role === 'user' && m.requestId === pending)) {
      setDraft(emptyDraft)
      setPending(undefined)
    }
  }, [messages, pending])
  async function send(prompt: string, references: Reference[]) {
    if (!prompt.trim() || pending || (progress && !progress.steerId)) return
    if (!progress && !provider.connected) {
      open({ settings: 'assistant' })
      return
    }
    const requestId = crypto.randomUUID()
    setPending(requestId)
    if (progress?.steerId) {
      const accepted = await run('steer', {
        id: progress.steerId,
        requestId,
        prompt: prompt.trim(),
        references,
      })
      // On a companion the acknowledgement may arrive before the chat update.
      // If chat arrived first, leave any newer draft alone.
      if (accepted === true) setDraft((current) => (current === draft ? emptyDraft : current))
    } else {
      await run('assist', {
        requestId,
        prompt: prompt.trim(),
        references,
        time,
        clipId: clip?.id,
        mediaIds: mediaSelection,
      })
    }
    // A rejection or disconnect before acknowledgement leaves the text editable.
    setPending((id) => (id === requestId ? undefined : id))
  }
  const starter = project.timeline.clips.length
    ? [
        [
          <AudioLines />,
          'Check the beat sync',
          'Check the timing of the cuts against the soundtrack and tighten them to the beat where it serves the story.',
        ],
        [
          <WandSparkles />,
          'Refine the pacing',
          'Review the visual story and refine the pacing. Save a checkpoint before editing.',
        ],
        [
          <TextCursorInput />,
          'Style the titles',
          'Design a restrained title treatment that suits these images.',
        ],
      ]
    : [
        [
          <Film />,
          'Build a first cut',
          'Review my footage and assemble a first cut with a clear story.',
        ],
        [
          <AudioLines />,
          'Cut to music',
          'Analyze the soundtrack, then cut my footage to the music with a clear progression.',
        ],
      ]
  const current = progress?.apiUsage
  const tokens = current ?? usage
  const total = tokens.input + tokens.output
  if (mobile && panel !== 'assistant' && panel !== 'inspector') return null
  return (
    <aside id="sidebar">
      {!mobile && (
        <div className="tabs">
          <button
            className={panel === 'assistant' ? 'chosen' : ''}
            onClick={() => setPanel('assistant')}
          >
            <Sparkles /> Assistant
          </button>
          <button
            className={panel === 'inspector' ? 'chosen' : ''}
            onClick={() => setPanel('inspector')}
          >
            <SlidersHorizontal />
            Inspector
          </button>
        </div>
      )}
      {panel === 'assistant' ? (
        <>
          <div className="chat-tools">
            <button onClick={() => open({ settings: 'assistant' })} className="provider">
              <i className={provider.connected ? 'online' : ''} />
              {cloud || provider.apiId ? (
                <span title={provider.connected ? provider.label : 'Use your own API key'}>
                  {provider.connected ? provider.label : 'Connect provider'}
                </span>
              ) : provider.connected ? (
                'Codex CLI'
              ) : mobile ? (
                'Link Codex on desktop'
              ) : settings.linked ? (
                'Connect Codex'
              ) : (
                'Disconnected'
              )}
              <ChevronDown size={13} />
            </button>
            <div className="spacer" />
            {progress ? (
              <div className="assistant-progress" role="status" title={progress.label}>
                <LoaderCircle className="spin" size={15} />
                <ActivityText label={progress.label} />
                {progress.fraction != null && Math.round(progress.fraction * 100) + '%'}
              </div>
            ) : (
              <IconButton
                label="Clear conversation"
                disabled={!messages.length || !!progress}
                onClick={() => open('clear')}
              >
                <ListRestart />
              </IconButton>
            )}
          </div>
          <StoryLink />
          <ChatHistory key={project.id + ':' + !!messages.length} messages={messages} partial={partial}>
            {!messages.length && (
              <div className="welcome">
                <div className="assistant-mark">
                  <Sparkles size={24} />
                </div>
                <h2>What’s the story?</h2>
                <p>
                  {project.media.length
                    ? 'Describe the cut you have in mind.'
                    : cloud
                      ? 'Import your footage, then describe the edit.'
                      : 'Start from a template or import footage.'}
                </p>
                <div className="suggestions">
                  {starter.map(([icon, label, text], i) => (
                    <button
                      key={i}
                      disabled={!!pending}
                      onClick={() => {
                        setDraft({ prompt: String(text), selected: [] })
                        input.current?.focus()
                      }}
                    >
                      {icon}
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </ChatHistory>
          <Composer key={project.id} {...{ draft, setDraft, input, send }} pending={!!pending} />
          <div className="usage" data-live={!!current || undefined}>
            <button
              onClick={() => open({ settings: 'usage' })}
              title={
                current
                  ? 'Input and output tokens reported this turn, including cached input'
                  : 'Project input and output tokens, including cached input'
              }
            >
              <ChartNoAxesColumn />
              <span>
                {total.toLocaleString()} tokens{current && ' this turn'}
              </span>
            </button>
            {cloud ? (
              <button onClick={() => open({ settings: 'privacy' })}>Data sharing</button>
            ) : (
              <HostAccess />
            )}
          </div>
        </>
      ) : clip ? (
        <div className="inspector" key={mobile ? clip.id : undefined}>
          <Inspector key={clip.id} {...{ project, clip, run, time, seek }} />
        </div>
      ) : mobile ? (
        <ClipPicker />
      ) : (
        <div className="no-selection">
          <PanelRight /> Select a timeline clip
        </div>
      )}
    </aside>
  )
}
