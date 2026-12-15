import { z } from 'zod'
import type { Clip, Project, Scene, SceneLayer } from '../model'
import { command, findClip } from './operation'
import { color, envelopeSchema, layerSchema, sceneSchema, time } from './validation'

const clipId = z.string().min(1)
const layerId = z.string().min(1)
const fields = layerSchema.omit({ id: true, offset: true, kind: true, panel: true }).partial()
const newLayer = fields.extend({ kind: layerSchema.shape.kind })

function mediaDuration(project: Project, mediaId: string | undefined, sourceIn = 0) {
  const source = project.media.find((m) => m.id === mediaId)
  if (!source || source.kind === 'audio') throw new Error('Choose an image or video for the layer')
  return source.kind === 'image' ? Infinity : source.duration - sourceIn
}

function makeLayer(p: Project, clip: Clip, layer: z.infer<typeof newLayer>): SceneLayer {
  const start = layer.start ?? 0
  const max = layer.kind === 'media' ? mediaDuration(p, layer.mediaId, layer.sourceIn) : Infinity
  const duration = layer.duration ?? Math.min(clip.duration - start, max)
  if (duration <= 0) throw new Error('Start the layer before the scene and source end')
  return {
    id: crypto.randomUUID(),
    x: 0.5,
    y: 0.5,
    width: layer.kind === 'graphic' ? 0.2 : layer.kind === 'text' ? 0.8 : 0.5,
    height: layer.kind === 'media' ? 0.6 : 0.2,
    ...layer,
    start,
    duration,
  }
}

function editScene(project: Project, id: string, update: (scene: Scene, clip: Clip) => void) {
  const clip = findClip(project, id, 'video')
  const scene: Scene = clip.scene ?? { layout: 'full', layers: [] }
  const arrangement = () =>
    [scene.layout, ...scene.layers.filter((l) => l.kind === 'media').map((l) => l.id)].join('|')
  const before = arrangement()
  update(scene, clip)
  if (scene.panels && before !== arrangement()) {
    delete scene.panels
    for (const layer of scene.layers) delete layer.panel
  }
  if (scene.layout === 'full' && !scene.layers.length) delete clip.scene
  else {
    clip.scene = scene
    project.timeline.renderer = 'production'
  }
}

function indexOf(scene: Scene, layerId: string) {
  const index = scene.layers.findIndex((layer) => layer.id === layerId)
  if (index < 0) throw new Error('Choose an existing scene layer')
  return index
}

export const sceneTools = {
  set_scene: command(
    { clipId, layout: sceneSchema.shape.layout.optional(), background: color.optional() },
    'Change a video scene. Canvas positions layers manually. Split, triptych and prints arrange media automatically.',
    (p, { clipId, ...changes }) => editScene(p, clipId, (scene) => Object.assign(scene, changes)),
  ),
  create_collage: command(
    {
      clipId,
      layout: z.enum(['split', 'triptych', 'prints']),
      mediaIds: z.array(z.string().min(1)).min(1).max(5),
      stagger: time.optional(),
    },
    'Replace media layers with 1, 2 or 1–5 extra sources respectively. The base clip comes first. Stagger is delay per layer in seconds.',
    (p, { clipId, layout, mediaIds, stagger = 0 }) =>
      editScene(p, clipId, (scene, clip) => {
        if (layout === 'triptych' && mediaIds.length !== 2)
          throw new Error('Choose two additional sources for a triptych')
        scene.layout = layout
        const media = mediaIds.map((mediaId, index) =>
          makeLayer(p, clip, {
            kind: 'media',
            mediaId,
            start: stagger * (index + 1),
            motion: stagger ? 'rise' : 'none',
            frame: layout === 'prints' ? 'instant' : 'none',
          }),
        )
        scene.layers = [...media, ...scene.layers.filter((layer) => layer.kind !== 'media')]
      }),
  ),
  add_layer: command(
    { clipId, layer: newLayer },
    'Add a silent visual, text or graphic over a video clip. Local seconds, center x/y and size in canvas fractions.',
    (p, { clipId, layer }) =>
      editScene(p, clipId, (scene, clip) => {
        scene.layers.push(makeLayer(p, clip, layer))
      }),
  ),
  update_layer: command(
    { clipId, layerId, changes: fields, order: z.int().nonnegative().optional() },
    'Edit a layer. Order from 0 (back) to last (front).',
    (p, { clipId, layerId, changes, order }) =>
      editScene(p, clipId, (scene) => {
        const index = indexOf(scene, layerId)
        const layer = scene.layers[index]
        if (changes.motion && layer.motion !== changes.motion) delete layer.offset
        Object.assign(layer, changes)
        if (order !== undefined) {
          if (order >= scene.layers.length) throw new Error('Choose an existing layer position')
          scene.layers.splice(index, 1)
          scene.layers.splice(order, 0, layer)
        }
      }),
  ),
  remove_layer: command(
    { clipId, layerId },
    'Remove a layer from a video scene.',
    (p, { clipId, layerId }) =>
      editScene(p, clipId, (scene) => {
        scene.layers.splice(indexOf(scene, layerId), 1)
        if (!scene.layers.some((layer) => layer.kind === 'media') && scene.layout !== 'canvas')
          scene.layout = 'full'
      }),
  ),
  set_audio_envelope: command(
    { clipId, points: envelopeSchema },
    'Replace gain multipliers at increasing clip-local seconds. Linear between points, held outside. Empty clears.',
    (p, { clipId, points }) => {
      const clip = findClip(p, clipId)
      if (points.length) {
        clip.envelope = points
        p.timeline.renderer = 'production'
      } else delete clip.envelope
    },
  ),
}
