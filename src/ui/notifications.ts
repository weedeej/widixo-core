import type { AssistantStatus } from '../shared/bridge'
import { webCompanion } from './browser-install'
import { cloud } from './cloud-mode'

let permission: Promise<NotificationPermission> | undefined
let worker: Promise<ServiceWorkerRegistration> | undefined
const tag = 'widixo-assistant'

export function canRequestNotifications() {
  return (
    (cloud || webCompanion) &&
    window.isSecureContext &&
    'Notification' in window &&
    Notification.permission === 'default'
  )
}

// Called directly from a user gesture, before any asynchronous editor work.
export function requestNotifications() {
  if (!canRequestNotifications() || permission) return
  try {
    permission = Notification.requestPermission()
    void permission.catch(() => {}).finally(() => {
      permission = undefined
    })
  } catch {
    // A browser policy may disable notifications without hiding the API.
  }
}

let latest: AssistantStatus | null = null
let fallback: Notification | undefined
export async function showStatus(value: AssistantStatus | null) {
  if (!(cloud || webCompanion) || !('Notification' in window)) return
  latest = value
  try {
    if (permission) await permission
    if (Notification.permission !== 'granted' || latest !== value) return
    const title = value && value.status + ': ' + value.project
    if ('serviceWorker' in navigator) {
      try {
        worker ??= navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
          .then(() => navigator.serviceWorker.ready)
        const registration = await worker
        if (latest !== value) return
        if (title) await registration.showNotification(title, { tag })
        else for (const item of await registration.getNotifications({ tag })) item.close()
        return
      } catch {
        worker = undefined
      }
    }
    if (latest !== value) return
    fallback?.close()
    if (title) {
      fallback = new Notification(title, { tag })
      fallback.onclick = () => window.focus()
    }
  } catch {
    // Permission changes or unsupported delivery must never interrupt editing.
  }
}
