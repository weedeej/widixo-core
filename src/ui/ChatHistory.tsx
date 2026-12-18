import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronRight, CircleAlert, Download, Film, FolderOpen } from 'lucide-react'
import { isConversationMessage, type Message } from '../shared/bridge'
import type { Project } from '../shared/model'
import { mobile, useEditor } from './editor'
import { cloud } from './cloud-mode'
import {
  activityLabel,
  analysisActivity,
  describeCall,
  groupMessages,
  type Activity,
} from './chatActivity'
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

export function ActivityText({ label }: { label: string }) {
  const analysis = analysisActivity.exec(label)
  return analysis ? (
    <span className="analysis-label">
      <span>{analysis[1]}</span>{' '}
      <span>
        via <em>{analysis[2]}</em>
      </span>
    </span>
  ) : (
    <span>{label}</span>
  )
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
      <span className="call-title">
        <ActivityText label={label} />
      </span>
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
  if (message.compacted) return <div className="context-status">Context Compacted</div>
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
    <div
      className={'message ' + message.role}
      data-chat-message={(!pending && isConversationMessage(message)) || undefined}
    >
      {text
        ? text.split(/\*\*([^*]+)\*\*/g).map((s, i) => (i % 2 ? <strong key={i}>{s}</strong> : s))
        : message.role === 'user'
          ? 'Structured request'
          : 'Technical details omitted.'}
    </div>
  )
}

type Page = { messageOffset: number; messages: Message[] }

export function ChatHistory({
  messages,
  partial,
  children,
}: {
  messages: Message[]
  partial: string
  children?: ReactNode
}) {
  const { project, run, messageOffset = 0, compacting } = useEditor()
  const log = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const anchorPage = useRef<number | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [history, setHistory] = useState<Page>()

  // While someone reads earlier replies, retain rows sliding off the live page.
  // A fresh snapshot after reconnect may be disjoint. Never bridge a gap.
  const page = useMemo(() => {
    const count = history ? messageOffset - history.messageOffset : 0
    if (!history || count < 0 || count > history.messages.length) return { messageOffset, messages }
    return {
      messageOffset: history.messageOffset,
      messages: [...history.messages.slice(0, count), ...messages],
    }
  }, [history, messages, messageOffset])

  async function loadOlder() {
    const before = page.messageOffset
    follow.current = false
    setLoading(true)
    setHistory(page)
    const older: Page | undefined = await run('older_messages', { projectId: project.id, before })
    setLoading(false)
    if (
      !log.current ||
      !older?.messages.length ||
      older.messageOffset + older.messages.length !== before
    )
      return
    anchorPage.current = older.messageOffset
    setHistory((current) =>
      current?.messageOffset === before
        ? { messageOffset: older.messageOffset, messages: [...older.messages, ...current.messages] }
        : current,
    )
  }
  useLayoutEffect(() => {
    const node = log.current!
    if (anchorPage.current === page.messageOffset) {
      // Groups can grow without changing scrollHeight. Anchor inside the chat
      // to the first newly loaded message, skipping activity and status rows.
      const first = node.querySelector<HTMLElement>('[data-chat-message]')
      if (first) {
        const top = first.getBoundingClientRect().top - node.getBoundingClientRect().top
        node.scrollTop += top - parseFloat(getComputedStyle(node).paddingTop)
      }
      anchorPage.current = undefined
    } else if (follow.current && !loading) {
      node.scrollTop = mobile && !messages.length && !partial ? 0 : node.scrollHeight
    }
    if (
      history &&
      (history.messageOffset !== page.messageOffset || history.messages.length !== page.messages.length)
    )
      setHistory(follow.current && !loading ? undefined : page)
  }, [page, partial, compacting, history, loading])

  // Playback ticks and streamed text don't require parsing stored activity again.
  const rows = useMemo(() => {
    let index = page.messageOffset
    return groupMessages(page.messages).map((row) => {
      const key = index
      if ('calls' in row) {
        index += row.calls.length
        return <CallGroup key={key} row={row} project={project} />
      }
      index++
      return <Bubble key={key} message={row} />
    })
  }, [page, project])
  return (
    <div
      className="chat"
      ref={log}
      onScroll={({ currentTarget: node }) => {
        follow.current = Math.ceil(node.scrollTop + node.clientHeight) >= node.scrollHeight
        if (!follow.current && !history) setHistory(page)
      }}
    >
      {children}
      {page.messageOffset > 0 && (
        <button type="button" className="btn load-older" disabled={loading} onClick={loadOlder}>
          Load older conversation
        </button>
      )}
      {rows}
      {compacting && (
        <div className="context-status" role="status">
          Context Compacting
        </div>
      )}
      {partial && <Bubble message={{ role: 'assistant', text: partial }} pending />}
    </div>
  )
}
