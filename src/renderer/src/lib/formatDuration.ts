/** `m:ss`, e.g. 119.6 → `2:00` (the total is rounded first, so seconds never read 60). */
export function formatDuration(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
