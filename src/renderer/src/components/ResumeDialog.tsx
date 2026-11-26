import { useAppStore } from '../state/store'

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

  if (!resumePrompt) return null
  const { recording, positionSeconds } = resumePrompt

  return (
    <div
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
      <div style={{ fontSize: 16, fontWeight: 700 }}>Continue where you left off?</div>
      <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{recording.fileName}</div>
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
