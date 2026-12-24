/** Open dialogs. Shortcuts of the page behind them must not act. */
export const openModals = (): number => document.querySelectorAll('[aria-modal="true"]').length
