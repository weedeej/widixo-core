import { useCallback, useRef } from 'react'
import { animateDismissal } from './dialog-motion'

// A conditional dialog can disappear while its parent stays mounted. React
// detaches this ref before removing the node, ahead of parent effect cleanup.
export function useDialogRef() {
  const element = useRef<HTMLDialogElement>(null)
  const attach = useCallback((dialog: HTMLDialogElement) => {
    element.current = dialog
    return () => {
      if (dialog.open) animateDismissal(dialog)
      element.current = null
    }
  }, [])
  return [element, attach] as const
}
