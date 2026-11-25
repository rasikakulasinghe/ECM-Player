export default function ComingSoon({ title }: { title: string }): JSX.Element {
  return (
    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 10, color: 'var(--text-muted)' }}>
      <div style={{ fontSize: 20, fontWeight: 600, color: 'var(--text)' }}>{title}</div>
      <div style={{ fontSize: 15 }}>Coming in a later phase.</div>
    </div>
  )
}
