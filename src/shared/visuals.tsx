import type { CSSProperties, ReactNode } from 'react'
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from 'remotion'
import { titleLayout, type Clip, type Scene, type SceneLayer } from './model'

// Both runtimes supply a media decoder. Layout, animation and typography remain identical.
type Draw = (style: CSSProperties) => ReactNode
type Layer = SceneLayer & { panel: number; elapsed: number; aspect?: number }
type Shot = Pick<Scene, 'layout'> & { panels: number }
type Rect = { x: number; y: number; width: number; height: number }
export function panelBox(shot: Shot, index: number, width: number, height: number) {
  const prints = shot.layout === 'prints'
  const columns = prints
    ? Math.min(shot.panels, width > height ? 3 : 2)
    : width >= height
      ? shot.panels
      : 1
  const rows = Math.ceil(shot.panels / columns)
  const row = Math.floor(index / columns)
  const count = Math.min(columns, shot.panels - row * columns)
  const spacing = Math.min(width, height) * (prints ? 0.098 : 0.014)
  return {
    x: width * (0.5 + ((index % columns) - (count - 1) * 0.5) / columns),
    y: (height * (row + 0.5)) / rows,
    width: Math.max(1, width / columns - spacing),
    height: Math.max(1, height / rows - spacing),
  }
}

function center(box: Rect): CSSProperties {
  return {
    position: 'absolute',
    left: box.x - box.width / 2,
    top: box.y - box.height / 2,
    width: box.width,
    height: box.height,
  }
}
export function Photo({
  draw,
  box,
  aspect,
  fit,
  frame = 'none',
  rotation = 0,
}: {
  draw: Draw
  box: Rect
  aspect: number
  fit: 'cover' | 'contain'
  frame?: Layer['frame']
  rotation?: number
}) {
  const paper = frame !== 'none'
  const pad = paper ? Math.min(box.width, box.height) * 0.039 : 0
  const bottom = frame === 'instant' ? pad * 3.2 : pad
  const w = box.width - 2 * pad
  const h = box.height - pad - bottom
  // The base is a canvas-sized, frame-aligned proxy. Restore its original
  // aspect before fitting when displaying it in an automatic layout.
  const display = fit === 'contain' ? Math.min(w, h * aspect) : Math.max(w, h * aspect)
  const innerWidth = Math.min(w, display)
  const innerHeight = Math.min(h, display / aspect)
  const outer = { ...box, width: innerWidth + 2 * pad, height: innerHeight + pad + bottom }
  const style: CSSProperties = {
    position: 'absolute',
    width: display,
    height: display / aspect,
    left: (innerWidth - display) / 2,
    top: (innerHeight - display / aspect) / 2,
    objectFit: 'fill',
    maxHeight: 'none',
  }
  return (
    <div
      style={{
        ...center(outer),
        transform: 'rotate(' + rotation + 'deg)',
        background: paper ? '#fffdf4' : undefined,
        boxShadow: paper ? '0 ' + pad * 0.7 + 'px ' + pad * 1.5 + 'px #25190e50' : undefined,
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: pad,
          left: pad,
          width: innerWidth,
          height: innerHeight,
          overflow: 'hidden',
        }}
      >
        {draw(style)}
      </div>
    </div>
  )
}
function Graphic({ item }: { item: Layer }) {
  const color = item.color ?? '#ffd462'
  return (
    <svg width="100%" height="100%" viewBox="0 0 100 100" fill={color} preserveAspectRatio="none">
      {item.graphic === 'heart' && (
        <path d="M50 94C24 72 6 56 6 33C6 8 35 1 50 24C65 1 94 8 94 33C94 56 76 72 50 94Z" />
      )}
      {item.graphic === 'star' && <path d="M50 0Q54 46 100 50Q54 54 50 100Q46 54 0 50Q46 46 50 0Z" />}
      {item.graphic === 'tape' && (
        <path
          opacity=".8"
          d="M0 0H100L97 13L100 30L97 49L100 70L97 86L100 100H0L3 81L0 67L3 49L0 31L3 14Z"
        />
      )}
      {item.graphic === 'circle' && <circle cx="50" cy="50" r="50" />}
      {item.graphic === 'line' && <path d="M0 80Q45 5 100 35Q29 35 0 92Z" />}
    </svg>
  )
}

