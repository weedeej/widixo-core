import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ChevronDown,
  Clapperboard,
  Library as LibraryIcon,
  Redo2,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Upload,
} from 'lucide-react'
import { IconButton, useEditor } from './editor'
import { Brand } from './Brand'
import { ThemeToggle } from './Appearance'
import { ExtensionsButton } from './Extensions'
import { Library } from './Library'
import { Monitor } from './Monitor'
import { Sidebar } from './Sidebar'
import { TimelineEditor } from './Timeline'
import { useDragHandle } from './useDragHandle'
import { cloud } from './cloud-mode'

const panes = [
  ['timeline', 'Timeline', Clapperboard],
  ['library', 'Library', LibraryIcon],
  ['inspector', 'Inspector', SlidersHorizontal],
  ['assistant', 'Assistant', Sparkles],
] as const

function PreviewHandle({ hidden, change }: { hidden: boolean; change: (hidden: boolean) => void }) {
  const handle = useDragHandle(
    (button) => button.parentElement!,
    () => change(!hidden),
    (delta) => change(delta < 0),
  )
  return (
    <button
      type="button"
      className="phone-resize"
      aria-label={hidden ? 'Show preview' : 'Hide preview'}
      aria-controls="monitor"
      aria-expanded={!hidden}
      {...handle}
      onKeyDown={(event) => {
        // Keep Space and arrows local instead of triggering playback or scrubbing.
        if (event.key === ' ') event.stopPropagation()
        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
        event.stopPropagation()
        event.preventDefault()
        change(event.key === 'ArrowUp' || event.key === 'ArrowLeft')
      }}
    >
      <ChevronDown size={15} aria-hidden />
    </button>
  )
}

export function PhoneEditor({
  brief,
  revealedPreview,
}: {
  brief?: ReactNode
  revealedPreview?: string
}) {
  const { project, open, run, canUndo, canRedo, progress, panel, setPanel, setPlaying, timelineTab } =
    useEditor()
  const shell = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    if (revealedPreview) setExpanded(false)
  }, [revealedPreview])
  function expandPane(value: boolean) {
    if (value) setPlaying(false)
    setExpanded(value)
  }

  // Confirm a downloaded interface only after the project and editor have mounted.
  useEffect(() => {
    if (cloud || !('CutlineAndroid' in window)) return
    const frame = requestAnimationFrame(() => {
      void import('./phone').then(({ native }) => native('webReady')).catch(() => {})
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  // Android can resize either viewport for the IME. Keep the active pane and
  // composer together without unmounting the player or losing the draft.
  useEffect(() => {
    const node = shell.current!
    const viewport = window.visualViewport
    let width = innerWidth
    let height = innerHeight
    function resize() {
      const visible = Math.round(viewport?.height ?? innerHeight)
      const input = document.activeElement
      const enteringText =
        input instanceof HTMLTextAreaElement ||
        (input instanceof HTMLInputElement && ['text', 'number', 'search'].includes(input.type))
      if (width !== innerWidth) {
        width = innerWidth
        height = innerHeight
      }
      height = enteringText ? Math.max(height, visible) : visible
      node.classList.toggle(
        'typing',
        enteringText && height - visible > 100 && !input?.closest('dialog'),
      )
      node.style.maxHeight = visible + 'px'
    }
    resize()
    window.addEventListener('resize', resize)
    viewport?.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      viewport?.removeEventListener('resize', resize)
    }
  }, [])

  return (
    <div className="phone-shell" ref={shell}>
      <header className="phone-header" data-paired={!cloud || undefined}>
        <button
          className="phone-project"
          onClick={() => open('projects')}
          aria-label={'Projects · ' + project.name}
        >
          <Brand size={28} />
          <span>{project.name}</span>
          <ChevronDown size={15} />
        </button>
        <IconButton label="Undo" disabled={!canUndo || !!progress} onClick={() => run('undo')}>
          <Undo2 />
        </IconButton>
        <IconButton label="Redo" disabled={!canRedo || !!progress} onClick={() => run('redo')}>
          <Redo2 />
        </IconButton>
        <ThemeToggle />
        {!cloud && <ExtensionsButton />}
        <IconButton
          label={cloud ? 'Settings' : 'Settings · Connected to desktop'}
          onClick={() => open('settings')}
        >
          <Settings2 />
          {!cloud && <i className="connection-light" />}
        </IconButton>
        <button
          className="primary"
          aria-label="Export"
          disabled={timelineTab === 'agent'}
          onClick={() => open('export')}
        >
          <Upload />
          <span>Export</span>
        </button>
      </header>
      <main className="phone-workspace" data-panel={panel} data-expanded={expanded}>
        <Monitor />
        <PreviewHandle hidden={expanded} change={expandPane} />
        <TimelineEditor />
        <Library />
        <Sidebar />
      </main>
      {brief}
      <nav className="phone-nav" aria-label="Editor">
        {panes.map(([key, label, Icon]) => (
          <button
            key={key}
            aria-current={panel === key ? 'page' : undefined}
            onClick={() => setPanel(key)}
          >
            <Icon />
            {label}
          </button>
        ))}
      </nav>
    </div>
  )
}
