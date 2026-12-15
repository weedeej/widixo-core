import { useRef, type MouseEvent, type PointerEvent } from 'react'

// A grip moves perpendicular to its long edge. Only its surface needs to
// repaint during a drag. Commit the new layout once, on release.
export function useDragHandle(
  surface: (button: HTMLButtonElement) => HTMLElement,
  tap: () => void,
  slide: (distance: number) => void,
) {
  const drag = useRef<{ id: number; horizontal: boolean; start: number; node: HTMLElement } | null>(null)
  const moved = useRef(false)
  function start(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return
    const button = event.currentTarget
    const horizontal = button.offsetHeight > button.offsetWidth
    button.setPointerCapture(event.pointerId)
    moved.current = false
    drag.current = {
      id: event.pointerId,
      horizontal,
      start: horizontal ? event.clientX : event.clientY,
      node: surface(button),
    }
  }
  function track(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current
    if (!current || event.pointerId !== current.id) return
    const { node, horizontal, start } = current
    const delta = (horizontal ? event.clientX : event.clientY) - start
    if (event.type === 'pointermove') {
      if (!moved.current && Math.abs(delta) < 6) return
      moved.current = true
      node.classList.add('resizing')
      node.style.setProperty('--drag-offset', delta + 'px')
      return
    }
    drag.current = null
    node.classList.remove('resizing')
    node.style.removeProperty('--drag-offset')
    if (event.type === 'pointerup' && Math.abs(delta) >= 36) {
      moved.current = true
      slide(delta)
    }
  }
  return {
    onPointerDown: start,
    onPointerMove: track,
    onPointerUp: track,
    onPointerCancel: track,
    onLostPointerCapture: track,
    onClick(event: MouseEvent<HTMLButtonElement>) {
      // A pointer click can follow a completed drag. Keyboard clicks have detail 0.
      if (!event.detail || !moved.current) tap()
    },
  }
}
