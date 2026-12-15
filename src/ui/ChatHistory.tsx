import { useMemo } from 'react'
import { Check, ChevronRight, CircleAlert, Download, Film, FolderOpen } from 'lucide-react'
import type { Message } from '../shared/bridge'
import type { Project } from '../shared/model'
import { mobile, useEditor } from './editor'
import { cloud } from './cloud-mode'
import { activityLabel, describeCall, groupMessages, type Activity } from './chatActivity'
import { chatError, chatReply, chatText } from './chatText'

function FileActions({ file, tool }: { file: string; tool: string }) {
  const { run, open } = useEditor()
  if (tool === 'export otio')
    return (
      <div className="call-file">
        <button
          className="btn"
          title={mobile || cloud ? 'Save OTIO to device' : 'Show OTIO in folder'}
          onClick={() => run('reveal', { file, format: 'otio' })}
        >
          {mobile || cloud ? <Download /> : <FolderOpen />}
          {mobile || cloud ? 'Save OTIO' : 'Show OTIO'}
        </button>
      </div>
    )
  const label = cloud ? 'Download' : mobile ? 'Save to device' : 'Show in folder'
  return (
    <div className="call-file">
      <button className="btn" onClick={() => open({ preview: file })}>
        <Film /> Review
      </button>
      <button className="icon" onClick={() => run('reveal', { file })} title={label} aria-label={label}>
        {mobile || cloud ? <Download /> : <FolderOpen />}
      </button>
    </div>
  )
}

function Status({ failed }: { failed: boolean }) {
  return failed ? <CircleAlert className="failed" aria-hidden /> : <Check className="done" aria-hidden />
}

function CallGroup({ row, project }: { row: Activity; project: Project }) {
  const { calls } = row
  const grouped = calls.length > 1
  const failures = calls.filter((m) => m.role === 'error').length
  const label = activityLabel(row.tool)
  const summary = calls.map((m) => describeCall(m, project))
  const file = !grouped && calls[0].file
  const heading = (
    <>
      <Status failed={!!failures} />
      <span className="call-title">{label}</span>
      {grouped && <span className="call-count">×{calls.length}</span>}
      {!!failures && <span className="failed">{grouped ? failures + ' failed' : 'Failed'}</span>}
    </>
  )
  return (
    <div className="activity">
      {grouped || summary[0] ? (
        <details>
          <summary
            aria-label={
              grouped
                ? label + ', ' + calls.length + ' calls' + (failures ? ', ' + failures + ' failed' : '')
                : undefined
            }
          >
            {heading}
            <ChevronRight className="disclose" aria-hidden />
          </summary>
          <ol className="call-list">
            {calls.map((m, i) => (
              <li key={i}>
                <div className={m.role === 'error' ? 'failed' : undefined}>
                  {grouped && <span className="call-number">{i + 1}</span>}
                  {grouped && !!failures && <Status failed={m.role === 'error'} />}
                  <span>{summary[i] || 'Completed'}</span>
                </div>
                {grouped && m.file && <FileActions file={m.file} tool={row.tool} />}
              </li>
            ))}
          </ol>
        </details>
      ) : (
        <div className="call-static">{heading}</div>
      )}
      {file && <FileActions file={file} tool={row.tool} />}
    </div>
  )
}

function Bubble({ message, pending }: { message: Message; pending?: boolean }) {
  if (message.role === 'error')
    return (
      <div className="message chat-error">
        <CircleAlert aria-hidden />
        {chatError(message.text)}
      </div>
    )
  const text = message.role === 'assistant' ? chatReply(message.text) : chatText(message.text)
  if (!text && pending) return null
  return (
    <div className={'message ' + message.role}>
      {text
        ? text.split(/\*\*([^*]+)\*\*/g).map((s, i) => (i % 2 ? <strong key={i}>{s}</strong> : s))
        : message.role === 'user'
          ? 'Structured request'
          : 'Technical details omitted.'}
    </div>
  )
}

export function ChatHistory({ messages, partial }: { messages: Message[]; partial: string }) {
  const { project } = useEditor()
  // Playback ticks and streamed text don't require parsing stored activity again.
  const rows = useMemo(
    () =>
      groupMessages(messages).map((row, i) =>
        'calls' in row ? (
          <CallGroup key={i + '-' + row.tool} row={row} project={project} />
        ) : (
          <Bubble key={i} message={row} />
        ),
      ),
    [messages, project],
  )
  return (
    <>
      {rows}
      {partial && <Bubble message={{ role: 'assistant', text: partial }} pending />}
    </>
  )
}
