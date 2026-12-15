import type { Media } from '../model'
export function contactTime(media: Media, time: number) {
  return Math.max(0, Math.min(time, media.duration - 1 / (media.fps || 24)))
}

export function inspectTimes(media: Media, times?: number[]) {
  if (media.kind === 'audio') throw new Error(`${media.name} has no video track.`)
  if (
    times &&
    (times.length > 6 || times.some((t) => !Number.isFinite(t) || t < 0 || t > media.duration))
  ) {
    throw new Error('Request up to six timestamps within the source duration.')
  }
  if (media.kind === 'image') return [0]
  const samples = times?.length
    ? times
    : [0.05, 0.22, 0.4, 0.58, 0.76, 0.94].map((t) => t * media.duration)
  return [...new Set(samples.map((t) => Math.floor(contactTime(media, t) * 1000) / 1000))]
}
