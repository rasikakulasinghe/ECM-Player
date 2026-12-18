/**
 * Whether a key press opens the shortcuts list: `?`, unless it is being typed into a field, or Ctrl+H
 * from anywhere (CR-12).
 */
export function opensShortcuts(e: { key: string; ctrlKey: boolean; metaKey: boolean }, typing: boolean): boolean {
  // Either case: Caps Lock or Shift must not stop Ctrl+H (F60).
  return (e.key === '?' && !typing) || (e.key.toLowerCase() === 'h' && (e.ctrlKey || e.metaKey))
}
