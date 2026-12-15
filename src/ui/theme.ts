import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const preference = 'widixo.theme'
const changeEvent = 'widixo:theme'

function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
}

/** Apply the device preference before mounting the editor, sign-in or pairing screen. */
export function initializeTheme(): Theme {
  let theme = currentTheme()
  try {
    theme = window.localStorage.getItem(preference) === 'light' ? 'light' : 'dark'
  } catch {
    // A restricted webview can still use the current document's theme.
  }
  applyTheme(theme)
  return theme
}

export function setTheme(theme: Theme) {
  applyTheme(theme)
  try {
    window.localStorage.setItem(preference, theme)
  } catch {
    // Keep the choice for this page even when storage is unavailable.
  }
  window.dispatchEvent(new Event(changeEvent))
}

export function subscribeTheme(notify: () => void) {
  function sync(event: StorageEvent) {
    if (event.key !== preference && event.key !== null) return
    initializeTheme()
    notify()
  }
  window.addEventListener(changeEvent, notify)
  window.addEventListener('storage', sync)
  return () => {
    window.removeEventListener(changeEvent, notify)
    window.removeEventListener('storage', sync)
  }
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, currentTheme, () => 'dark' as const)
}
