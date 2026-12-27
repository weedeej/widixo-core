export { titleLayout } from './title-layout'

/** All times are seconds. Clip.start is absolute, keyframe/ramp times are clip-local. */
export interface Music {
  bpm: number
  beats: number[]
  downbeats: number[]
  /** Beats per bar when measured accents support a single grouping. */
  meter?: number
  /** Absent on legacy grids that assumed four beats per bar. */
  analysis?: 'recording' | 'composer'
  transients?: number[]
  /** Energy and bands use uniform time bins spanning the source. */
  energy: number[]
  bands?: { bass: number; mid: number; high: number }[]
  sections: { start: number; end: number; label: string }[]
  confidence: number
}

export function currentMusic(media: Media): Music | undefined {
  const grid = media.music
  if (grid?.analysis) return grid
  // Older generated scores carry the composer's signature in their context.
  // A regular pulse alone cannot distinguish them from measured recordings.
  if (
    grid &&
    media.context?.startsWith('Widixo instrumental · ') &&
    grid.confidence === 1 &&
    grid.beats.every((time, i) => time === (i * 60) / grid.bpm) &&
    grid.beats.length === Math.ceil((media.duration * grid.bpm) / 60)
  )
    return { ...grid, analysis: 'composer', meter: 4 }
}

export interface Media {
  id: string
  name: string
  path: string
  kind: 'video' | 'audio' | 'image'
  /** Still images have duration 0 and may be held indefinitely. */
  duration: number
  width: number
  height: number
  fps: number
  hasAudio: boolean
  poster?: string
  requiredLibraries?: import('./extensions').LibraryRequirement[]
  waveform?: number[]
  context?: string
  music?: Music
  scenes?: number[]
  motion?: { time: number; score: number }[]
  transcript?: { start: number; end: number; text: string }[]
}

export interface SceneLayer {
  id: string
  kind: 'media' | 'text' | 'graphic'
  mediaId?: string
  sourceIn?: number
  text?: string
  graphic?: 'heart' | 'star' | 'tape' | 'circle' | 'line'
  color?: string
  fontSize?: number
  /** Seconds relative to the start of the scene. */
  start: number
  duration: number
  /** Center and size as fractions of the canvas. */
  x: number
  y: number
  width: number
  height: number
  rotation?: number
  opacity?: number
  fit?: 'cover' | 'contain'
  motion?: 'none' | 'fade' | 'rise' | 'pop' | 'slide' | 'zoom' | 'write'
  frame?: 'none' | 'paper' | 'instant'
  /** Elapsed animation time before a left trim. */
  offset?: number
  /** Automatic layout slot retained when a trim removes another panel. */
  panel?: number
}

export interface Scene {
  layout: 'full' | 'split' | 'triptych' | 'prints' | 'canvas'
  background?: string
  layers: SceneLayer[]
  panels?: number
}

export type Track = 'video' | 'audio' | 'title'
export interface TimelineTrack {
  id: string
  type: Track
  name: string
  muted?: boolean
  hidden?: boolean
  locked?: boolean
}

export interface Clip {
  id: string
  track: Track
  /** An omitted ID refers to the original track of this type. */
  trackId?: string
  mediaId?: string
  start: number
  duration: number
  sourceIn: number
  speed: number
  volume: number
  /** Piecewise constant rates from each time until the next point. */
  ramp?: { time: number; speed: number }[]
  transition?: { type: 'fade' | 'white'; duration: number }
  effect?: 'mono' | 'blur' | 'sharpen' | 'vignette'
  grade?: { brightness: number; contrast: number; saturation: number }
  keyframes?: { time: number; zoom: number }[]
  text?: string
  fontSize?: number
  color?: string
  /** Automatic title line-box top as a fraction of canvas height. Absent on manual and legacy clips. */
  autoTitle?: number
  position?: 'top' | 'center' | 'bottom'
  decision?: { role: string; reason: string; locked?: boolean }
  envelope?: { time: number; gain: number }[]
  scene?: Scene
}
export interface Timeline {
  width: number
  height: number
  fps: number
  /** Top to bottom. Original timelines have implicit title, video and audio rows. */
  tracks?: TimelineTrack[]
  beatTrackId?: string
  clips: Clip[]
  renderer?: 'quick' | 'production'
  direction?: import('./direction').Direction
  requiredLibraries?: import('./extensions').LibraryRequirement[]
}
export interface Project {
  id: string
  name: string
  media: Media[]
  timeline: Timeline
}

export function durationOf(timeline: Timeline) {
  return timeline.clips.reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0)
}

export const trackNames = { title: 'Titles', video: 'Video', audio: 'Audio' }

export function tracksOf(timeline: Timeline): TimelineTrack[] {
  return (
    timeline.tracks ??
    (['title', 'video', 'audio'] as const).map((type) => ({
      id: type,
      type,
      name: trackNames[type],
    }))
  )
}

export function trackIdOf(clip: Clip): string {
  return clip.trackId ?? clip.track
}

/** Preserve empty tracks for undo, placement and saved settings, but only show the originals. */
export function visibleTracks(timeline: Timeline): TimelineTrack[] {
  const used = new Set(timeline.clips.map(trackIdOf))
  return tracksOf(timeline).filter((t) => t.id === t.type || used.has(t.id))
}

export function activeVideoAt(timeline: Timeline, time: number): Clip | undefined {
  const active = new Map<string, Clip>()
  for (const c of timeline.clips) {
    if (c.track === 'video' && c.start <= time && time < c.start + c.duration)
      active.set(trackIdOf(c), c)
  }
  for (const t of tracksOf(timeline)) {
    if (!t.hidden && active.has(t.id)) return active.get(t.id)
  }
}

/** Include silent overlays when protecting, relinking or caching source files. */
export function clipMediaIds(clip: Clip): string[] {
  const ids = clip.mediaId ? [clip.mediaId] : []
  for (const layer of clip.scene?.layers ?? []) {
    if (layer.mediaId) ids.push(layer.mediaId)
  }
  return ids
}

export interface Command {
  tool: string
  args: Record<string, unknown>
}
