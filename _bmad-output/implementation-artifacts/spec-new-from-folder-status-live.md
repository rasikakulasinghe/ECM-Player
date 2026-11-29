---
title: 'Announce New-from-folder scan status and busy state'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `NewFromFolderDialog.tsx`'s async "Scanning folder…", media-count and scan-error text is not announced to assistive tech, and while a create or add runs, the buttons just go disabled with no text feedback.

**Approach:** Make the status line a persistent `role="status"` (polite) live region, so it announces as its content changes; scan errors go through it too rather than a separately mounted alert. Replace the `busy` boolean with `busyAction: 'create' | 'add' | null` (keeping a derived `busy`). The running button reads "Creating…" or "Adding…". `aria-busy` is already on the panel.

</frozen-after-approval>

## Implementation Notes
- Status line is a persistent `role="status"`; it also carries the busy text ("Creating the playlist…" / "Adding the folder to the current playlist…") since the disabled buttons' label change isn't announced (focus moves to the panel). Buttons also read "Creating…"/"Adding…".
- Removed `aria-busy` from this panel so it can't mute its own live region.
- `busy` boolean → `busyAction: 'create' | 'add' | null` (derived `busy` kept).
- Create/Add disabled until the scan finished without error and found ≥1 media file (`canCommit`).
- New `lib/ipcError.ts` `cleanIpcError` (moved from AddVideosModal); scan error text no longer repeats "Could not scan this folder".

## Review Triage Log

- BH1 "Creating…/Adding…" not announced; `aria-busy` may mute the live region -- medium, patched.
- BH2 `aria-busy` didn't cover the scan -- low, resolved by removing `aria-busy` here.
- BH3 create/add allowed while scanning, after error, or with 0 files -- medium, patched (`canCommit`).
- BH4 duplicated "Could not scan this folder" text and raw IPC prefix -- low, patched.
- BH5 orphan playlist when linking fails after create -- medium, pre-existing, deferred.
- BH6 button width jumps on label change -- low, rejected.
- BH7 no tests -- rejected (DOM/AT-bound).
