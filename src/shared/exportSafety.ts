/**
 * Guide §14: exporting three or more named patients needs the "drive is kept safe" confirmation,
 * unless Hide patient names is on.
 */
export function exportNeedsSafety(hidePatientNames: boolean, patientCount: number, confirmed: boolean): boolean {
  return !hidePatientNames && !confirmed && patientCount >= 3
}

/** Whether an export hides names. The stored setting wins over a request that leaves them in (D4). */
export function exportHidesNames(requested: unknown, storedSetting: string | null): boolean {
  return requested === true || storedSetting === '1'
}
