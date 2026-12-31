import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MediaLinkDialog } from './MediaLinkDialog'
import { BriefDialog } from './BriefDialog'
import { HostApprovalDialog } from './HostAccess'
import { DesktopAccount } from './DesktopAccount'
import { Brand, Wordmark } from './Brand'
import { timelineFor, type EditorView, type TimelineTab } from '../shared/bridge'
import { driver } from 'driver.js'
import 'driver.js/dist/driver.css'
import '@fontsource-variable/inter/index.css'
import {
  ChevronDown,
  CircleHelp,
  Cloud,
  History,
  LoaderCircle,
  Minus,
  Redo2,
  Settings2,
  Square,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import type { Progress, Provider, Workspace } from '../shared/bridge'
import {
  activeVideoAt,
  clipMediaIds,
  durationOf,
  trackIdOf,
  tracksOf,
  type Clip,
  type Timeline,
} from '../shared/model'
import { EditorContext, IconButton, invoke, mobile, type Dialog, type Panel, useEditor } from './editor'
import { Library } from './Library'
import { Monitor } from './Monitor'
import { TimelineEditor } from './Timeline'
import { Sidebar } from './Sidebar'
import { useCodexConnection } from './CodexConnection'
import { requestNotifications, showStatus } from './notifications'
import { progressLabel } from './chatActivity'
import { Dialogs } from './Dialogs'
import { PhoneEditor } from './PhoneEditor'
import { UpdateNotice } from './Updates'
import { cloud, localDesktop } from './cloud-mode'
import { ThemeToggle } from './Appearance'
import { ExtensionsButton } from './Extensions'
import { initializeTheme } from './theme'
import './style.css'
import './mobile.css'
import './theme-light.css'

initializeTheme()

function Header({ onAccountOpen }: { onAccountOpen: (open: boolean) => void }) {
  const { project, open, run, canRedo, canUndo, progress, timelineTab } = useEditor()
  return (
    <header className="titlebar">
      <div className="wordmark">
        <Wordmark />
      </div>
      <i className="divider" />
      <button className="project-name" id="projects" onClick={() => open('projects')} title="Projects">
        <span>{project.name}</span>
        <ChevronDown size={14} />
      </button>
      {cloud ? (
        <button
          className="saved"
          onClick={() => open({ settings: 'workspace' })}
          title="Account, storage and sign out"
        >
          <Cloud size={14} /> Synced projects
        </button>
      ) : (
        !localDesktop && <DesktopAccount onOpen={onAccountOpen} />
      )}
      <div className="spacer" />
      {!cloud && <UpdateNotice />}
      <IconButton label="Undo (Ctrl+Z)" disabled={!canUndo || !!progress} onClick={() => run('undo')}>
        <Undo2 />
      </IconButton>
      <IconButton
        label="Redo (Ctrl+Shift+Z)"
        disabled={!canRedo || !!progress}
        onClick={() => run('redo')}
      >
        <Redo2 />
      </IconButton>
      <IconButton label="Checkpoints" disabled={timelineTab === 'agent'} onClick={() => open('history')}>
        <History />
      </IconButton>
      <i className="divider" />
      <IconButton
        label={cloud || mobile ? 'Keyboard shortcuts and tour' : 'Help'}
        onClick={() => open('help')}
      >
        <CircleHelp />
      </IconButton>
      <ThemeToggle />
      {!cloud && <ExtensionsButton />}
      <IconButton label="Settings" onClick={() => open('settings')}>
        <Settings2 />
      </IconButton>
      <button
        id="export"
        className="primary"
        disabled={timelineTab === 'agent'}
        onClick={() => open('export')}
      >
        <Upload /> Export
      </button>
      {!cloud && (
        <div className="windows">
          {(['minimize', 'maximize', 'close'] as const).map((action, i) => (
            <button key={action} aria-label={action} onClick={() => window.widixo.window(action)}>
              {[<Minus />, <Square />, <X />][i]}
            </button>
          ))}
        </div>
      )}
    </header>
  )
}

function describeError(e: unknown) {
  return String(e)
    .replace(/^.*?Error invoking remote method '[^']+': /, '')
    .replace(/^Error: /, '')
    .slice(0, 450)
}

function sourcesAvailable(timeline: Timeline, unavailable: string[]) {
  if (!unavailable.length) return true
  const missing = new Set(unavailable)
  return !timeline.clips.some((c) => clipMediaIds(c).some((id) => missing.has(id)))
}

function App() {
  const [state, setState] = useState<Workspace>()
  const [provider, setProvider] = useState<Provider>({
    connected: false,
    label: cloud ? 'Checking provider…' : 'Checking Codex CLI…',
    models: [],
  })
  const [progress, setProgress] = useState<Progress | null>(null)
  const [modelWarningSeen, setModelWarningSeen] = useState(false)
  const [partial, setPartial] = useState('')
  const [toast, setToast] = useState('')
  const [dialog, open] = useState<Dialog>()
  const [accountOpen, setAccountOpen] = useState(!mobile && !cloud && !localDesktop)
  const [chosen, choose] = useState<TimelineTab>('timeline')
  const [revealedPreview, revealPreview] = useState<string>()
  const [projectTime, setProjectTime] = useState(0)
  const [agentTime, setAgentTime] = useState(0)
  const [seekRevision, requestSeek] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [selected, setSelected] = useState<string>()
  const [mediaSelection, setMediaSelection] = useState<string[]>([])
  const [view, showView] = useState<EditorView>()
  const [panel, showPanel] = useState<Panel>(mobile ? 'timeline' : 'assistant')
  const [drop, setDrop] = useState(false)
  const didTour = useRef(false)
  const timer = useRef<number>(0)
  const timelineTab = state?.agent || state?.story ? chosen : 'timeline'
  const watching = timelineTab === 'agent'
  const previewProject = useMemo(() => {
    if (!state) return
    const timeline = timelineFor(state, timelineTab) ?? state.project.timeline
    return timeline === state.project.timeline ? state.project : { ...state.project, timeline }
  }, [state, timelineTab])
  const total = previewProject ? durationOf(previewProject.timeline) : 0
  const playable = useMemo(() => {
    if (!total || !state || !previewProject) return false
    return sourcesAvailable(previewProject.timeline, state.missing)
  }, [total, previewProject, state])
  const time = watching ? agentTime : projectTime
  const seekTo = watching ? setAgentTime : setProjectTime
  const clip = watching ? undefined : previewProject?.timeline.clips.find((c) => c.id === selected)
  function switchTimeline(tab: TimelineTab) {
    if (tab === timelineTab) return
    setPlaying(false)
    requestSeek((revision) => revision + 1)
    choose(tab)
    if (tab === 'agent' && panel === 'inspector') showPanel(mobile ? 'timeline' : 'assistant')
  }
  function setPanel(next: Panel) {
    if (next === 'inspector') switchTimeline('timeline')
    showPanel(next)
  }
  function notify(text: string) {
    if (typeof text !== 'string' || !text.trim()) return
    setToast(text)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), mobile && text.length < 70 ? 3000 : 6000)
  }
  async function run(tool: string, args?: Record<string, unknown>) {
    try {
      if (tool === 'assist' || tool === 'suggest_direction') requestNotifications()
      const result = await invoke(tool, args)
      if (tool === 'insert_clip' || tool === 'append_clips') switchTimeline('timeline')
      return result === undefined ? true : result
    } catch (e) {
      notify(describeError(e))
      return undefined
    }
  }
  const codex = useCodexConnection(run)
  function select(c?: Clip, inspect = true) {
    setSelected(c?.id)
    if (inspect) setPanel(c ? 'inspector' : mobile ? 'timeline' : 'assistant')
  }
  function seek(t: number) {
    requestSeek((revision) => revision + 1)
    seekTo(Math.min(total, Math.max(0, t)))
  }
  function play() {
    if (!playable) return
    if (!playing && time >= total - 0.005) seekTo(0)
    setPlaying(!playing)
  }
  function tour() {
    open(undefined)
    didTour.current = true
    const guide = driver({
      showProgress: true,
      allowClose: true,
      stagePadding: 5,
      stageRadius: 9,
      disableActiveInteraction: true,
      popoverClass: 'cutline-tour',
      nextBtnText: 'Next',
      prevBtnText: 'Back',
      doneBtnText: 'Finish',
      progressText: '{{current}} / {{total}}',
      onPopoverRender(popover) {
        const skip = document.createElement('button')
        skip.textContent = 'Skip tour'
        skip.onclick = () => guide.destroy()
        popover.footerButtons.prepend(skip)
      },
      onDestroyed: () => {
        void run('tour_done')
      },
      steps: [
        {
          element: '#projects',
          popover: {
            title: 'Welcome to Widixo',
            description: cloud
              ? 'Create or switch projects here. Sign in with the same account to return to your workspace.'
              : 'Explore this editable sample, or start a blank project here. Changes save on this computer.',
          },
        },
        {
          element: '#library',
          popover: {
            title: 'Bring in your footage',
            description:
              'Select media in order to add it to your timeline or share it with Assistant. Creative templates guide a fresh rough cut.',
          },
        },
        {
          element: '#timeline',
          popover: {
            title: 'Shape the cut',
            description:
              'Drag a clip or trim its edges. Select it to adjust timing, sound and effects. Press Space to play.',
          },
        },
        {
          element: '#sidebar',
          popover: {
            title: cloud || provider.apiId ? 'Ask Assistant' : 'Edit with Codex',
            description:
              cloud || provider.apiId
                ? 'Assistant shares project context with your API provider. You control video analysis, audio analysis and original file uploads in Settings.'
                : 'Describe your story. Sending a request shares project context and sampled frames with the linked provider. You can undo every timeline edit.',
          },
        },
        {
          element: '#export',
          popover: {
            title: 'Keep a version',
            description:
              'Use History to save a checkpoint. Export a movie or an OpenTimelineIO file when you’re ready.',
          },
        },
      ],
    })
    guide.drive()
  }

  useEffect(() => {
    const off = window.widixo.listen((event) => {
      switch (event.type) {
        case 'assistant_status':
          void showStatus(event.value)
          break
        case 'extensions_changed':
          window.dispatchEvent(new Event('extensions-changed'))
          break
        case 'view':
          showView(event.value)
          break
        case 'state':
          setState(event.value)
          break
        case 'progress':
          setProgress(event.value && { ...event.value, label: progressLabel(event.value.label) })
          break
        case 'delta':
          setPartial(event.value)
          break
        case 'provider':
          setProvider(event.value)
          break
      }
    })
    void invoke('state')
      .then(setState)
      .catch((e) => notify(describeError(e)))
    void run('provider')
    return off
  }, [])
  useEffect(() => {
    if (!mobile && !accountOpen && state && !state.settings.tourDone && !didTour.current) {
      const timer = setTimeout(tour, 850)
      return () => clearTimeout(timer)
    }
  }, [state?.settings.tourDone, accountOpen])
  useEffect(() => {
    if (mobile) open(undefined)
    setMediaSelection([])
    select()
    choose('timeline')
    setProjectTime(0)
    setAgentTime(0)
    setPlaying(false)
  }, [state?.project.id])
  useEffect(() => {
    // Reveal the first playable change once. A later tab choice belongs to the user.
    const id = state?.agent?.previewId
    if (!state || !id || id === revealedPreview) return
    const cut = timelineFor(state, 'agent')
    if (!cut || !durationOf(cut) || !sourcesAvailable(cut, state.missing)) return
    revealPreview(id)
    switchTimeline('agent')
    if (mobile) showPanel('timeline')
  }, [state, revealedPreview])
  const previousTarget = useRef(state?.agent?.target)
  useLayoutEffect(() => {
    // Direct edits already live in project history when a turn ends. A
    // storyboard stays independently previewable until applied or discarded.
    const finishedDirectEdit = previousTarget.current === 'project' && !state?.agent
    previousTarget.current = state?.agent?.target
    if (finishedDirectEdit || (!state?.agent && !state?.story)) {
      if (chosen === 'agent') {
        if (finishedDirectEdit) setProjectTime(agentTime)
        setPlaying(false)
        choose('timeline')
      }
      setAgentTime(0)
    }
  }, [state?.agent?.target, !!state?.story])
  useEffect(() => {
    if (!view || !state || view.projectId !== state.project.id) return
    setPlaying(false)
    if (view.mediaIds) setMediaSelection(view.mediaIds)
    if (view.clipId) setSelected(view.clipId)
    if (view.time !== undefined) seek(view.time)
    if (view.panel)
      setPanel(
        !mobile && (view.panel === 'library' || view.panel === 'timeline') ? 'assistant' : view.panel,
      )
    if (view.dialog) open(view.dialog)
    showView(undefined)
  }, [view, state?.project.id])
  useEffect(() => {
    if (!state) return
    setMediaSelection((ids) => {
      if (!ids.length) return ids
      const available = new Set(state.project.media.map((m) => m.id))
      for (const id of state.missing) available.delete(id)
      return ids.every((id) => available.has(id)) ? ids : ids.filter((id) => available.has(id))
    })
  }, [state?.project.media, state?.missing])
  useEffect(() => {
    if (time > total) seekTo(total)
    if (!playable) setPlaying(false)
    if (!watching && !clip && selected) select(undefined, !mobile || panel === 'inspector')
  }, [total, clip, watching, playable])
  useEffect(() => {
    if (dialog || progress) setPlaying(false)
  }, [dialog, !!progress])
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      // Android Back sends a synthetic key. A brief can be above another dialog.
      if (e.key === 'Escape' && e.target === window) {
        const top =
          document.querySelector('.brief-dialog[open]') ?? document.querySelector('dialog[open]')
        top?.dispatchEvent(new Event('cancel', { cancelable: true }))
        return
      }
      // Android dispatches Back directly on window. The expanded player
      // handles it independently, so leave the timeline selection intact.
      if (mobile && e.target === window) return
      if (
        dialog ||
        document.body.classList.contains('driver-active') ||
        (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable]')) ||
        !previewProject
      )
        return
      const key = e.key.toLowerCase()
      const cmd = e.ctrlKey || e.metaKey
      const fps = previewProject.timeline.fps
      if (key === ' ') play()
      else if (key === 'arrowleft' || key === 'arrowright') {
        setPlaying(false)
        seek(time + (key === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / fps))
      } else if (key === 'home') seek(0)
      else if (key === 'end') seek(total)
      else if (key === 'escape') select()
      else if (watching || state?.agent) return
      else if (cmd && key === 'z') void run(e.shiftKey ? 'redo' : 'undo')
      else if (cmd && key === 'y') void run('redo')
      else if (cmd && key === 'i') void run('import')
      else if (cmd && key === 'n') open('new')
      else if (cmd && key === 'e') open('export')
      else if (key === 'delete' || key === 'backspace') {
        if (clip && !tracksOf(previewProject.timeline).some((t) => t.id === trackIdOf(clip) && t.locked))
          void run('remove_clip', { clipId: clip.id, ripple: e.shiftKey })
      } else if ((key === 's' && !cmd) || (key === 'b' && cmd)) {
        const target = clip ?? activeVideoAt(previewProject.timeline, time)
        if (
          target &&
          target.start < time &&
          time < target.start + target.duration &&
          !tracksOf(previewProject.timeline).some((t) => t.id === trackIdOf(target) && t.locked)
        )
          void run('split_clip', { clipId: target.id, time })
      } else if (!mobile && key === '?') open('help')
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })
  if (!state || !previewProject)
    return (
      <div className="boot">
        <Brand size={46} />
        {toast || 'Opening Widixo'}
        {!cloud && mobile && (
          <button className="btn" onClick={() => run('disconnect')}>
            Disconnect
          </button>
        )}
      </div>
    )
  // Keep the pending answers mounted while users open media and settings dialogs.
  const brief = progress?.mediaLink ? (
    <MediaLinkDialog key={progress.mediaLink.id} {...progress.mediaLink} />
  ) : (
    progress?.brief && <BriefDialog key={progress.brief.id} brief={progress.brief} />
  )
  const showBar = progress?.kind === 'export' || progress?.fraction != null
  const status = (
    <>
      {progress &&
        !brief &&
        (showBar || panel !== 'assistant' || dialog) &&
        (!state.agent || dialog || (mobile && panel !== 'timeline')) && (
          <div className="job">
            <LoaderCircle className="spin" />
            <span title={progress.label}>{progress.label}</span>
            {showBar && <progress aria-label={progress.label} value={progress.fraction} />}
            {progress.kind === 'export' && progress.fraction != null && (
              <b>{Math.round(progress.fraction * 100)}%</b>
            )}
            <button onClick={() => run('cancel')}>Stop</button>
          </div>
        )}
      {toast && (
        <button className="toast" title="Dismiss notification" onClick={() => setToast('')}>
          {toast}
          <X />
        </button>
      )}
    </>
  )
  return (
    <EditorContext.Provider
      value={{
        ...state,
        previewProject,
        timelineTab,
        switchTimeline,
        playable,
        canUndo: state.canUndo && !watching,
        canRedo: state.canRedo && !watching,
        run,
        notify,
        open,
        time,
        seek,
        seekRevision,
        reportTime: seekTo,
        playing,
        setPlaying,
        play,
        select,
        mediaSelection,
        setMediaSelection,
        clip,
        panel,
        setPanel,
        provider,
        codex,
        modelWarningSeen,
        setModelWarningSeen,
        progress,
        partial,
        tour,
      }}
    >
      <div
        className={mobile ? 'app phone-editor' : 'app'}
        onDragOver={(e) => {
          e.preventDefault()
          if (!mobile && e.dataTransfer.types.includes('Files')) setDrop(true)
        }}
        onDragLeave={(e) => {
          if (!e.relatedTarget) setDrop(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setDrop(false)
          if (!mobile && e.dataTransfer.files.length)
            window.widixo.drop(Array.from(e.dataTransfer.files)).catch((e) => notify(describeError(e)))
        }}
      >
        {mobile ? (
          <PhoneEditor key={state.project.id} brief={brief} revealedPreview={revealedPreview} />
        ) : (
          <>
            <Header onAccountOpen={setAccountOpen} />
            <main>
              <div className="workspace" key={state.project.id}>
                <Library />
                <Monitor />
                <TimelineEditor />
              </div>
              <Sidebar />
            </main>
            {brief}
          </>
        )}
        {dialog ? (
          <Dialogs key={typeof dialog === 'string' ? dialog : Object.keys(dialog)[0]} dialog={dialog}>
            {status}
          </Dialogs>
        ) : (
          status
        )}
        {(cloud || !mobile) && <HostApprovalDialog />}
        {drop && (
          <div className="drop-overlay">{cloud ? 'Drop to import locally' : 'Drop to import'}</div>
        )}
      </div>
    </EditorContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
