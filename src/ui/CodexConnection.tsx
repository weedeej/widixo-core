import { useState } from 'react'
import { ChevronDown, Download, LoaderCircle, LogIn, RotateCcw } from 'lucide-react'
import { IconButton, mobile, useEditor } from './editor'
import { cloud } from './cloud-mode'

const working = {
  install_codex: 'Installing Codex…',
  login: 'Signing in…',
  provider: 'Checking Codex…',
  use_codex: 'Connecting…',
  link: 'Disconnecting…',
}

// A browser sign-in or download can outlive the Settings dialog that started it.
export function useCodexConnection(
  run: (tool: string, args?: Record<string, unknown>) => Promise<unknown>,
) {
  const [pending, setPending] = useState<keyof typeof working>()
  async function perform(tool: keyof typeof working) {
    if (pending) return
    setPending(tool)
    try {
      await run(tool, tool === 'link' ? { linked: false } : undefined)
    } finally {
      setPending(undefined)
    }
  }
  return { pending, perform }
}

export function CodexAction() {
  const { provider, codex, progress } = useEditor()
  const { codexStatus: status } = provider
  const checking = !status && !provider.apiId && !provider.connected
  const busy = codex.pending || checking
  const tool = provider.apiId
    ? 'use_codex'
    : status === 'missing'
      ? 'install_codex'
      : status === 'error'
        ? 'provider'
        : 'login'
  return (
    <button
      type="button"
      className={provider.apiId ? 'btn' : 'primary'}
      disabled={!!busy || !!progress}
      aria-busy={!!busy}
      title={status === 'error' ? provider.label : undefined}
      onClick={() => codex.perform(tool)}
    >
      {busy ? (
        <>
          <LoaderCircle className="spin" />
          {working[codex.pending ?? 'provider']}
        </>
      ) : tool === 'install_codex' ? (
        <>
          <Download /> Install Codex
        </>
      ) : tool === 'provider' ? (
        <>
          <RotateCcw /> Retry Codex
        </>
      ) : tool === 'use_codex' ? (
        'Use'
      ) : (
        <>
          <LogIn /> Sign in with ChatGPT
        </>
      )}
    </button>
  )
}

export function AssistantProvider() {
  const { provider, open } = useEditor()
  const settings = () => open({ settings: 'assistant' })
  const api = cloud || provider.apiId
  if (!mobile && !api && !provider.connected)
    return (
      <>
        <CodexAction />
        <IconButton label="Assistant settings" onClick={settings}>
          <ChevronDown />
        </IconButton>
      </>
    )
  return (
    <button onClick={settings} className="provider">
      <i className={provider.connected ? 'online' : ''} />
      {api ? (
        <span title={provider.connected ? provider.label : 'Use your own API key'}>
          {provider.connected ? provider.label : 'Connect provider'}
        </span>
      ) : mobile ? (
        provider.connected ? (
          'Codex CLI'
        ) : (
          'Link Codex on desktop'
        )
      ) : (
        <span title={provider.label}>
          {provider.codexChatGPT ? 'ChatGPT Connected' : provider.label}
        </span>
      )}
      <ChevronDown size={13} />
    </button>
  )
}
