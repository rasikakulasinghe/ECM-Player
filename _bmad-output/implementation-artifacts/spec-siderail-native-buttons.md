---
title: 'SideRail native button elements'
type: 'refactor'
created: '2026-11-28'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `SideRail.tsx`'s 4 rail items and the "Setup" item are `div[role="button"]` with hand-rolled `onKeyDown` Enter/Space activation instead of native `<button>` elements, duplicating keyboard-activation logic that a real button gets for free.

**Approach:** Change all 5 to native `<button type="button">` elements, dropping `role="button"`, `tabIndex={0}`, and the `onKeyDown` handlers (native buttons handle Enter/Space and focusability on their own); keep all existing ARIA attributes, `onClick` handlers, and visual styling, adding `border: 'none'` (and explicit `background: 'transparent'` on the Setup button, which previously relied on the div default) so the native button chrome doesn't change their appearance.

</frozen-after-approval>

## Implementation Notes

- Converted all 5 items (4 rail items + Setup) from `div[role="button"]` to `<button type="button">`, dropping `tabIndex`/`role`/`onKeyDown` and adding `border: 'none'`.
- Changed the label-text wrapper under each button from `<div>` to `<span style={{ display: 'block', ... }}>` -- `<button>`'s content model only permits phrasing content, and a nested `<div>` (flow content) is invalid there even though Chromium's forgiving parser renders it.
- Removed the now-redundant inline `cursor: 'pointer'` on both button style objects -- `theme.css` already applies `button { cursor: pointer }` globally.
- Noted but not changed: native `<button>` activates Space on `keyup` (and suppresses page scroll on `keydown`), vs. the old hand-rolled handler's `keydown` activation -- an intentional, correct side effect of using the native element, not a regression.
- Typecheck: `npx tsc --noEmit -p tsconfig.web.json` passes clean.

## Review Triage Log

- Label `<div>` nested inside `<button>` is invalid per the HTML content model (button only permits phrasing content) — real, caused by this change. **patch**: changed to `<span style={{ display: 'block' }}>`.
- Redundant inline `cursor: 'pointer'` now that native buttons + the global `button` CSS rule already set it — real, trivial, matches this refactor's own goal of removing now-unnecessary hand-rolled styling. **patch**: removed from both buttons.
- Native `<button>` is a form control subject to CSS Forced Colors (Windows High Contrast), which could override the active-item tint and Setup's transparent background; the old `div` was unaffected. Real and caused by this change, but the correct fix depends on testing in forced-colors mode (not available here) and overriding forced colors is itself a debatable accessibility trade-off. **defer** (logged).
- Native Space-key activation fires on `keyup` vs. the old handler's `keydown` — not a defect, an intentional and correct side effect of using the native element. **rejected** (not a defect, documented above).
- No explicit `fontSize` on the `<button>` itself (relies on nested elements for their own font-size) — real only hypothetically, since every current label is already wrapped in an element with its own explicit `fontSize`; nothing today is affected. **rejected** (low, speculative, no current impact).

