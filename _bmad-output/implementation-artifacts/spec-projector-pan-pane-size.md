---
title: 'Projector mirrors the same zoomed region on a different-size pane'
type: 'bugfix'
created: '2026-12-01'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The Stage and the compare right side send their zoom pan to the projector as raw CSS px measured in the app's pane, and the projector applies those px to its own, differently sized pane. So when the panes differ in size, a zoomed view shows a different region on the projector than in the app (deferred-work entry from spec-compare-right-side-magnifier-brightness).

**Approach:** Send pan in the recording's native media pixels: the app divides its CSS-px pan by the media's on-screen scale in its own pane. The projector multiplies it by the media's on-screen scale in its own pane (measured with a ResizeObserver). Both are done for the main side and the compare right side. The app also re-pushes the sync when its pane resizes, so a resize while paused keeps the projector in step.

</frozen-after-approval>

## Implementation Notes

- New pure module `src/renderer/src/lib/projectorPan.ts` (+ test): `mediaDisplayScale(pane, mediaW, mediaH, upscale)` gives the on-screen scale of 1 native px ("contain" fit; `upscale: false` caps it at 1). That mirrors `max-width/max-height: 100%` on the main side's `<video>`/`<img>`, which never enlarge small media. The compare side uses `width/height: 100%` + `object-fit: contain`, which does enlarge them. `panToMedia` / `panFromMedia` do the conversion; an unknown media size or an empty pane gives scale 1, so the pan passes through unchanged.
- `ProjectorSyncPayload.pan` and `compare.view.pan` are now documented as native media px. It is an ephemeral IPC payload, so nothing is stored and there is nothing to migrate.
- Stage: the sync push converts `pan` with `stageContainerRef`'s rect and `mediaSize` read when the push is sent, and a ResizeObserver on that container re-pushes while the projector is open. ComparePanel: `getMirror()` converts `view.pan` with its surface rect and `mediaSize` when it is called.
- ProjectorWindow: both panes measure themselves and convert back before applying `translate()`.
- After review: ComparePanel re-pushes the mirror when its own surface resizes (ResizeObserver → `onMirrorChange`); the projector measures its panes in `useLayoutEffect`, using the content box; the tests now use computed scales and cover the capped (small-media) cases.

## Review Triage Log

- Fallback scale 1 sends unconverted px while size unknown — low, rejected: the pan is reset to 0 whenever media/recording resets, so a non-zero unconverted pan only shows for a transient frame before metadata.
- Stage capped scale vs `computeFitScale` disagree — maybe-false (medium if true), deferred: a pre-existing drawing-alignment question for small media. The pan conversion here matches the actual CSS display.
- Compare surface resize without Stage resize leaves stale pan — medium, patched (ResizeObserver on the compare surface).
- Senders use border box, projector content box — low, rejected: no sender pane has a border; projector's own border is why it uses the content box.
- One wrong frame before projector measures — low, patched (`useLayoutEffect`).
- `panToMedia` has no zero/NaN guard — low, rejected: only fed by `mediaDisplayScale`, which never returns 0/NaN.
- Tests miss capped cases / hardcode 0.5 — low, patched.
- `stagePaneTick` could be a pane-size hook; observer lost on container remount — low, rejected: the stage container is always mounted.
- Unbranded `Point` for media-px pan — low, rejected: two producers, both converted; documented on the type.
