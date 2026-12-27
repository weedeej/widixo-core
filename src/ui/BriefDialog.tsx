import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronUp, Sparkles } from 'lucide-react'
import type { Progress } from '../shared/bridge'
import { chatText } from './chatText'
import { invoke, useEditor } from './editor'
import { presentDialog } from './dialog-motion'
import { useDialogRef } from './useDialogRef'
import { useDragHandle } from './useDragHandle'
import { cloud } from './cloud-mode'
import './brief.css'

export function BriefDialog({ brief }: { brief: NonNullable<Progress['brief']> }) {
  const { setPlaying } = useEditor()
  const [dialog, attach] = useDialogRef()
  const restore = useRef<HTMLButtonElement>(null)
  const [minimized, minimize] = useState(false)
  const [step, go] = useState(0)
  const [answers, change] = useState(() => brief.questions.map(() => ''))
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const current = brief.questions[step]
  const last = step === brief.questions.length - 1
  const incomplete =
    brief.template && (!answers[step].trim() || (last && answers.some((a) => !a.trim())))
  const position = step + 1 + ' of ' + answers.length
  const putAside = () => {
    if (!busy) minimize(true)
  }
  const handle = useDragHandle(
    () => dialog.current!,
    putAside,
    (delta) => {
      if (delta > 0) putAside()
    },
  )
  useLayoutEffect(() => {
    if (minimized) {
      restore.current?.focus({ preventScroll: true })
      return
    }
    setPlaying(false)
    return presentDialog(dialog.current!)
  }, [minimized, setPlaying])
  useLayoutEffect(() => {
    if (minimized) return
    dialog.current?.querySelector('h2')?.focus()
    dialog.current?.scrollTo(0, 0)
  }, [step, minimized])
  const choose = (value: string) => change(answers.map((answer, i) => (i === step ? value : answer)))
  async function finish(stop = false) {
    if (busy) return
    wait(true)
    try {
      if (stop) await invoke('cancel')
      else await invoke('answer_brief', { id: brief.id, answers })
    } catch {
      report(
        cloud
          ? 'Could not reach Widixo. Check your connection and try again.'
          : 'Could not reach the host. Check your connection and try again.',
      )
      wait(false)
    }
  }
  if (minimized)
    return (
      <button
        ref={restore}
        className="brief-restore"
        aria-label={'Resume creative brief, question ' + position}
        aria-haspopup="dialog"
        onClick={() => minimize(false)}
        onKeyDown={(event) => {
          if (event.key === ' ') event.stopPropagation()
        }}
      >
        <Sparkles size={16} />
        Creative brief
        <span>Question {position}</span>
        <ChevronUp size={17} />
      </button>
    )
  return (
    <dialog
      ref={attach}
      className="brief-dialog"
      aria-labelledby="brief-question"
      onCancel={(event) => {
        event.preventDefault()
        putAside()
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="brief-inner">
        <header>
          <button
            className="brief-handle"
            disabled={busy}
            aria-label="Minimize creative brief"
            title="Drag down or tap to minimize"
            {...handle}
          >
            <Sparkles size={16} />
            Creative brief
            <span>{position}</span>
            <ChevronDown size={16} />
          </button>
          <button className="brief-stop" disabled={busy} onClick={() => finish(true)}>
            Stop
          </button>
        </header>
        <nav aria-label="Brief questions">
          {answers.map((answer, i) => (
            <button
              key={i}
              aria-label={'Question ' + (i + 1)}
              aria-current={i === step ? 'step' : undefined}
              data-answered={!!answer.trim()}
              onClick={() => go(i)}
            />
          ))}
        </nav>
        <h2 tabIndex={-1} id="brief-question">
          {chatText(current.question)}
        </h2>
        {current.choices.map((option, i) => (
          <button
            type="button"
            className="brief-option"
            key={i}
            aria-pressed={answers[step] === option}
            onClick={() => choose(answers[step] === option ? '' : option)}
          >
            {chatText(option)}
            {answers[step] === option && <Check size={16} />}
          </button>
        ))}
        <textarea
          key={step}
          aria-label="Your answer"
          placeholder={current.choices.length ? 'Or write your own answer…' : 'Write your answer…'}
          rows={2}
          maxLength={brief.template ? 500 : undefined}
          value={answers[step]}
          onChange={(e) => choose(e.target.value)}
        />
        <footer>
          {step > 0 && (
            <button
              className="btn"
              aria-label="Previous question"
              disabled={busy}
              onClick={() => go(step - 1)}
            >
              <ArrowLeft size={15} />
            </button>
          )}
          {!last && !brief.template && (
            <button className="brief-skip" disabled={busy} onClick={() => finish()}>
              {answers.some((a) => a.trim()) ? 'Use answers so far' : 'Use your judgment'}
            </button>
          )}
          <button
            className="primary"
            disabled={busy || incomplete}
            onClick={() => (last ? finish() : go(step + 1))}
          >
            {last
              ? brief.template
                ? 'Save template'
                : 'Continue'
              : brief.template || answers[step].trim()
                ? 'Next'
                : 'Skip'}{' '}
            <ArrowRight size={15} />
          </button>
        </footer>
        {error && <p role="alert">{error}</p>}
      </div>
    </dialog>
  )
}
