import type { Clip, Media, Project } from '../model'
import { epsilon, segments } from './timing'
import { validateTimeline } from './validation'

function mediaUrl(path: string) {
  const normalized = path.replaceAll('\\', '/')
  const parts = normalized
    .split('/')
    .map((part, i) => (!i && /^[a-zA-Z]:$/.test(part) ? part : encodeURIComponent(part)))
  const prefix = normalized.startsWith('//')
    ? 'file:'
    : normalized.startsWith('/')
      ? 'file://'
      : 'file:///'
  return prefix + parts.join('/')
}

function reference(c: Clip, asset?: Media) {
  if (!asset) {
    return {
      OTIO_SCHEMA: 'GeneratorReference.1',
      name: 'Title',
      generator_kind: 'Title',
      parameters: { text: c.text, color: c.color, fontSize: c.fontSize, position: c.position },
    }
  }
  return {
    OTIO_SCHEMA: 'ExternalReference.1',
    name: asset.name,
    target_url: mediaUrl(asset.path),
    available_range: asset.duration ? range(0, asset.duration, asset.fps || 48000) : null,
  }
}

function range(start: number, duration: number, rate: number) {
  const time = (seconds: number) => ({ OTIO_SCHEMA: 'RationalTime.1', rate, value: seconds * rate })
  return { OTIO_SCHEMA: 'TimeRange.1', start_time: time(start), duration: time(duration) }
}

/** OTIO places clips consecutively. Materialize gaps, linked production audio
 * and constant-rate spans. App-specific styling travels as namespaced metadata. */
export function toOtio(project: Project) {
  const errors = validateTimeline(project)
  if (errors.length) throw new Error(errors.join('\n'))
  const { width, height, fps, clips } = project.timeline
  const assets = new Map(project.media.map((m) => [m.id, m]))
  const ordered = [...clips].sort((a, b) => a.start - b.start)
  const video = ordered.filter((c) => c.track === 'video')
  const locationAudio = video.filter((c) => c.mediaId && assets.get(c.mediaId)?.hasAudio && c.volume)

  function track(name: string, kind: 'Video' | 'Audio', items: Clip[]) {
    const children = []
    let cursor = 0
    for (const c of items) {
      const asset = c.mediaId ? assets.get(c.mediaId) : undefined
      if (c.start - cursor > epsilon) {
        children.push({ OTIO_SCHEMA: 'Gap.1', source_range: range(0, c.start - cursor, fps) })
      }
      for (const part of segments(c)) {
        children.push({
          OTIO_SCHEMA: 'Clip.2',
          name: asset?.name ?? c.text,
          source_range: range(part.sourceIn, part.duration, fps),
          media_references: { DEFAULT_MEDIA: reference(c, asset) },
          active_media_reference_key: 'DEFAULT_MEDIA',
          effects:
            part.speed === 1
              ? []
              : [
                  {
                    OTIO_SCHEMA: 'LinearTimeWarp.1',
                    effect_name: 'LinearTimeWarp',
                    time_scalar: part.speed,
                  },
                ],
          metadata: {
            cutline: {
              clipId: c.id,
              offset: part.time,
              volume: c.volume,
              effect: c.effect,
              grade: c.grade,
              transition: c.transition,
              keyframes: c.keyframes,
              envelope: c.envelope,
              scene: c.scene && {
                ...c.scene,
                layers: c.scene.layers.map((layer) => ({
                  ...layer,
                  source: layer.mediaId && mediaUrl(assets.get(layer.mediaId)!.path),
                })),
              },
            },
          },
        })
      }
      cursor = c.start + c.duration
    }
    return { OTIO_SCHEMA: 'Track.1', name, kind, children }
  }

  const tracks = [
    track(
      'Soundtrack',
      'Audio',
      ordered.filter((c) => c.track === 'audio'),
    ),
    track('Camera audio', 'Audio', locationAudio),
    track('Video', 'Video', video),
    track(
      'Titles',
      'Video',
      ordered.filter((c) => c.track === 'title'),
    ),
  ].filter((t) => t.children.length)
  return {
    OTIO_SCHEMA: 'Timeline.1',
    name: project.name,
    metadata: { cutline: { width, height, fps } },
    tracks: { OTIO_SCHEMA: 'Stack.1', name: 'tracks', children: tracks },
  }
}
