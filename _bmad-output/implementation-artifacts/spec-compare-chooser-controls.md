---
title: 'Compare side by side: chooser window and compare buttons'
type: 'feature'
created: '2026-11-30'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §7 describes a Compare side by side window with:
- **Look in:** Suggested, Playlists, Patients and This PC.
- **Search** over names, IDs, dates, notes and folders.
- **Filters:** Echo / Cath and Images / Videos.
- **A preview** that warns about differences.
- **Choosing:** double-click, Enter or the button.

It also describes compare buttons: Linked/Unlinked, Swap, a two-arrows "pick again for the right side" control, an Active tag, Esc to close, and clicking a side to make it active. Today there's only a `<select>` limited to the same patient, and `L` gives only a toast.

**Approach:**
- **Pure helpers (tested):** `lib/compareChooser.ts` holds candidates, suggestions, filters and difference warnings.
- **Store:** `compareChooser` state.
  - `toggleCompare` opens the chooser instead of an empty pane.
  - `chooseCompareRecording` puts the chosen file on the right.
  - `swapCompare` goes through `selectRecording`, so unsaved drawings still prompt.
- **Chooser:** a new `CompareChooser.tsx` modal.
  - This PC uses the existing "Browse this PC…" import, which adds files to the library and marks them ON THIS PC.
- **Compare header:** Linked toggle (`aria-pressed`), Swap, Close compare. The right side gets a ⇆ re-pick button.
- **Active side:** Active tags on both sides; clicking a side makes it active. Esc closes compare (last layer, never under a dialog).
- **Multi-select in the file list:** opening two files goes straight to compare.

**Left for slice 2 (ledger):**
- per-side drawing and projector mirroring of both sides
- separate play bars per side when unlinked
- drag-drop from Explorer, the add-to-patient prompt on close, and "Choose folders…"

</frozen-after-approval>

## Implementation Notes
- `lib/compareChooser.ts` (tested): candidates, Suggested (same patient other dates first, then recent; never the left file), search incl. note text, Echo/Cath + Images/Videos filters, difference warnings (patient, kind, fps ≥0.5, study type).
- `CompareChooser.tsx` modal: Look in nav, search, filters (reset on open; playlists re-read), listbox with arrows/Enter/double-click (aria-activedescendant, scroll into view; hidden picks can't be confirmed), debounced preview (thumbnail first), warnings, This PC browse (ON THIS PC label).
- Store: `compareChooser`, `openCompareChooser`, `chooseCompareRecording`, `swapCompare` (via selectRecording/guard); `toggleCompare` needs a left recording, opens the chooser, and its close also clears the chooser.
- Compare header: Linked toggle (disabled when empty), Swap, Close compare; ⇆ re-pick on the right (only when filled); Active tags + labelled right region; clicking a side activates it; Esc closes compare as App.tsx's last Escape layer; stage shortcuts ignored under any modal.

## Review Triage Log

- BH1 stage shortcuts behind the chooser / Ctrl+D leaves chooser up -- medium, patched.
- BH2 Esc-close ahead of lighter layers -- medium, patched (moved to App.tsx chain end).
- BH3 preview transcodes per arrow press -- medium, patched (debounce + thumbnail).
- BH4 hidden pick confirmable / no scroll / no activedescendant -- low, patched.
- BH5 no different-patient warning -- medium, patched.
- BH6 state not fresh on open -- low, patched (pcRecordingIds kept deliberately within a session).
- BH7 Swap drops positions -- low, deferred to ledger.
- BH8 header controls with empty right side -- low, patched.
- BH9 chooser with nothing on the left -- low, patched.
- BH10 tests -- patched (helpers); store tests rejected.
- BH11 Active tag aria-hidden -- low, patched (region label).
