---
title: 'NewFromFolderDialog modal accessibility'
type: 'bugfix'
created: '2026-11-28'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `NewFromFolderDialog.tsx` has no `role="dialog"`/`aria-modal`, no initial focus placement on open, and no Escape-to-close handling — the same category of accessibility gap already fixed for `MoreToolsMenu.tsx` and the Playlists context menu.

**Approach:** Add `role="dialog"`, `aria-modal="true"`, and `aria-labelledby` (pointing to the existing title) to the dialog panel; move initial focus to the name input on open (matching the sibling `AddVideosModal.tsx`'s `autoFocus` convention); add an Escape-to-close `onKeyDown` handler on the panel, respecting the existing `busy` guard the overlay-click-to-close handler already uses.

</frozen-after-approval>

## Implementation Notes

- Added `role="dialog"`, `aria-modal="true"`, `aria-labelledby="new-from-folder-title"` on the dialog panel; changed the title `<div>` to an `<h2>` so it's reachable by heading navigation.
- Added `autoFocus` on the playlist-name `<input>` for initial focus on open, and a focus-restoration effect (`previouslyFocusedRef`) that returns focus to whatever had it before the dialog opened.
- Added an Escape-to-close `onKeyDown` on the panel, guarded by the existing `busy` state (same guard the overlay-click-to-close handler already uses).
- Typecheck: `npx tsc --noEmit -p tsconfig.web.json` passes clean.

## Review Triage Log

- Escape handler didn't call `stopPropagation()`, so it also reached `App.tsx`'s window-level Escape handler and could fall through to clearing an unrelated active search query — confirmed real by reading `App.tsx`'s priority chain. **patch**: added `e.stopPropagation()`.
- No focus restoration to the triggering control on close — real, simple and self-contained. **patch**: added `previouslyFocusedRef` effect.
- Title marked up as a plain `<div>`, not reachable by heading navigation — real, trivial. **patch**: changed to `<h2>`.
- No focus trap/containment (Tab can still reach controls behind the overlay) — real but pre-existing, not caused by this change, and a proper fix is a bigger feature than a simple correction. **defer**.
- Dynamic status text ("Scanning folder…"/count/error) has no `aria-live`/`role="status"`/`role="alert"` — real but pre-existing (the loading/error state predates this spec), not caused by this change. **defer**.
- No `aria-busy` or button-text feedback while `busy` — real but pre-existing, not caused by this change. **defer**.
- `autoFocus` on the name input skips earlier content in reading order — matches the established convention in the sibling `AddVideosModal.tsx` (which also `autoFocus`es its primary input ahead of its title/close button). **rejected** (false — consistent with existing codebase convention, not a new defect).
- No `aria-describedby` linking the input/dialog to the status text — real nice-to-have, not part of the named scope (role/aria-modal, initial focus, Escape) and low value relative to the effort to get right. **rejected** (low).
- Sibling modals (`AddVideosModal.tsx`, `ExportModal.tsx`, `SettingsModal.tsx`) still lack this same ARIA/Escape wiring — real, same bug class, but out of this spec's named scope (only `NewFromFolderDialog.tsx`). **defer**.

