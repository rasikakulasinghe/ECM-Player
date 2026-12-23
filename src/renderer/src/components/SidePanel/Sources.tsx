import { useAppStore } from '../../state/store'
import { usePatientMask } from '../../lib/usePatientMask'
import { folderLabel } from '../../lib/patientSearch'

/**
 * Guide §1 "Tell the app where your recordings are": the folders whose patients are listed.
 * Add folder… adds one and scans it; × takes one off the list at once (Undo on the toast). Nothing
 * on disk or in the library is deleted. Paths are masked while Hide patient names is on.
 */
export default function Sources(): JSX.Element {
  const sourceFolders = useAppStore((s) => s.settings.sourceFolders)
  const addSourceFolder = useAppStore((s) => s.addSourceFolder)
  const removeSourceFolder = useAppStore((s) => s.removeSourceFolder)
  const rescan = useAppStore((s) => s.rescan)
  const scanning = useAppStore((s) => s.scanning)
  const scanError = useAppStore((s) => s.scanError)
  const mask = usePatientMask()

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '14px 14px 10px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1, fontSize: 18, fontWeight: 600 }}>Sources</div>
        <button
          type="button"
          className="icon-btn"
          title="Rescan all sources"
          aria-label="Rescan all sources"
          onClick={() => void rescan()}
          disabled={scanning || sourceFolders.length === 0}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 1 2.6 6.4M3 12V6m0 6h6" />
          </svg>
        </button>
      </div>

      <div style={{ padding: '0 14px 10px 16px', fontSize: 13, color: 'var(--text-muted)' }}>
        Folders that hold your patient folders. Patients from every source are listed in Search.
      </div>

      {scanError ? (
        <div role="alert" style={{ margin: '0 14px 10px', padding: 10, borderRadius: 8, background: 'var(--danger-bg)', color: 'var(--danger-text)', fontSize: 13 }}>
          {mask(scanError)}
        </div>
      ) : null}

      <div style={{ flex: 1, overflow: 'auto', padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {sourceFolders.length === 0 ? (
          <div style={{ padding: '20px 8px', fontSize: 15, color: 'var(--text-muted)' }}>
            No source folders yet. Click <strong>Add folder…</strong> below and choose the folder that holds your patient folders.
          </div>
        ) : (
          <ul aria-label="Source folders" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {sourceFolders.map((source) => (
              <li key={source} style={{ padding: '8px 6px 8px 10px', borderRadius: 8, background: 'var(--bg-button)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth={2} strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}>
                  <path d="M3 6h6l2 2h10v11H3z" />
                </svg>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{mask(folderLabel(source))}</div>
                  <div title={mask(source)} style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {mask(source)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void removeSourceFolder(source)}
                  title="Remove this source (no files are deleted)"
                  aria-label={`Remove source ${mask(folderLabel(source))}`}
                  style={{ width: 28, height: 28, flex: 'none', border: 'none', background: 'transparent', color: 'var(--text-muted)', borderRadius: 6 }}
                >
                  &#10005;
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div style={{ padding: 10, borderTop: '1px solid var(--border)' }}>
        <button type="button" className="btn btn-primary" style={{ width: '100%' }} disabled={scanning} onClick={() => void addSourceFolder()}>
          {scanning ? 'Scanning…' : 'Add folder…'}
        </button>
      </div>
    </div>
  )
}
