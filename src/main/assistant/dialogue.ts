import type { Message } from '../../shared/bridge'

export type Turn = 'assistant' | 'template' | 'revision' | 'extract'
// Older project files contain plain messages without any turn markers.
export type ProjectMessage = Message & { origin?: Turn; opensDraft?: boolean }

const request = (m: ProjectMessage) => m.role === 'user' && m.origin !== 'extract'

function briefs(messages: ProjectMessage[]) {
  const users = messages.filter(request)
  return [...users.slice(0, 1), ...users.filter((m) => m.opensDraft).slice(-1)]
}

// Keep one chronological log for both clients. Tool traffic can roll over
// without erasing the brief or feedback from the conversation it belongs to.
export function appendMessage(previous: ProjectMessage[], message: ProjectMessage) {
  const log = [...previous, message]
  if (log.length <= 400) return log
  const retained = new Set([
    ...briefs(log),
    ...log.filter((m) => m.role === 'user').slice(-50),
    ...log.filter((m) => m.role === 'assistant').slice(-50),
  ])
  log.splice(
    log.findIndex((entry) => !retained.has(entry)),
    1,
  )
  return log
}

export function priorDialogue(messages: ProjectMessage[], turn: Turn) {
  if (turn === 'extract') return []
  // A selected template starts a different cut. Keep project observations
  // from the user, without replaying an earlier template or its agent output.
  // A composer brief may be followed by clarifications before the user
  // gives the go-ahead. Preserve those when the new draft starts in chat.
  const draft = messages.findLastIndex((m) => m.opensDraft)
  const start = turn === 'revision' && messages[draft]?.origin === 'template' ? draft : 0
  const dialogue = messages.slice(start).filter((m) => {
    if (turn === 'template') return request(m) && (!m.origin || m.origin === 'assistant')
    return request(m) || (m.role === 'assistant' && m.origin !== 'extract')
  })
  // Reserve space for corrections even if an agent posts many progress notes.
  const picked = new Set([...briefs(dialogue), ...dialogue.filter(request).slice(-4)])
  for (let i = dialogue.length - 1; i >= 0 && picked.size < 10; i--) picked.add(dialogue[i])
  return dialogue.filter((m) => picked.has(m)).map(({ role, text }) => ({ role, text }))
}
