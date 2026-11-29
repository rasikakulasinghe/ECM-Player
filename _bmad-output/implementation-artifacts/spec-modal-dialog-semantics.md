---
title: 'Dialog semantics for AddVideos, Export and Settings modals'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `AddVideosModal.tsx`, `ExportModal.tsx` and `SettingsModal.tsx` are plain `div` overlays with no `role="dialog"`/`aria-modal`/`aria-labelledby`, no consistent initial focus or focus restore, and (for AddVideos and the Playlists-tab-local Export instance) no Escape-to-close. Keyboard and screen-reader behaviour differs from `NewFromFolderDialog.tsx`, which already has these.

**Approach:** Bring all three in line with the `NewFromFolderDialog.tsx` precedent: give the inner panel `role="dialog"`, `aria-modal="true"` and an `aria-labelledby` pointing at its own title (an `h2` with a stable id). Move focus into the dialog on open (keep AddVideos' search `autoFocus`; focus the dialog panel itself, `tabIndex={-1}`, for Export and Settings). Restore the previously focused element on close. Close on Escape unless an operation is in flight (`adding`/`exporting`), stopping propagation so App.tsx's window-level handler doesn't also act. Settings keeps its existing global-Escape close in `App.tsx`, and is labelled by its own title, not by the Setup trigger button.

Out of scope: focus trapping/`inert` background and live regions (separate deferred entry).

</frozen-after-approval>

## Implementation Notes

- `AddVideosModal.tsx` / `ExportModal.tsx`: inner panel gets `role="dialog"`, `aria-modal`, `aria-labelledby` -> `h2` title (id from `useId()`, since each is mounted from two places); Escape closes unless `adding`/`exporting`, with `stopPropagation`. AddVideos keeps its search `autoFocus`; Export focuses its panel (`tabIndex={-1}`, `outline: none`).
- `SettingsModal.tsx`: same role/aria/title (`settings-modal-title`), panel focused on open via an effect keyed on `settingsOpen` (component stays mounted and returns null when closed); focus restored on close. Escape stays with App.tsx's global handler.
- Focus restore captures `document.activeElement` in a `useState` initializer during the first render -- an `autoFocus` child takes focus during commit, before a passive effect could read it. The same latent bug in `NewFromFolderDialog.tsx` was fixed the same way (and its now-unused `useRef` import dropped).
- `deferred-work.md`: removed the sibling-modals entry (fixed here); added the all-dialogs focus-trap entry and the close-while-busy entry.

## Review Triage Log

- BH1 focus-restore captured after `autoFocus` moved focus (AddVideos; also NewFromFolderDialog) -- high, patched (capture at first render).
- BH2 backdrop/✕/Cancel still close mid-add/export -- medium, pre-existing, deferred.
- BH3 restore target may be a since-unmounted context-menu item -- low, rejected: rare, and focus already landed on body before this change.
- BH4 hard-coded title ids could collide across mount sites -- low, patched (`useId()`, trivial).
- BH5 `aria-modal` without focus trap/inert -- medium, deferred (out of scope per Intent).
- BH6 Settings Escape relies on App.tsx order -- false: Export and Settings can't be open together, and App's chain already closes Settings.
- BH7 hook placement inside ExportModal state declarations -- low, rejected (cosmetic).
- BH8 no automated tests -- rejected: project convention of no test framework, already tracked by the existing test-gap entries.
