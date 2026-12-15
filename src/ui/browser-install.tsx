import { useEffect, useState } from 'react'
import { ChevronDown, Download } from 'lucide-react'

export const webCompanion =
  typeof document !== 'undefined' &&
  !!document.querySelector('meta[name="cutline-platform"][content="web"]')

interface InstallPrompt extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let install: InstallPrompt | undefined
let installed = false
const change = () => window.dispatchEvent(new Event('cutline-install'))

if (webCompanion) {
  if ('serviceWorker' in navigator) {
    // Installation may be disabled on a local certificate. The online editor
    // only needs a reachable host and a valid session.
    void Promise.resolve()
      .then(() => navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }))
      .catch(() => {})
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    install = event as InstallPrompt
    change()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    install = undefined
    change()
  })
}

function device() {
  const ua = navigator.userAgent
  if (/iPhone|iPod/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
    return 'iPad'
  if (/Android/.test(ua)) return 'Android'
  if (/Macintosh/.test(ua)) return 'Mac'
  if (/Windows/.test(ua)) return 'Windows PC'
  return 'Web browser'
}

export function browserName() {
  return webCompanion ? device() : ''
}

function installHelp() {
  switch (device()) {
    case 'iPhone':
    case 'iPad':
      return (
        <>
          In Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>. Turn on <b>Open as Web App</b> if
          shown, then tap <b>Add</b>.
        </>
      )
    case 'Android':
      return (
        <>
          Open the browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>.
        </>
      )
    case 'Mac':
      if (!/Chrome|Chromium/.test(navigator.userAgent))
        return (
          <>
            In Safari, choose <b>File</b> → <b>Add to Dock</b>.
          </>
        )
  }
  return (
    <>
      In Chrome or Edge, select the <b>Install</b> icon in the address bar when available.
    </>
  )
}

export function BrowserInstall() {
  const [prompt, setPrompt] = useState(install)
  const [hidden, hide] = useState(installed)
  const [help, showHelp] = useState(false)
  useEffect(() => {
    if (!webCompanion) return
    function update() {
      setPrompt(install)
      hide(installed)
    }
    window.addEventListener('cutline-install', update)
    update()
    return () => window.removeEventListener('cutline-install', update)
  }, [])
  if (
    !webCompanion ||
    hidden ||
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone
  )
    return null
  async function start() {
    if (!prompt) {
      showHelp(!help)
      return
    }
    install = undefined
    change()
    try {
      await prompt.prompt()
      if ((await prompt.userChoice).outcome === 'accepted') hide(true)
    } catch {
      showHelp(true)
    }
  }
  return (
    <div className="browser-install">
      <button type="button" onClick={start} aria-expanded={prompt ? undefined : help}>
        <Download size={17} /> Install Widixo
        {!prompt && <ChevronDown size={15} />}
      </button>
      {help && !prompt && <p>{installHelp()} Keep Widixo running on your desktop to edit.</p>}
    </div>
  )
}