export function Overlay({
  item,
  shot,
  scale,
  draw,
}: {
  item: Layer
  shot: Shot
  scale: number
  draw: Draw
}) {
  const frame = useCurrentFrame()
  const { width, height, fps } = useVideoConfig()
  const auto = item.kind === 'media' && shot.layout !== 'canvas' && shot.layout !== 'full'
  const prints = auto && shot.layout === 'prints'
  const box = auto
    ? panelBox(shot, item.panel, width, height)
    : { x: item.x * width, y: item.y * height, width: item.width * width, height: item.height * height }
  const time = item.elapsed + frame / fps
  const motion = item.motion ?? 'none'
  const p = interpolate(time, [0, 0.42], [0, 1], {
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  })
  const shift =
    motion === 'slide'
      ? 'translateX(' + -0.25 * box.width * (1 - p) + 'px)'
      : motion === 'rise'
        ? 'translateY(' + height * 0.1 * (1 - p) + 'px)'
        : undefined
  const zoom =
    motion === 'zoom'
      ? 1 + 0.1 * (1 - Math.exp(-time * 0.65))
      : motion === 'pop'
        ? interpolate(p, [0, 0.82, 1], [0.72, 1.055, 1])
        : 1
  const rotation = item.rotation ?? (prints ? (item.panel % 2 ? 4 : -3) : 0)
  const transform = [shift, 'scale(' + zoom + ')', 'rotate(' + rotation + 'deg)']
    .filter(Boolean)
    .join(' ')
  const style: CSSProperties = {
    ...center(box),
    transform,
    opacity: (item.opacity ?? 1) * (['fade', 'rise', 'pop', 'slide'].includes(motion) ? p : 1),
    clipPath:
      motion === 'write' ? 'inset(0 ' + 100 * (1 - Math.min(1, time / 0.62)) + '% 0 0)' : undefined,
  }
  const size = (item.fontSize ?? 64) * scale
  const paper = item.frame === 'paper' || item.frame === 'instant'
  return (
    <div style={style}>
      {item.kind === 'media' && (
        <Photo
          box={{ ...box, x: box.width / 2, y: box.height / 2 }}
          draw={draw}
          aspect={item.aspect!}
          fit={item.fit ?? 'contain'}
          frame={item.frame ?? (prints ? 'instant' : 'none')}
        />
      )}
      {item.kind === 'text' && (
        <AbsoluteFill
          style={{
            justifyContent: 'center',
            alignItems: 'center',
            textAlign: 'center',
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            fontSize: size,
            color: item.color ?? (paper ? '#28241e' : 'white'),
            background: paper ? '#fffcf2' : undefined,
            boxShadow: paper ? '0 4px 12px #25190e30' : undefined,
            textShadow: paper ? undefined : '0 2px 6px #0005',
          }}
        >
          {item.text}
        </AbsoluteFill>
      )}
      {item.kind === 'graphic' && <Graphic item={item} />}
    </div>
  )
}

export function Title({
  title,
  canvas,
  scale,
  opacity,
}: {
  title: Pick<Clip, 'text' | 'fontSize' | 'position' | 'color' | 'autoTitle'>
  canvas?: { width: number; height: number }
  scale: number
  opacity: number
}) {
  const { width, height } = useVideoConfig()
  const layout = titleLayout(title, canvas ?? { width, height })
  return (
    <AbsoluteFill
      style={{
        color: title.color ?? 'white',
        fontSize: layout.fontSize * scale,
        lineHeight: layout.lineHeight * scale + 'px',
        top: layout.top * scale,
        opacity,
        textAlign: 'center',
        whiteSpace: 'pre',
        textShadow: '0 2px 5px #0009',
      }}
    >
      {layout.lines.join('\n')}
    </AbsoluteFill>
  )
}
