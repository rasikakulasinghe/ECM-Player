/**
 * CR-8: the app's windows show patient data and need no camera, microphone or other permission, only
 * full screen (the Stage's F key).
 */
export function allowPermission(permission: string): boolean {
  return permission === 'fullscreen'
}
