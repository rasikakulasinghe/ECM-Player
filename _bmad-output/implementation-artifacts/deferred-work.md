- source_spec: `_bmad-output/implementation-artifacts/spec-compare-chooser-controls.md`
  summary: Guide §7 Compare slice 2 still open (the chooser window, Linked toggle, Swap, re-pick, Active tags and Esc shipped): per-side independent drawing on the right side (`ComparePanel.tsx` has no DrawingLayer/shapes/toolbar) and "Both" capture of drawings; projector mirroring of both sides (`Stage.tsx` sync payload carries only the main stage); a separate small play bar for the left side when Unlinked; Swap keeping each side's playback position; This PC drag-drop from Explorer, the "add to a patient/playlist?" prompt on closing compare for picked files (today they join the library on pick), and "Choose folders…" for search.
  evidence: Narrowed on 2026-11-30 after spec-compare-chooser-controls.md.

- source_spec: `_bmad-output/implementation-artifacts/spec-export-v3-per-playlist-annotations.md`
  summary: Guide §14 "3 · Your data" still can't offer tags or player view settings: the app has neither per-recording tags nor saved per-recording view settings, so there is nothing to export (and Import's "Apply view settings" stays disabled). Build those features first, then add them to the v3 package (annotations, notes, bookmarks and per-playlist self-contained copies have shipped).
  evidence: Narrowed on 2026-11-30 after export v3.
