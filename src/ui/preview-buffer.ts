import { epsilon } from '../shared/edit/timing'

export interface Preview {
  file: string
  start: number
  length: number
}

export function covers(preview: Preview, time: number, total: number) {
  const end = preview.start + preview.length
  return time >= preview.start - epsilon && (time < end - epsilon || end >= total - epsilon)
}

// The host decides how much it can prepare at once. A reviewed movie may
// cover the entire timeline. Seek directly to uncached positions and keep
// the next request stable when playback catches up with a pending render.
export function previewBuffer(files: Preview[], time: number, total: number) {
  const current = files.find((file) => covers(file, time, total))
  if (!current) return { current, request: time }
  const end = current.start + current.length
  const next = end < total - epsilon ? files.find((file) => covers(file, end, total)) : undefined
  return { current, request: next || end >= total - epsilon ? undefined : end }
}
