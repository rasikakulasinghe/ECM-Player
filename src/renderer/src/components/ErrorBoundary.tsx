import { Component, useEffect, type ReactNode } from 'react'

/** Shown instead of a window whose page failed (N61). */
function MainFailed(): JSX.Element {
  // Nothing is left to ask about, so the window closes at once instead of after 5 seconds.
  useEffect(() => {
    // It would go on showing the last picture, with nothing to control it.
    window.api.projector.close()
    return window.api.windowControls.onCloseRequested(() => window.api.windowControls.confirmClose())
  }, [])
  return (
    <Failed detail="Drawings that were not saved are lost. Your library and recordings are not affected.">
      <button type="button" className="btn" onClick={() => window.api.windowControls.close()}>
        Close ECM Player
      </button>
    </Failed>
  )
}

function Failed({ detail, children }: { detail?: string; children?: ReactNode }): JSX.Element {
  return (
    <div role="alert" style={{ height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, textAlign: 'center', background: 'var(--bg-panel)', color: 'var(--text)' }}>
      <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>This window stopped working</h1>
      {detail ? <p style={{ margin: 0, fontSize: 14, color: 'var(--text-muted)' }}>{detail}</p> : null}
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          Reload
        </button>
        {children}
      </div>
    </div>
  )
}

/** Without this, one error while drawing the page would leave a blank window. The message shows no details: they may name a patient. */
export default class ErrorBoundary extends Component<{ projector: boolean; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    // The projector has a Windows frame to close it with, and its page can't call `windowControls`.
    return this.props.projector ? <Failed /> : <MainFailed />
  }
}
