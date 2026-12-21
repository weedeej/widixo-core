import { useEffect, useState } from 'react'
import { Settings, TriangleAlert, X } from 'lucide-react'
import { needsNativeWarning } from '../shared/capabilities'
import { cloud } from './cloud-mode'
import { useEditor } from './editor'

const recommendation = 'For best results, choose an AI model that can analyze audio and video directly.'

function useWarning(draft?: string) {
  const { provider, settings } = useEditor()
  const model =
    (draft ?? (cloud || provider.apiId ? provider.activeModel : settings.model)) || provider.defaultModel
  return !!(provider.connected && model && needsNativeWarning(provider.capabilities?.[model]))
}

export function ComposerModelButton({
  label,
  disabled,
  onClick,
}: {
  label: string
  disabled: boolean
  onClick: () => void
}) {
  const warn = useWarning()
  return (
    <button
      type="button"
      className="icon composer-model-button"
      aria-label={label}
      aria-description={warn ? recommendation : undefined}
      aria-haspopup="dialog"
      title={label}
      disabled={disabled}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={onClick}
    >
      <Settings />
      {warn && <TriangleAlert className="model-warning-icon" size={14} aria-hidden />}
    </button>
  )
}

export function ModelWarning({ model }: { model: string }) {
  const { modelWarningSeen, setModelWarningSeen } = useEditor()
  // Acknowledge this opening for subsequent dialogs, including after project changes.
  const [dismissed, dismiss] = useState(modelWarningSeen)
  const show = useWarning(model) && !dismissed
  useEffect(() => {
    if (show) setModelWarningSeen(true)
  }, [show, setModelWarningSeen])
  if (!show) return null
  return (
    <div role="alert" className="model-warning">
      <TriangleAlert aria-hidden />
      <span>{recommendation}</span>
      <button
        type="button"
        className="icon"
        aria-label="Dismiss model recommendation"
        onClick={() => dismiss(true)}
      >
        <X size={15} />
      </button>
    </div>
  )
}
