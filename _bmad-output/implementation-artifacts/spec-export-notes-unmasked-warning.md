---
title: 'Export dialog: warn that notes and bookmark text are not masked'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

With Hide patient names on and notes or bookmarks included, the Export dialog must say that their free text goes out as written. Source: deferred-work ledger (A-11 remainder).

</frozen-after-approval>

## Implementation Notes

- `Playlists/ExportModal.tsx`: a `role="note"` line under the Hide patient names switch, shown only when it is on and Video notes or Bookmarks is ticked.
- Review: Blind Hunter skipped (one conditional line of copy).
