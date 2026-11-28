---
title: 'Fix SideRail ARIA semantics: nav + aria-current instead of mismatched tablist/tab'
type: 'bugfix'
created: '2026-11-28'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `SideRail.tsx`'s side-panel switcher uses `role="tablist"`/`role="tab"`/`aria-selected` (from `src/renderer/src/components/SideRail.tsx:27-66`), but it does not behave like ARIA tabs: clicking the active item closes the panel entirely (`togglePanel` in `src/renderer/src/state/store.ts:339-340`), leaving zero items selected — something the ARIA Tabs pattern forbids (exactly one tab must always be selected). There is also no roving tabindex/arrow-key navigation and no associated `tabpanel` (`SidePanel/index.tsx` renders plain, unmarked content). Investigation confirmed `TabBar.tsx` does NOT share this problem — `setTab` always leaves exactly one of its 3 sections selected, so its existing `role="tab"`/`aria-selected` pairing is correct and is left unchanged.

**Approach:** Convert `SideRail.tsx`'s rail from the mismatched tablist/tab pattern to a navigation landmark: wrap the rail in `<nav aria-label="Side panel">` (dropping `role="tablist"`/`aria-orientation`), give each item `role="button"` (it still performs a toggle action) and set `aria-current="page"` only on the item that is both the active `sideTab` and has `panelOpen` true, omitting the attribute otherwise. Keep existing click/keydown (Enter/Space) handlers, styling, and badge rendering unchanged. `TabBar.tsx` is out of scope — no change.

</frozen-after-approval>

## Implementation Notes

- `src/renderer/src/components/SideRail.tsx` -- changed outer container from `<div role="tablist" aria-orientation="vertical" aria-label="Side panel">` to `<nav aria-label="Side panel">`; changed each rail item from `role="tab" aria-selected={active}` to `role="button" aria-current={active ? 'page' : undefined}`. Click/keydown handlers, styling, and badges unchanged.
- `TabBar.tsx` left untouched per Intent — its `setTab` always leaves exactly one of 3 sections selected (`src/renderer/src/state/store.ts:272-273`), so `role="tab"`/`aria-selected` is correct there.
- Verified with `npx tsc -p tsconfig.web.json --noEmit` -- clean, no type errors.
- Review pass (Blind Hunter) found the rail items' self-closing toggle behavior (clicking the active item closes the panel) makes them a disclosure pattern, not purely a "current page" indicator — added `aria-expanded={active}` alongside `aria-current` on each rail item so assistive tech gets both "which view" and "is it open" state.
- Review pass found that promoting the outer container to `<nav aria-label="Side panel">` turned a pre-existing minor mislabel (the unrelated "Setup" button sharing the same `aria-label="Side panel"` container) into an actual landmark-navigation mislabel. Restructured: the outer layout `<div>` now wraps a `<nav aria-label="Side panel">` containing only the 4 rail items, with the spacer and "Setup" button as siblings outside the `nav`, preserving the original visual layout (same gap/flex values at both levels).
- Re-verified with `npx tsc -p tsconfig.web.json --noEmit` after the review-driven fixes -- clean, no type errors.

## Review Triage Log

- `medium` -- `aria-current` alone mischaracterizes the rail items as pure "current page" indicators when they're actually self-closing disclosure toggles (clicking the active item closes the panel, removing its own current-ness). **Patched**: added `aria-expanded={active}` alongside `aria-current`.
- `medium` -- Promoting the container to a real `<nav>` landmark pulled the unrelated "Setup" (opens Settings) button into a landmark labeled "Side panel," which AT users navigating by landmark would find mislabeled. **Patched**: moved "Setup" and the spacer outside the `<nav>`, keeping only the 4 side-panel-view items inside it.
- `false` -- "spec status `in-progress` is stale/inconsistent with Implementation Notes describing finished work." This is the intended oneshot workflow sequence: status stays `in-progress` through implementation and review, and is set to `done` only at this Finalize step — not an inconsistency.
- `low`, rejected -- "no `aria-controls`/tabpanel wiring between rail items and `SidePanel`" and "`SidePanel` has no role/landmark/live region." Both real and pre-existing (not introduced by this patch; `SidePanel/index.tsx` was untouched), and the frozen Intent's Approach never committed to wiring that association — only to fixing the mismatched tablist/tab roles. Deferred rather than patched since the fix spans a second file and a broader panel-semantics decision beyond this spec's scope.
- `low`, rejected -- "rail items are `div[role=\"button\"]` with hand-rolled Enter/Space handling instead of native `<button>`." Pre-existing pattern (unchanged by this diff, and shared by the untouched "Setup" button); a native-element refactor across the rail is a broader change than this fix's footprint.
- `low`, rejected -- "no automated test guards the new `role=\"button\"`/`aria-current` markup." Consistent with this project's pre-existing, previously-accepted convention of no test framework anywhere in its history (see `deferred-work.md`).
- `low`, rejected -- "`tsconfig.*.tsbuildinfo` tracked and diffed, not gitignored." Real but pre-existing and unrelated to this change (already modified in the working tree before this spec started); not this spec's concern to fix.
- Noted, not a defect -- "`TabBar.tsx` and `SideRail.tsx` now use two different ARIA vocabularies (`role=\"tab\"`/`aria-selected` vs `nav`/`role=\"button\"`/`aria-current`) for visually similar active-state controls." Intentional and correct per this spec's own investigation (`TabBar`'s `setTab` always leaves exactly one tab selected; `SideRail`'s `togglePanel` can deselect all) — logged to `deferred-work.md` as a note so a future pass doesn't "fix" one to match the other incorrectly.
