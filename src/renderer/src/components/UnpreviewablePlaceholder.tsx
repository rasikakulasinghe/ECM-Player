/**
 * Shown in place of the `<video>`/`<img>` element for a `kind: 'other'`
 * recording (no current ingestion path inserts one, but the type system
 * allows it) -- shared by Stage.tsx and ProjectorWindow.tsx so the two
 * stay in sync instead of duplicating the same markup.
 */
export default function UnpreviewablePlaceholder(): JSX.Element {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 8,
        color: 'var(--text-muted)',
        fontSize: 14,
        padding: 24,
        border: '1px dashed var(--border)',
        borderRadius: 8
      }}
    >
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6" />
      </svg>
      This file type can&apos;t be previewed here.
    </div>
  )
}
