export function showModal(dialog: HTMLDialogElement) {
  document.querySelector('dialog.dialog-exit')?.remove()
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

type Media = HTMLImageElement | HTMLVideoElement | HTMLAudioElement | HTMLCanvasElement

function stillFrame(source: Media, bounds: DOMRect) {
  const still = document.createElement('canvas')
  const style = getComputedStyle(source)
  still.className = source.className
  still.width = source.offsetWidth
  still.height = source.offsetHeight
  still.style.margin = style.margin
  still.style.display = style.display
  still.style.borderRadius = style.borderRadius
  const rect = source.getBoundingClientRect()
  if (!still.width || !still.height || rect.bottom <= bounds.top || rect.top >= bounds.bottom)
    return still
  if (
    source instanceof HTMLAudioElement ||
    (source instanceof HTMLVideoElement && source.readyState < source.HAVE_CURRENT_DATA)
  )
    return still
  const [width, height] =
    source instanceof HTMLImageElement
      ? [source.naturalWidth, source.naturalHeight]
      : source instanceof HTMLVideoElement
        ? [source.videoWidth, source.videoHeight]
        : [source.width, source.height]
  if (!width || !height) return still
  const fit = style.objectFit === 'cover' ? Math.max : Math.min
  const ratio = fit(still.width / width, still.height / height)
  const w = width * ratio
  const h = height * ratio
  still.getContext('2d')?.drawImage(source, (still.width - w) / 2, (still.height - h) / 2, w, h)
  return still
}

// Prepare the visual copy in an inert document. Replace media before insertion
// to avoid a second download or another playing copy of the source.
function snapshot(dialog: HTMLDialogElement) {
  const inertDocument = document.createElement('template').content.ownerDocument
  const copy = inertDocument.importNode(dialog, true)
  copy.removeAttribute('open')
  copy.inert = true
  copy.popover = 'manual'
  copy.setAttribute('aria-hidden', 'true')
  copy.classList.add('dialog-exit')
  for (const el of copy.querySelectorAll('[id],[name],[form],[for],[autofocus]')) {
    for (const attr of ['id', 'name', 'form', 'for', 'autofocus']) el.removeAttribute(attr)
  }
  for (const field of copy.querySelectorAll<HTMLInputElement>('input[type=password]')) {
    field.value = ''
    field.removeAttribute('value')
  }
  const selects = dialog.querySelectorAll('select')
  copy.querySelectorAll('select').forEach((el, i) => (el.selectedIndex = selects[i].selectedIndex))
  const media = 'img, audio, video, canvas'
  const sources = dialog.querySelectorAll<Media>(media)
  const bounds = dialog.getBoundingClientRect()
  copy.querySelectorAll(media).forEach((el, i) => el.replaceWith(stillFrame(sources[i], bounds)))
  for (const status of copy.querySelectorAll(':scope > :is(.toast,.job), input[type=file]'))
    status.remove()
  return copy
}

// Release the real modal immediately. Forms use isConnected to ignore late
// responses, and media, focus and keyboard handlers must end on unmount.
export function animateDismissal(dialog: HTMLDialogElement) {
  if (
    !dialog.isConnected ||
    !dialog.showPopover ||
    !matchMedia('(prefers-reduced-motion: no-preference)').matches
  )
    return

  let copy: HTMLDialogElement | undefined
  try {
    copy = snapshot(dialog)
    // Continue from the current position if entry was interrupted.
    const style = getComputedStyle(dialog)
    copy.style.opacity = style.opacity
    copy.style.translate = style.translate
    copy.style.scale = style.scale
    copy.style.transform = style.transform
    copy.style.setProperty('--backdrop-opacity', style.opacity)

    const scrollable = '.settings-panel, .settings-choices nav, .cloud-model-list, textarea, pre'
    const targets = [copy, ...copy.querySelectorAll(scrollable)]
    const offsets = [dialog, ...dialog.querySelectorAll(scrollable)].map((el) => [
      el.scrollLeft,
      el.scrollTop,
    ])
    document.querySelector('dialog.dialog-exit')?.remove()
    dialog.after(copy)
    copy.showPopover()
    offsets.forEach(([left, top], i) => {
      if (left || top) targets[i].scrollTo(left, top)
    })
    void Promise.allSettled(copy.getAnimations().map((a) => a.finished)).then(() => copy?.remove())
  } catch {
    // Unsupported media and top-layer transitions must never block dismissal.
    copy?.remove()
  }
}
