import { useId } from 'react'
import { useAppStore } from '../state/store'
import Masked from './Masked'

function formatTime(t: number): string {
  const m = Math.floor(t / 60)
  const s = (t % 60).toFixed(2).padStart(5, '0')
  return `${String(m).padStart(2, '0')}:${s}`
}

export default function ResumeDialog(): JSX.Element | null {
  const resumePrompt = useAppStore((s) => s.resumePrompt)
  const dismissResumePrompt = useAppStore((s) => s.dismissResumePrompt)
  const applyResumePrompt = useAppStore((s) => s.applyResumePrompt)
  const setTab = useAppStore((s) => s.setTab)
  const titleId = useId()
  const descId = useId()

  if (!resumePrompt) return null
  const { recording, positionSeconds } = resumePrompt

  // Non-modal corner prompt: labelled as a dialog, but no trap/backdrop and it doesn't take focus.
  return (
    <div
      role="dialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      // It doesn't take focus, so announce it when it appears.
      aria-live="polite"
      style={{
        position: 'fixed',
        right: 24,
        bottom: 60,
        width: 360,
        background: 'var(--bg-panel)',
        border: '1px solid var(--border)',
        borderRadius: 10,
        boxShadow: '0 16px 40px rgba(0,0,0,.5)',
        padding: 18,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        zIndex: 45
      }}
    >
      <h2 id={titleId} style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Continue where you left off?</h2>
      <div id={descId} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}><Masked text={recording.fileName} /></div>
        <div style={{ fontSize: 13, color: 'var(--mark-green)', marginTop: 4 }}>at {formatTime(positionSeconds)}</div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button className="btn" onClick={dismissResumePrompt}>
          Start fresh
        </button>
        <button
          className="btn btn-primary"
          onClick={() => {
            setTab('player')
            applyResumePrompt()
          }}
        >
          Continue
        </button>
      </div>
    </div>
  )
}
