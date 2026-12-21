import { originalFetch } from '../main/assistant/api/media-protocol'
import { mediaExtensions } from '../shared/bridge'
import { cloud } from './cloud-mode'
import { animateDismissal, showModal } from './dialog-motion'

// Check before and after fetching a workspace in the background. A new
// project must not displace a dialog, playback or an unsent message.
export function editorIdle() {
  return (
    !document.hidden &&
    !document.querySelector(
      'dialog[open], input[type=file], .composer-chip, #monitor [aria-label^="Pause"]',
    ) &&
    !document.activeElement?.matches('input, [contenteditable=true]') &&
    !Array.from(document.querySelectorAll('textarea')).some((field) => field.value)
  )
}

// The host authenticates requests with a secure, HttpOnly cookie. Neither the
// browser UI nor the service worker needs a token or the desktop's file paths.
export type PairStatus = {
  status: 'connected' | 'denied' | 'pending' | 'busy'
  code?: string
}

export class HostUnavailable extends Error {
  constructor() {
    super(
      cloud
        ? 'Can’t reach the Widixo service. Check your connection.'
        : 'Can’t reach Widixo. Check your network and make sure the desktop host is running.',
    )
  }
}

let cloudSession = ''
export function bindCloudSession(view: string) {
  cloudSession = view
}
export async function send(path: string, body?: object, timeout = 0, signal?: AbortSignal) {
  const abort = timeout ? new AbortController() : undefined
  const timer = abort && setTimeout(() => abort.abort(), timeout)
  try {
    const original = path === '/analysis/original' ? originalFetch(body) : undefined
    const upload = body instanceof File
    const response = await fetch(path, {
      method: body ? 'POST' : 'GET',
      mode: 'same-origin',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: {
        'X-Cutline': '1',
        ...(cloud && cloudSession ? { 'X-Cutline-Session': cloudSession } : {}),
        ...(original?.headers ??
          (body ? { 'Content-Type': upload ? 'application/octet-stream' : 'application/json' } : {})),
      },
      body: original?.body ?? (upload ? body : body && JSON.stringify(body)),
      signal: abort?.signal ?? signal,
    })
    // An intermediary can reject a large upload with HTML before Widixo
    // responds. Let this source use client reads without disabling the model.
    if (original && response.status === 413) {
      await response.body?.cancel()
      return { state: 'done', sampled: false, text: '' }
    }
    if (cloud && response.status === 401 && cloudSession)
      window.dispatchEvent(new Event('cutline:unauthorized'))
    const result = await response.json()
    if (!response.ok || !result.ok)
      throw new Error(
        typeof result.error === 'string'
          ? result.error
          : cloud
            ? 'Widixo declined this request.'
            : 'The desktop declined this request.',
      )
    return result.value
  } catch (error) {
    if (abort?.signal.aborted || error instanceof TypeError || error instanceof SyntaxError)
      throw new HostUnavailable()
    throw error
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export const checkStatus = (): Promise<PairStatus> => send('/status', undefined, 12000)
export const pairBrowser = (name: string): Promise<PairStatus> => send('/pair', { name }, 12000)
export const forgetBrowser = () => send('/disconnect', {}, 8000)

export async function uploadFiles(
  files: File[],
  projectId: string,
  id?: string,
  progress?: (name: string, index: number) => void,
  signal?: AbortSignal,
) {
  if (!files.length) return false
  if (id && files.length > 1) throw new Error('Choose one file to relink.')
  for (const file of files) {
    if (cloud && file.size > 512 * 1024 ** 2) throw new Error(file.name + ' exceeds 512 MiB.')
    if (file.size > 8 * 1024 ** 3) throw new Error(file.name + ' exceeds 8 GiB.')
    if (!file.size) throw new Error(file.name + ' is empty.')
    if (file.name.length > 150) throw new Error('Shorten file names to 150 characters or fewer.')
    const ext = /^.+\.(\w+)$/.exec(file.name)?.[1].toLowerCase()
    if (!ext || !mediaExtensions.includes(ext))
      throw new Error(file.name + ' is not a supported media file.')
  }
  for (const [index, file] of files.entries()) {
    if (signal?.aborted) return false
    progress?.(file.name, index + 1)
    const query = new URLSearchParams({ projectId, name: file.name })
    if (id) query.set('id', id)
    await send('/upload?' + query, file, 0, signal)
  }
  return true
}

// Launch the picker synchronously during the user's tap, including from an
// existing source dialog. Keep file bytes out of JSON and never create a Blob
// containing the entire album.
export function chooseFiles(relink: boolean) {
  return new Promise<File[]>((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = !relink
    input.accept = ['video/*', 'audio/*', 'image/*', ...mediaExtensions.map((ext) => '.' + ext)].join(
      ',',
    )
    input.hidden = true
    function done() {
      const files = Array.from(input.files ?? [])
      input.remove()
      resolve(files)
    }
    input.onchange = done
    input.oncancel = done
    const parent = document.querySelector('dialog[open]') ?? document.body
    parent.append(input)
    input.click()
  })
}

function transferDialog(title: string, label: string) {
  const dialog = document.createElement('dialog')
  dialog.className = 'browser-transfer'
  dialog.setAttribute('aria-label', title)
  const heading = document.createElement('strong')
  heading.textContent = title
  const detail = document.createElement('p')
  detail.setAttribute('role', 'status')
  detail.textContent = label
  dialog.append(heading, detail)
  dialog.onkeydown = (event) => event.stopPropagation()
  document.body.append(dialog)
  showModal(dialog)
  return { dialog, detail }
}

export async function upload(projectId: string, id?: string, selection?: File[]) {
  const files = selection ?? (await chooseFiles(!!id))
  if (!files.length) return false
  const { dialog, detail } = transferDialog(
    cloud ? 'Uploading to your workspace' : 'Importing to desktop',
    '',
  )
  const abort = new AbortController()
  const progress = document.createElement('progress')
  const stop = document.createElement('button')
  stop.textContent = 'Stop transfer'
  stop.onclick = () => abort.abort()
  dialog.append(progress, stop)
  dialog.oncancel = (event) => {
    event.preventDefault()
    abort.abort()
  }
  try {
    return await uploadFiles(
      files,
      projectId,
      id,
      (name, number) => {
        detail.textContent = number + ' of ' + files.length + ' · ' + name
      },
      abort.signal,
    )
  } catch (error) {
    if (abort.signal.aborted) return false
    throw error
  } finally {
    animateDismissal(dialog)
    dialog.close()
    dialog.remove()
  }
}

export function downloadPath(key: string, name: string) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('This file is no longer available.')
  return '/media/' + key + '?' + new URLSearchParams({ download: name })
}

// Rendering can take minutes. Let the user initiate the actual download with a
// fresh tap, so a large file streams directly to Safari or the download manager.
export function save(key: string, name: string, localUrl?: string) {
  const path = cloud ? (localUrl ?? window.widixo.asset?.(key)) : downloadPath(key, name)
  if (!path) throw new Error('This file is no longer available. Reopen the source or render it again.')
  const { dialog } = transferDialog('Ready to save', name)
  dialog.classList.add('web-download')
  const download = document.createElement('a')
  download.href = path
  download.download = name
  download.textContent = 'Download'
  const close = document.createElement('button')
  close.textContent = 'Cancel'
  close.onclick = () => dialog.close()
  download.onclick = () => window.setTimeout(() => dialog.close('saved'), 0)
  dialog.append(download, close)
  download.focus()
  return new Promise<boolean>((resolve) => {
    dialog.onclose = () => {
      animateDismissal(dialog)
      dialog.remove()
      resolve(dialog.returnValue === 'saved')
    }
  })
}

export function browserRequest(action: string, args: Record<string, any> = {}): Promise<any> {
  switch (action) {
    case 'status':
      return checkStatus()
    case 'disconnect':
      return forgetBrowser()
    case 'call':
      return send('/command', args)
    case 'events':
      return send('/events?since=' + args.since, undefined, 30000)
    case 'upload':
      return upload(args.projectId, args.id)
    case 'save':
      return save(args.key, args.name)
    default:
      throw new Error('This action is unavailable in the browser.')
  }
}
