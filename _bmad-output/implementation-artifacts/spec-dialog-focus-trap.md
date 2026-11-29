---
title: 'Keep Tab focus inside modal dialogs'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `AddVideosModal.tsx`, `ExportModal.tsx`, `SettingsModal.tsx` and `NewFromFolderDialog.tsx` declare `aria-modal="true"`, but Tab/Shift+Tab still move focus out of them into the app behind the overlay, so screen readers are told the background is unavailable while keyboard users can still reach it.

**Approach:** Add one small shared helper in `src/renderer/src/lib/` that, given a Tab keydown on a dialog panel, wraps focus between the panel's first and last visible, enabled focusable elements (and keeps focus in the panel when it has none). Call it from each of the four dialogs' panel `onKeyDown`, adding one to `SettingsModal.tsx`. Use Tab wrapping only, not `inert`: the dialogs render inside the same React tree as the app, so marking the app root inert would also disable the dialog.

Out of scope: the other overlays without dialog semantics (Relink, Import, Search, Resume, DICOM picker), and live-region/`aria-busy` feedback.

</frozen-after-approval>

## Implementation Notes

- New `src/renderer/src/lib/trapTabKey.ts`: pure `onKeyDown` helper; collects focusables inside `e.currentTarget`, keeps only real tab stops (`tabIndex >= 0`, rendered), wraps first<->last, and pulls focus back in when it sits on the panel itself.
- Called first in the existing `onKeyDown` of AddVideos/Export/NewFromFolder (before their Escape handling); SettingsModal gets `onKeyDown={trapTabKey}` (its Escape stays in App.tsx).
- AddVideos and NewFromFolder panels gained `tabIndex={-1}` + `outline: none` (Export/Settings already had it) so clicking a blank area of the panel keeps focus -- and the trap -- inside.
- No `inert`: dialogs render inside the same React tree as the app.
- `deferred-work.md`: removed the all-dialogs focus-trap entry; trimmed the NewFromFolder entry to its remaining live-region/aria-busy gap; added the busy-disable focus-loss and other-overlays entries.

## Review Triage Log

- BH1 AddVideos/NewFromFolder panels not focusable, so a blank-area click sends focus to body and bypasses the trap -- medium, patched (`tabIndex={-1}`).
- BH2 controls disabled while busy drop focus to body -- medium, pre-existing, deferred.
- BH3 selector matches native controls with `tabindex="-1"` / unchecked radios -- low, patched (`tabIndex >= 0` filter; no radios in these dialogs).
- BH4 `visibility:hidden`/inert/closed-details elements counted as tabbable -- low, rejected: none of these dialogs contain such elements.
- BH5 selector omits summary/iframe/media controls/other contenteditable values -- low, rejected: none present in these dialogs.
- BH6 other overlays lack dialog semantics and trap -- medium, deferred (out of scope per Intent).
- BH7 suggest a shared `useModalDialog` hook / `<ModalPanel>` -- low, rejected: refactor idea, not a defect.
- BH8 no automated tests -- rejected: project's no-test-framework convention, tracked by existing entries.
- BH9 ignores `e.defaultPrevented` / nested stopPropagation -- low, rejected: no child in these dialogs handles Tab.
- BH10 CRLF line-ending warning -- false: files are already CRLF in the repo; git's autocrlf normalisation, no whole-file diffs (diffstat shows +2 lines each).
