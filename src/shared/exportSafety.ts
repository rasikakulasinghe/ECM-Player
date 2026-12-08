/**
 * Guide §14: exporting three or more named patients needs the "drive is kept safe" confirmation,
 * unless Hide patient names is on.
 */
export function exportNeedsSafety(hidePatientNames: boolean, patientCount: number, confirmed: boolean): boolean {
  return !hidePatientNames && !confirmed && patientCount >= 3
}
