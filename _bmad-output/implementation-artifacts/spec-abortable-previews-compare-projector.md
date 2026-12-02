---
title: 'Abortable transcodes for compare right side and projector; ledger closures'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

The compare right side and the projector (including Swap and its compare pane) must use the abortable `playback.preview` so changing recording stops an unwanted transcode. Extract the token registry into a tested pure module. Close db-durability ledger entries already covered by WP-2. Source: deferred-work ledger.

</frozen-after-approval>

## Implementation Notes

- `ComparePanel.tsx`, `ProjectorWindow.tsx` (two effects): `preview(id, token)` + `cancelPreview(token)` in effect cleanup.
- `previewRegistry.ts` (tested) now backs `ipc/playback.ts`.
- Closed without code: "persist() fails -> duplicate on retry" (WP-2 `isDirty`/`flush` retries the write; re-import is deduped by `imported_packages`), and "other multi-statement writes not atomic" (playlist delete and `moveItemToGroup` are single statements; duplicate/restore are renderer-driven sequences of separate calls by design).
- Not done here: the projector "which recording to show" decision test (renderer-bound; left open in ledger).
- Review: Blind Hunter skipped (mechanical wiring).
