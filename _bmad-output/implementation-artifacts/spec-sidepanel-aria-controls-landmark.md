---
title: 'Link SideRail triggers to SidePanel via aria-controls, give SidePanel a landmark'
type: 'bugfix'
created: '2026-11-28'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `SideRail.tsx`'s 4 rail items (`src/renderer/src/components/SideRail.tsx`) toggle `SidePanel` (`src/renderer/src/components/SidePanel/index.tsx`) open/closed, but nothing programmatically links a rail item to the panel content it reveals, and the panel's root `<div>` has no role, landmark, or accessible name — it's an unmarked `<div>` that fully mounts/unmounts (`if (!panelOpen) return null`). Assistive-tech users navigating by landmark can't find it, and nothing announces which view ("Search", "Bookmarks", "Video notes", "Lists") is showing.

**Approach:** Give the `SidePanel` wrapper `id="side-panel-content"`, `role="region"`, and an `aria-label` that names the active view ("Search panel" / "Bookmarks panel" / "Video notes panel" / "Lists panel"), via a small per-tab label map local to that file. On each `SideRail.tsx` rail item, add `aria-controls="side-panel-content"` only when that item is active (same condition already used for `aria-current`/`aria-expanded`), so the controls relationship only claims to exist while the content is actually rendered. No change to the 4 inner panel components (`Search.tsx`, `Bookmarks.tsx`, `VideoNotes.tsx`, `Lists.tsx`) or to `TabBar.tsx`. Full live-announcement of open/close transitions is a further enhancement not pursued here — the landmark + accessible name already lets AT users locate and identify the panel.

</frozen-after-approval>

## Implementation Notes

- `src/renderer/src/components/SidePanel/index.tsx` -- exported `SIDE_PANEL_CONTENT_ID = 'side-panel-content'`, added a `PANEL_LABELS` map keyed by `SideTab`, and set `id`/`role="region"`/`aria-label` on the panel wrapper `<div>` (label switches with the active `sideTab`).
- `src/renderer/src/components/SideRail.tsx` -- imported `SIDE_PANEL_CONTENT_ID` from `./SidePanel` and added `aria-controls={active ? SIDE_PANEL_CONTENT_ID : undefined}` to each rail item, alongside the existing `active`-conditioned `aria-current`/`aria-expanded`.
- No changes to `Search.tsx`/`Bookmarks.tsx`/`VideoNotes.tsx`/`Lists.tsx` or `TabBar.tsx`, per Intent.
- Verified with `npx tsc -p tsconfig.web.json --noEmit` -- clean, no type errors.
- Review pass (Blind Hunter) found the `PANEL_LABELS` map duplicated the tab names already in `SideRail.tsx`'s `ITEMS[].label`, with no single source of truth. **Patched**: replaced `aria-label`/`PANEL_LABELS` with `aria-labelledby`, exported `sideRailItemId(tab)` from `SidePanel/index.tsx`, gave each rail item that `id`, and pointed the region's `aria-labelledby` at the active item's id — the rail button's own visible text is now the one and only source of the region's accessible name.
- Re-verified with `npx tsc -p tsconfig.web.json --noEmit` after the review-driven fix -- clean, no type errors.

## Review Triage Log

- `medium` -- `PANEL_LABELS` hand-duplicated tab names already defined in `SideRail.tsx`'s `ITEMS[].label`, risking silent desync on a future rename. **Patched**: switched to `aria-labelledby` referencing each rail item's own `id` (via new `sideRailItemId()` helper), removing the duplicate map entirely.
- `low`, rejected -- "no focus movement or live-region announcement when the panel opens." Real, but the frozen Intent explicitly scoped this spec to the landmark + `aria-controls` link and named live-announcement as a further enhancement not pursued here; not a regression this spec introduced. Logged to `deferred-work.md` as a distinct follow-up.
- `low`, rejected -- "Settings button has no analogous `aria-expanded`/`aria-controls`/`aria-haspopup`." Real and same bug class, but pre-existing (the Settings button and its modal were untouched by both this spec and the prior SideRail spec) and out of this spec's named scope. Logged to `deferred-work.md`.
- `low`, rejected -- "no regression test for the new wiring." Consistent with this project's pre-existing, previously-accepted convention of no test framework anywhere in its history.
- `low`, rejected -- "spec status `in-progress`/`review_loop_iteration: 0` inconsistent with finished Implementation Notes." Intended oneshot sequencing — status is set to `done` only at this Finalize step, not a real inconsistency.
- `low`, rejected -- "new spec file was untracked, would be excluded from a plain `git add` of modified files." Procedural note, not a code defect — the spec file is staged explicitly alongside the code changes at the Commit step below.
- `low`, rejected -- "landmark's accessible name ('Search panel', etc.) is redundant with the adjacent button's own label." Cosmetic naming preference with no clear improvement on offer; also moot now that the label is sourced via `aria-labelledby` from the rail button's own visible text rather than a separate string.
