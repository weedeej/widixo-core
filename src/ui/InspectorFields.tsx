import { useState, type ReactNode } from 'react'

export type Change = (tool: string, args: Record<string, unknown>) => Promise<unknown>
export const rounded = (value: number) => Number(value.toFixed(3))
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

interface Numeric {
  label: string
  value: number
  min: number
  max?: number
  unit?: string
  step?: number
  set: (value: number) => void
}

// Keep partial input local. One blur or one slider gesture is a single undo step.
export function NumberBox({ value, label, min, max = Infinity, set, step = 0.01, unit = 's' }: Numeric) {
  const [draft, setDraft] = useState<string>()
  return (
    <span className="ci-number">
      <input
        aria-label={label}
        type="number"
        step={step}
        min={min}
        max={Number.isFinite(max) ? max : undefined}
        value={draft ?? rounded(value)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') e.currentTarget.value = String(value)
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
        }}
        onBlur={(e) => {
          const next = clamp(e.currentTarget.valueAsNumber, min, max)
          setDraft(undefined)
          if (draft !== undefined && Number.isFinite(next) && next !== value) set(next)
        }}
      />
      <span>{unit}</span>
    </span>
  )
}

export function Slider({
  value,
  label,
  set,
  min,
  max,
  step = 1,
  unit = '%',
}: Numeric & { max: number }) {
  const [draft, setDraft] = useState<number>()
  const shown = draft ?? value
  const finish = () => {
    if (draft !== undefined && draft !== value) set(draft)
    setDraft(undefined)
  }
  const fill = (100 * (shown - min)) / (max - min)
  return (
    <div className="ci-slider">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={shown}
        aria-label={label}
        style={{
          background: `linear-gradient(to right, var(--accent) ${fill}%, var(--slider-track, #41434d) ${fill}%)`,
        }}
        onChange={(e) => setDraft(e.currentTarget.valueAsNumber)}
        onPointerUp={finish}
        onKeyUp={finish}
        onBlur={finish}
        onPointerCancel={() => setDraft(undefined)}
      />
      <NumberBox {...{ value: shown, label, min, max, step, unit, set }} />
    </div>
  )
}

export function Group({
  icon,
  label,
  action,
  children,
}: {
  icon: ReactNode
  label: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="ci-section">
      <div className="ci-heading">
        {icon}
        <strong>{label}</strong>
        {action}
      </div>
      {children}
    </section>
  )
}
