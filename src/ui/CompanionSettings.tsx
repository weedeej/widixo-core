import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Globe, ShieldCheck, Wifi } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import type { CompanionStatus } from '../shared/bridge'
import { invoke } from './editor'
import './companion.css'

function WebAddress({
  web,
  save,
  busy,
}: {
  web: NonNullable<CompanionStatus['web']>
  save: () => void
  busy: boolean
}) {
  const [copied, setCopied] = useState(false)
  const [privateLink, setPrivateLink] = useState(false)
  const external = web.externalUrl && !privateLink
  const url = external ? web.externalUrl! : web.url
  const link = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(id)
  }, [copied])
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      if (link.current) window.getSelection()?.selectAllChildren(link.current)
    }
  }
  const local = new URL(url).hostname === '127.0.0.1'
  return (
    <div className="web-address">
      {!local && <QRCodeSVG value={url} level="M" size={116} marginSize={4} title="Open the web app" />}
      <div>
        <div className="actions wrap">
          <span ref={link}>{url}</span>
          <button className="btn" onClick={copy}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Copied' : 'Copy link'}
          </button>
          {web.externalUrl && (
            <button
              className="btn"
              onClick={() => {
                setPrivateLink(!privateLink)
                setCopied(false)
              }}
            >
              {external ? 'Local address' : 'External address'}
            </button>
          )}
        </div>
        {!external && (
          <>
            <p>
              {local
                ? 'This address works only on this computer. To connect another device, stop the host and select your Wi-Fi adapter.'
                : 'First, save the public certificate and trust it on your device. Then scan the code and choose Install Widixo.'}
            </p>
            {!web.persisted && (
              <p role="alert">
                Secure storage is unavailable. This certificate will change when you restart the web app.
              </p>
            )}
            <div className="actions wrap">
              <button className="btn" disabled={busy} onClick={save}>
                <ShieldCheck size={15} />
                Save certificate
              </button>
              <details className="web-trust">
                <summary>How to trust it</summary>
                <p>
                  Transfer the .cer file privately. Check its SHA-256 fingerprint against the one below
                  before trusting it. Stop if the fingerprint differs or the browser still shows a
                  warning.
                </p>
                <code>{web.fingerprint}</code>
                <p>
                  Valid until {new Date(web.expires).toLocaleDateString()}. A new host address needs a
                  new certificate.
                </p>
                <p>
                  <b>Windows</b> · Install the certificate for the current user in Trusted Root
                  Certification Authorities.
                </p>
                <p>
                  <b>Android</b> · Search Settings for “Install a certificate” and choose CA certificate.
                </p>
                <p>
                  <b>iPhone or iPad</b> · Install the profile in Settings, then enable full trust under
                  General → About → Certificate Trust Settings. In Safari, use Share → Add to Home
                  Screen.
                </p>
              </details>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export function CompanionSettings() {
  const [status, update] = useState<CompanionStatus>()
  const [ip, setIp] = useState('')
  const [busy, wait] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    const poll = () =>
      invoke('companion_status')
        .then((next: CompanionStatus) => {
          if (live) update(next)
        })
        .catch(() => {})
    void poll()
    const timer = setInterval(poll, 900)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [])
  async function action(tool: string, args?: Record<string, unknown>) {
    wait(true)
    setError('')
    try {
      update(await invoke('companion_' + tool, args))
    } catch (e) {
      setError(String(e).split('Error: ').at(-1) || 'Connection failed')
    } finally {
      wait(false)
    }
  }
  const pending = status?.pending
  const request = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (pending) request.current?.scrollIntoView({ block: 'nearest' })
  }, [pending?.code])
  const address = ip || status?.interfaces[0]?.ip
  const webAvailable = status?.webAvailable !== false
  return (
    <>
      {!status?.address ? (
        <>
          <div className="info-row">
            <Wifi size={18} />
            <select
              style={{ flex: 1, width: 0 }}
              aria-label="Network adapter"
              value={address || ''}
              onChange={(e) => setIp(e.target.value)}
            >
              {status?.interfaces.map(({ ip, label }) => (
                <option key={ip} value={ip}>
                  {label} · {ip}
                </option>
              ))}
            </select>
            <button
              className="btn"
              disabled={busy || !address}
              onClick={() => action('start', { ip: address })}
            >
              Start host
            </button>
          </div>
          <p>
            Choose a shared, trusted network to connect Android{webAvailable && ' or start the web app'}.
            One device at a time can edit your projects, download media and use your active AI provider,
            including paid API calls.
          </p>
        </>
      ) : (
        <>
          <div className="info-row">
            <Wifi size={17} color="var(--mint)" />
            <strong style={{ fontSize: 14, userSelect: 'text' }}>Android · {status.address}</strong>
            <div className="spacer" />
            <button className="btn" disabled={busy} onClick={() => action('stop')}>
              Stop host
            </button>
          </div>
          {pending ? (
            <div
              ref={request}
              role="status"
              style={{ background: 'var(--tint)', borderRadius: 10, padding: '14px 16px' }}
            >
              <strong style={{ overflowWrap: 'anywhere' }}>{pending.name} wants to connect</strong>
              <p style={{ color: 'var(--text)' }}>
                Match this code on your device before allowing access to your projects, media and active
                AI provider, including paid API calls.
              </p>
              <div
                style={{
                  fontSize: 24,
                  letterSpacing: 3,
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {pending.code.slice(0, 5)} {pending.code.slice(5)}
              </div>
              {status.canRemember && (
                <p>Trusted devices can reconnect without a code while the host is running.</p>
              )}
              <div className="actions wrap">
                <button
                  disabled={busy}
                  className="btn"
                  onClick={() => action('decide', { code: pending.code, accept: false })}
                >
                  Decline
                </button>
                <button
                  disabled={busy}
                  className={status.canRemember ? 'btn' : 'primary'}
                  onClick={() => action('decide', { code: pending.code, accept: true })}
                >
                  Allow once
                </button>
                {status.canRemember && (
                  <button
                    disabled={busy}
                    className="primary"
                    onClick={() =>
                      action('decide', { code: pending.code, accept: true, remember: true })
                    }
                  >
                    Trust and connect
                  </button>
                )}
              </div>
            </div>
          ) : status.connected ? (
            <div className="info-row">
              <i className="online" />
              <span>
                Connected to <b>{status.connected}</b>
              </span>
              <button className="btn" onClick={() => action('revoke')}>
                {status.activeId ? 'Forget device' : 'Disconnect'}
              </button>
            </div>
          ) : (
            <p>
              {!webAvailable
                ? 'Enter this address in the Android app.'
                : status.web
                  ? 'Use the Android address above or the browser link below.'
                  : 'Enter this address in the Android app or start the web app below.'}{' '}
              Keep this panel open to compare codes and approve your device.
            </p>
          )}
          {webAvailable && (
            <div className="info-row web-start">
              <Globe size={17} color={status.web ? 'var(--mint)' : 'var(--muted)'} />
              <span>
                <strong>Web app</strong>
                <small>Use Widixo in a browser or install it on your device.</small>
              </span>
              <button
                className="btn"
                disabled={busy}
                onClick={() => action(status.web ? 'web_stop' : 'web_start')}
              >
                {status.web ? 'Stop web app' : 'Start web app'}
              </button>
            </div>
          )}
          {webAvailable && status.web && (
            <WebAddress
              key={status.web.url}
              web={status.web}
              busy={busy}
              save={() => action('certificate')}
            />
          )}
        </>
      )}
      {status?.canRemember && (status.address || status.startup) && (
        <label className="track-keep companion-startup">
          <input
            type="checkbox"
            disabled={busy}
            checked={Boolean(status.startup)}
            onChange={(e) => action('startup', { enable: e.target.checked })}
          />
          Start this host{webAvailable && (status.web || status.startup?.web) ? ' and web app' : ''} when
          Widixo opens{status.startup ? ' on ' + status.startup.ip : ''}
        </label>
      )}
      {status && status.trusted.some((device) => device.id !== status.activeId) && (
        <>
          <h4>Trusted devices</h4>
          {status.trusted
            .filter((device) => device.id !== status.activeId)
            .map((device) => (
              <div key={device.id} className="info-row">
                <i />
                <span>{device.name}</span>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => action('revoke', { id: device.id })}
                >
                  Forget
                </button>
              </div>
            ))}
        </>
      )}
      {status?.warning && <p role="status">{status.warning}</p>}
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
    </>
  )
}
