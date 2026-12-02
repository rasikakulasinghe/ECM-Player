---
title: 'WP-8: Renderer drawings, navigation and state'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

Fix BUG-REVIEW WP-8: A-61..A-65, E-81..E-88, E-54, E-55, V-6.

</frozen-after-approval>

## Implementation Notes

- A-61: `setTab` runs the Stage navigation guard (Save / Discard / Cancel) when leaving the Player. A-63: the resume seek is `{ recordingId, seconds }` and only applies to that recording (`consumeResumeSeek(id)`). A-64: a slow playlist answer no longer overwrites a newer selection; `selectPlaylist` reports a failure as a toast. E-81: a failed annotation re-read keeps the current annotation. E-82: toasts have ids. E-83: Play all stays at the same queue position when the playing item is removed.
- A-62: `annotationDiff.snapshotSaved`/`shapesNotInSnapshot` (tested); Stage remembers what a not-in-place save wrote, so those shapes are no longer "unsaved" for the leave prompt / Play all.
- E-84: undoing an on-screen capture selects the next item with its patient, or clears patient, annotation and notes too. E-85: the compare chooser's playlist list uses the playlist's own `Recording` objects (linked-folder-only files included). V-6: chooser thumbnails use `thumbVersion`.
- E-86/E-87: linked compare ignores non-finite durations; `compareRules.linkApplies` (tested): link only when both sides are videos.
- E-88: `lib/reportFailure.ts` shows a toast for playlist actions that reject (Playlists header and tree). A-65: startup loads run independently; failures show one toast.
- E-54/E-55: Bookmarks note box and VideoNotes use drafts with a debounced save; a pending save runs once on unmount, is cancelled on delete, and Undo restores the typed text.
- Review: Blind Hunter skipped. UI behaviour (tab-leave prompt, drafts) was not exercised in a live window.
