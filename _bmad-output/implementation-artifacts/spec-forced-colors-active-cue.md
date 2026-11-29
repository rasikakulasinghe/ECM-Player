---
title: 'Forced-colors active cue and ARIA vocabulary notes for rail/tabs'
type: 'chore'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** (1) In Windows High Contrast (forced colors), Chromium replaces the native rail `<button>`s' author background/color, wiping the active rail item's tint; the same applies to the active main tab. (2) The deliberate difference between TabBar's tablist semantics and SideRail's nav/aria-current semantics is recorded only in the deferred-work ledger, where a future editor won't see it.

**Approach:** (1) Add an `@media (forced-colors: active)` rule in `theme.css` giving the active rail item (`aria-current="page"`) and any selected `role="tab"` a `Highlight` outline. Outlines survive forced colors and need no `forced-color-adjust: none` override. (2) Move the vocabulary note into short code comments in `TabBar.tsx` and `SideRail.tsx`, and drop both ledger entries.

</frozen-after-approval>

## Implementation Notes
- `theme.css` `@media (forced-colors: active)`: inset `Highlight` outline on `[data-rail-item][aria-current='page']`, any selected `role="tab"` in a tablist (main + Settings sections), and `button[aria-pressed='true']` (drawing toolbar, Settings choices); `:focus-visible` on those gets an outer `CanvasText` ring so focus stays distinguishable from "active".
- `SideRail.tsx` rail buttons carry `data-rail-item` (CSS hook, not tied to the nav's label); ARIA-vocabulary notes added as comments in `TabBar.tsx` and `SideRail.tsx`.
- Not verified in an actual High Contrast session (unavailable here); outlines are honoured in forced colors per spec.

## Review Triage Log

- BH1 forced-colors outline masked the focus ring on active items -- medium, patched (outer `CanvasText` focus ring).
- BH2 tab selector also hits Settings tabs; comment said "main tab" -- low, patched (comment now states scope; intended).
- BH3 selector coupled to nav aria-label -- low, patched (`data-rail-item`).
- BH4 `aria-pressed` toggles (draw toolbar) have the same tint-only cue -- medium, patched (added to rule).
- BH5 ledger entries not removed -- false: done at commit time.
- BH6 TabBar lacks arrow keys/roving tabindex/tabpanel -- medium, pre-existing, deferred; comment softened.
- BH7 duplicated rationale in two comments -- low, rejected.
- BH8 comment overstated what forced colors remove -- low, patched (reworded).
- BH9 no forced-colors test -- rejected (no browser test harness; Vitest scope is pure logic).
