import { useAppStore } from '../state/store'
import { cleanIpcError } from './ipcError'

/** Runs a fire-and-forget action; a rejection is shown to the user instead of vanishing (E-88). */
export function reportFailure(action: Promise<unknown>, fallback = 'That did not work.'): void {
  action.catch((err: unknown) => useAppStore.getState().showToast(cleanIpcError(err) || fallback, 4000))
}
