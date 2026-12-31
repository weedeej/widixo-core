import { createContext, useContext, type ReactNode } from 'react'
import type { Progress, Provider, TimelineTab, Workspace } from '../shared/bridge'
import type { Clip, Media, Project } from '../shared/model'
import type { useCodexConnection } from './CodexConnection'

export type Dialog =
  | 'projects'
  | 'new'
  | 'rename'
  | 'settings'
  | { settings: import('./settings-search').SettingsCategory }
  | 'inference'
  | 'composer-model'
  | 'export'
  | 'history'
  | 'checkpoint'
  | 'discover'
  | 'youtube'
  | 'story'
  | { creative: import('../shared/direction').CreativeTemplate | undefined }
  | 'title'
  | 'add-track'
  | 'sync'
  | 'canvas'
  | 'help'
  | 'clear'
  | 'remove'
  | { compose: (mediaId: string) => void }
  | { importUrl: (mediaId: string) => void }
  | { track: string }
  | { source: Media }
  | { preview: string }
export type Panel = 'assistant' | 'inspector' | 'timeline' | 'library'
interface Editor extends Workspace {
  previewProject: Project
  timelineTab: TimelineTab
  switchTimeline: (tab: TimelineTab) => void
  playable: boolean
  run: (tool: string, args?: Record<string, unknown>) => Promise<any>
  notify: (message: string) => void
  open: (dialog?: Dialog) => void
  time: number
  seek: (time: number) => void
  seekRevision: number
  reportTime: (time: number) => void
  play: () => void
  playing: boolean
  setPlaying: (playing: boolean) => void
  select: (clip?: Clip, inspect?: boolean) => void
  mediaSelection: string[]
  setMediaSelection: (ids: string[]) => void
  clip?: Clip
  panel: Panel
  setPanel: (p: Panel) => void
  provider: Provider
  codex: ReturnType<typeof useCodexConnection>
  modelWarningSeen: boolean
  setModelWarningSeen: (seen: boolean) => void
  progress: Progress | null
  partial: string
  tour: () => void
}
export const EditorContext = createContext<Editor>(null!)
export const useEditor = () => useContext(EditorContext)
export const invoke = window.widixo.invoke
export const mobile = !!window.widixo.mobile

export function IconButton({
  label,
  children,
  active,
  disabled,
  onClick,
}: {
  label: string
  children: ReactNode
  active?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={'icon' + (active ? ' active' : '')}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
export const clock = (seconds: number) => {
  const s = Math.floor(seconds)
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}
export const stamp = (seconds: number, fps = 30) =>
  clock(seconds).padStart(5, '0') +
  ':' +
  String(Math.floor((seconds % 1) * fps + 0.0001)).padStart(2, '0')
export const format = (w: number, h: number) => {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
  const d = gcd(w, h)
  return w / d + ':' + h / d
}
export function Waveform({
  samples,
  from = 0,
  to = 1,
}: {
  samples?: number[]
  from?: number
  to?: number
}) {
  const values = (samples ?? []).slice(
    Math.floor(from * (samples?.length ?? 0)),
    Math.ceil(to * (samples?.length ?? 0)),
  )
  return (
    <svg
      className="wave"
      preserveAspectRatio="none"
      viewBox={'0 0 ' + Math.max(1, values.length * 3) + ' 100'}
      aria-hidden
    >
      <path
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        d={values
          .map((v, i) => 'M' + (i * 3 + 1) + ',' + (50 - v * 47) + 'v' + Math.max(1, v * 94))
          .join(' ')}
      />
    </svg>
  )
}
