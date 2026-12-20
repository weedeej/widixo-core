import type { Desktop, Event, Workspace } from '../shared/bridge'
declare global {
  interface Window {
    CutlineAndroid: { request: (id: string, action: string, args: string) => void }
    cutlineReply: (id: string, ok: boolean, value: any) => void
    cutlineBack: () => boolean
  }
}
let sequence = 0
const pageId = crypto.randomUUID()
const pending = new Map<string, { resolve: (value: any) => void; reject: (reason: Error) => void }>()
window.cutlineReply = (id, ok, value) => {
  const call = pending.get(String(id))
  if (!call) return
  pending.delete(String(id))
  if (ok) call.resolve(value)
  else call.reject(new Error(String(value || 'Could not reach the desktop.')))
}
export function native(action: string, args: object = {}): Promise<any> {
  return new Promise<any>((resolve, reject) => {
    const id = pageId + '-' + ++sequence
    pending.set(id, { resolve, reject })
    try {
      window.CutlineAndroid.request(id, action, JSON.stringify(args))
    } catch (e) {
      pending.delete(id)
      reject(e)
    }
  })
}

interface Batch {
  version: number
  events: Event[]
}
export async function phoneBridge(request = native): Promise<Desktop> {
  let initial: Batch = await request('events', { since: 0 })
  let current = initial.events.find((e) => e.type === 'state')?.value as Workspace
  if (!current) throw new Error('The host did not return a project.')
  const listeners = new Set<(event: Event) => void>()
  let polling = false
  let ended = false
  async function disconnect() {
    // A browser cannot forget an HttpOnly cookie while the host is offline.
    // Only close the editor once the server has confirmed disconnection.
    await request('disconnect')
    ended = true
    location.reload()
  }
  const send = (event: Event) => {
    if (event.type === 'state') current = event.value
    for (const listener of listeners) listener(event)
  }
  // A restarted desktop has new media handles, event counters and possibly
  // a new interface. Re-enter the signed interface check before editing.
  async function reconnect() {
    window.cutlineBack()
    const message = document.createElement('div')
    message.className = 'link-lost'
    const label = document.createElement('span')
    label.setAttribute('role', 'status')
    label.textContent = 'Reconnecting to desktop…'
    const retry = document.createElement('button')
    retry.textContent = 'Retry now'
    retry.onclick = () => {
      ended = true
      location.reload()
    }
    const exit = document.createElement('button')
    exit.textContent = 'Forget host'
    exit.onclick = async () => {
      exit.disabled = true
      try {
        await disconnect()
      } catch {
        label.textContent = 'To forget this device offline, remove it in desktop Settings.'
        exit.disabled = false
      }
    }
    message.append(label, retry, exit)
    document.body.appendChild(message)
    let delay = 1000
    while (!ended) {
      try {
        const { status } = await request('status')
        if (ended) return
        if (status === 'connected' || status === 'denied') {
          ended = true
          location.reload()
          return
        }
        if (status === 'busy') label.textContent = 'Waiting for the other device to disconnect…'
      } catch {
        label.textContent = 'Waiting for the desktop host…'
      }
      await new Promise((resolve) => setTimeout(resolve, delay))
      delay = Math.min(8000, delay * 2)
    }
  }
  async function poll() {
    if (polling) return
    polling = true
    let errors = 0
    while (!ended && listeners.size) {
      try {
        const next: Batch = await request('events', { since: initial.version })
        initial = next
        for (const event of next.events) send(event)
        errors = 0
      } catch {
        if (ended) break
        if (++errors >= 2) await reconnect()
        else await new Promise((resolve) => setTimeout(resolve, 850))
      }
    }
    polling = false
  }
  window.cutlineBack = () => {
    if (document.querySelector('dialog[open], .monitor.phone-expanded')) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      return true
    }
    return false
  }
  return {
    mobile: true,
    window: () => {},
    drop: async () => {
      throw new Error('Use Import to choose a file on this device.')
    },
    listen: (callback) => {
      listeners.add(callback)
      // A navigation request only applies to an editor that was connected when it arrived.
      for (const event of initial.events) if (event.type !== 'view' && event.type !== 'assistant_status') callback(event)
      void poll()
      return () => {
        listeners.delete(callback)
      }
    },
    invoke: async (tool, args = {}) => {
      if (tool === 'state') return current
      if (tool === 'disconnect') return disconnect()
      if (tool === 'tour_done') return
      const { project } = current
      if (tool === 'import' || tool === 'relink') {
        const upload = { projectId: project.id, id: args.id }
        if (request !== native) return request('upload', upload)
        const indicator = document.createElement('div')
        indicator.className = 'phone-transfer'
        indicator.textContent = 'Importing from this device…'
        document.body.appendChild(indicator)
        try {
          return await request('upload', upload)
        } finally {
          indicator.remove()
        }
      }
      if (tool === 'reveal') {
        const source = project.media.find((m) => m.path === args.file)
        const extension = args.format === 'otio' ? '.otio' : '.mp4'
        return request('save', { key: args.file, name: source?.name || project.name + extension })
      }
      try {
        const result = await request('call', { tool, args, projectId: project.id })
        if (tool === 'export' && result?.file)
          return request('save', { key: result.file, name: result.name })
        return result ?? undefined
      } catch (error) {
        if (tool === 'stop_preview') return
        throw error
      }
    },
  }
}
