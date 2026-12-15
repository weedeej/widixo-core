import type { ComponentType } from 'react'

export type PreviewProps = { muted: boolean; onError: (message: string) => void }
export let BrowserPreview: ComponentType<PreviewProps> | undefined

/** The paired client uses host proxies. Only the standalone web editor installs this port. */
export function installPreview(player: ComponentType<PreviewProps>) {
  BrowserPreview = player
}
