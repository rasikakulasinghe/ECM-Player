- source_spec: `_bmad-output/implementation-artifacts/spec-compare-right-side-annotation-parity.md`
  summary: Guide §7 Compare leftovers (per-side drawing, Both with drawings, projector both sides, Swap positions, right-side label edit/drag, re-opening saved drawings, and magnifier/brightness on the active side shipped): Swap keeps positions but each side's unsaved drawings don't travel with their recording (and two prompts can appear in a row); This PC drag-drop from Explorer, the "add to a patient/playlist?" prompt on closing compare (picked files join the library on pick today), and "Choose folders…" for search.
  evidence: Narrowed on 2026-11-30 after spec-compare-right-side-annotation-parity.md.

- source_spec: `_bmad-output/implementation-artifacts/spec-export-v3-per-playlist-annotations.md`
  summary: Guide §14 "3 · Your data" still can't offer tags or player view settings: the app has neither per-recording tags nor saved per-recording view settings, so there is nothing to export (and Import's "Apply view settings" stays disabled). Build those features first, then add them to the v3 package (annotations, notes, bookmarks and per-playlist self-contained copies have shipped).
  evidence: Narrowed on 2026-11-30 after export v3.

- source_spec: `_bmad-output/implementation-artifacts/spec-compare-right-side-annotation-parity.md`
  summary: When the same annotated picture is open on both sides (or re-saved elsewhere), each side keeps its own loaded annotation, so one side's in-place Ctrl+S silently overwrites the other's saved drawings (no version check in library:saveAnnotatedFrame).
  evidence: ComparePanel reloads its annotation only on recording change/its own save; Stage's `annotation` only on selection/its own save; the main process overwrites unconditionally when compositedFromBase=true.

- source_spec: `_bmad-output/implementation-artifacts/spec-compare-right-side-magnifier-brightness.md`
  summary: The projector mirrors zoom pan as raw CSS px measured in the app's pane, so on a projector pane of a different size (main stage and compare right side alike) a zoomed view shows a different region than the app.
  evidence: Stage/ComparePanel store `pan` in surface px; ProjectorWindow applies `translate(pan)` unchanged to its own, differently sized pane.
