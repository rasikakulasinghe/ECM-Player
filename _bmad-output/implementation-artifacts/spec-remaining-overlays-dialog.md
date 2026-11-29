---
title: 'Dialog semantics for the remaining overlays'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `RelinkDialog.tsx`, `Import/index.tsx`, `Converter/DicomPickerModal.tsx`, `SearchEverything.tsx` and `ResumeDialog.tsx` have no `role="dialog"`/`aria-modal`/`aria-labelledby`, focus restore or Tab trap, unlike the four dialogs aligned earlier.

**Approach:** Add a shared hook, `lib/useModalDialog.ts`. It composes the existing `trapTabKey` and `useKeepFocusWhileBusy` and returns `titleId`, `backdropProps` and `panelProps`: role, aria-modal, labelledby, `tabIndex=-1`, Tab trap, Escape, and a busy-gated close with a backdrop mousedown guard. It also moves focus in on open and restores it on close. An `open` flag supports components that stay mounted. Apply it to:
- **Relink** — busy = `relinking`.
- **DICOM picker** — no busy state.
- **Import** — busy = `step === 'run'`, matching its existing hidden ✕ and inert backdrop.
- **Search Everything** — no focus move, since its input focuses itself; labelled by `aria-label`.

`ResumeDialog` is a non-modal corner prompt: it gets `role="dialog"` with a labelled title only (no trap, backdrop or focus steal). The four existing dialogs are not refactored onto the hook.

</frozen-after-approval>

## Implementation Notes
- New `lib/useModalDialog.ts` (options: `onClose`, `busy`, `keepFocus`, `focusPanelOnOpen`, `open`, `ariaLabel`). Applied to Relink (busy=`relinking`), DICOM picker, Import (busy=`step==='run'`, keepFocus also during verify/resolve; Escape/backdrop on the done step go through `finish()`), and Search Everything (no focus move; `ariaLabel: 'Search'`). Titles became `h2`s carrying `titleId`.
- Backdrop closes only on a click whose press also started on it. Focus is restored only if the saved element is still connected and focus is loose (body/removed).
- Busy panels carry `data-busy="true"` (Export too); App.tsx's global Escape fallback returns early when one exists.
- Search Everything result rows (`div[role=button]`) activate on Enter/Space (`activateOnKey`).
- ResumeDialog: non-modal `role="dialog"` with `useId` title/description and `aria-live="polite"`, so it's announced without taking focus.

## Review Triage Log

- BH1 drag from panel ending on backdrop closes the dialog -- medium, patched.
- BH2 one `busy` flag for close-blocking and focus-keeping (Import verify/resolve) -- medium, patched (`keepFocus`).
- BH3 Escape on Import's done step skips `finish()`'s toast -- low, patched.
- BH4 App.tsx global Escape closes busy Relink/Import/Export -- medium, patched (`data-busy` guard).
- BH5 focus restore onto removed elements / after navigation -- low, patched (isConnected + loose-focus check).
- BH6 Search label override footgun + duplicate label -- low, patched (`ariaLabel` option, "Search").
- BH7 Search rows tabbable but not keyboard-activatable -- medium, patched (Enter/Space).
- BH8 ResumeDialog hard-coded id / not announced -- low, patched (useId, aria-live). Escape-to-dismiss rejected: non-modal and not focused.
- BH9 effect deps / render-phase ref capture / Element cast -- low, rejected (no eslint in repo; capture is idempotent).
- BH10 four earlier dialogs not migrated to the hook -- low, rejected (refactor; their behaviour already matches).
- BH11 no tests -- rejected (DOM-bound).
