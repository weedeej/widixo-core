export function showModal(dialog: HTMLDialogElement) {
  document.querySelector('.dialog-exit')?.remove()
  // Choose once so dismissing a fixed notice cannot replay the dialog's entry.
  dialog.classList.toggle('dialog-fade', !!dialog.querySelector(':scope > :is(.toast, .job)'))
  dialog.showModal()
}

export function presentDialog(dialog: HTMLDialogElement) {
  showModal(dialog)
  return () => {
    animateDismissal(dialog)
    dialog.close()
  }
}

// Fade only the panel shadow and dimming layer. Closing must release the real
// dialog immediately and must not copy its controls or rasterize its media.
export function animateDismissal(dialog: HTMLDialogElement) {
  if (
    !dialog.isConnected ||
    !dialog.showPopover ||
    !matchMedia('(prefers-reduced-motion: no-preference)').matches
  )
    return

  const layer = document.createElement('div')
  try {
    const rect = dialog.getBoundingClientRect()
    const surface = getComputedStyle(dialog)
    const backdrop = getComputedStyle(dialog, '::backdrop')
    layer.className = 'dialog-exit'
    layer.inert = true
    layer.popover = 'manual'
    layer.setAttribute('aria-hidden', 'true')
    Object.assign(layer.style, {
      left: rect.left + 'px',
      top: rect.top + 'px',
      width: rect.width + 'px',
      height: rect.height + 'px',
      borderRadius: surface.borderRadius,
      boxShadow: surface.boxShadow,
      opacity: surface.opacity,
    })
    layer.style.setProperty('--backdrop-color', backdrop.backgroundColor)
    layer.style.setProperty('--backdrop-opacity', backdrop.opacity)
    document.querySelector('.dialog-exit')?.remove()
    dialog.after(layer)
    layer.showPopover()
    void Promise.allSettled(layer.getAnimations().map((a) => a.finished)).then(() => layer.remove())
  } catch {
    // A browser without top-layer animation support can still close normally.
    layer.remove()
  }
}
