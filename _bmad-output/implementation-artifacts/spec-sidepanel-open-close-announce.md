---
title: 'Announce SidePanel open/close to assistive tech'
type: 'bugfix'
created: '2026-11-28'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Opening/closing `SidePanel` via a `SideRail.tsx` rail item moves no focus and announces nothing live — a keyboard/screen-reader user only discovers the new `role="region"` landmark by separately invoking landmark/rotor navigation after activating the toggle.

**Approach:** Add a visually-hidden `role="status"`/`aria-live="polite"` region in `SideRail.tsx` (which stays mounted regardless of panel state, unlike `SidePanel` which unmounts when closed) that announces "`<Label>` panel opened"/"closed" on toggle. Deliberately do not move focus into the panel: SideRail's toggle buttons already use the WAI-ARIA disclosure pattern (`aria-expanded`/`aria-controls`), which calls for focus to stay on the activating button rather than jump to the revealed region — and `SidePanel` has no internal close control that would need focus restored back to the rail button.

</frozen-after-approval>

## Implementation Notes

- `src/renderer/src/components/SideRail.tsx`: added a visually-hidden `role="status"` `<span>` with an `announcement` string state, updated by a `useEffect` keyed on `[panelOpen, sideTab]` that skips its first run (so nothing announces on initial mount).
- Distinguishes a true closed→open transition ("`<Label>` panel opened") from switching tabs while already open ("Showing `<Label>` panel"), via a `prevPanelOpenRef`, so screen-reader users aren't told a panel "opened" when it was open the whole time.
- Used `role="status"` alone (it implies `aria-live="polite"`/`aria-atomic="true"` per the ARIA spec; an explicit `aria-live="polite"` would be redundant) and the `clip-path: inset(50%)` visually-hidden technique (plus `white-space: nowrap`) rather than the legacy `clip: rect(...)` recipe.
- Typecheck: `npx tsc --noEmit -p tsconfig.web.json` passes clean.

## Review Triage Log

- Re-announcing identical text back-to-back might not trigger speech on some screen readers — checked against `togglePanel`'s reducer: `(panelOpen, sideTab)` maps injectively to the announcement string (unique label × opened/closed), and the effect only fires when that tuple actually changes, so two consecutive announcements can never be textually identical. **rejected** (false, disproved by the state machine).
- `role="status"` already implies `aria-live="polite"`/`aria-atomic="true"`; the explicit `aria-live="polite"` was redundant. **patch**: removed it.
- Ambiguous wording when switching tabs with the panel already open ("opened" implied a fresh open). **patch**: added `prevPanelOpenRef` to say "Showing `<Label>` panel" for a same-open tab switch.
- Visually-hidden CSS used the legacy `clip: rect(0 0 0 0)` recipe. **patch**: switched to `clip-path: inset(50%)` + `white-space: nowrap`.
- Unnecessary `eslint-disable-next-line react-hooks/exhaustive-deps` — both deps were already listed; `ITEMS` is a module constant and `setAnnouncement` is a stable setter, neither needing to be in the array, so the rule wouldn't have flagged this effect. **patch**: removed the comment (also no longer needed after reshaping the effect body).
- `fileListPosition === 'left'` puts `FileListPanel` between `SideRail` and `SidePanel` in DOM order, so natural Tab order doesn't reach the panel next in that layout — real, pre-existing, not caused by this spec (which only added the announcement). **defer** (logged).
- `SidePanel` has no internal close control and isn't wired into `App.tsx`'s global Escape chain — real, pre-existing. **defer** (logged).
- The Setup button's `aria-haspopup`/`aria-expanded` toggle (opens `SettingsModal`) has the same discoverability gap but gets no live-region coverage here — out of this spec's named scope (`SidePanel`/rail items only); `SettingsModal` opening a true modal dialog (once it gets `role="dialog"`/`aria-modal`, already a separately logged deferred item) would get discoverability for free from focus-move + dialog role, which is the correct pattern for that case rather than a live-region announcement. **rejected** (covered by the existing `SettingsModal` dialog-semantics deferred entry, not a gap in this fix).

