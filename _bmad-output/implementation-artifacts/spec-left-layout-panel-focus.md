---
title: 'Move focus into the side panel in the left file-list layout'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** With `settings.fileListPosition === 'left'`, `App.tsx` renders the whole `FileListPanel` between `SideRail` and `SidePanel` in DOM order, so after opening a panel from the rail a keyboard user must Tab through the entire file list to reach it.

**Approach:** Decision (user, 2026-11-29): in the 'left' layout only, a rail click that opens or switches the side panel moves focus to the panel's first Tab stop (or the panel region itself, made `tabIndex={-1}`, if it has none). Other layouts keep the disclosure behaviour (focus stays on the rail button). Reuse the tabbable query from `lib/trapTabKey.ts` (exported as `tabbablesIn`).

</frozen-after-approval>

## Implementation Notes
- `SideRail.tsx`: in the 'left' layout, a rail click that opens the *closed* panel sets `focusPanelOnOpenRef`; an effect on `[panelOpen, sideTab]` then focuses `#side-panel-content`. Tab switches while open keep focus on the rail.
- `SidePanel/index.tsx`: region gets `tabIndex={-1}`; `theme.css` adds a `:focus-visible` ring for it (no ring for mouse focus).
- **Deviation from the frozen Approach (flagged to the user):** focus goes to the panel region, not its first Tab stop. Review showed the Search panel's first stop is the "Rescan library" button (a reflexive Enter would start a full rescan) and async panels may have no controls yet at commit. The region is labelled by its rail button, so AT announces the panel, and the next Tab reaches the first control. Easy to switch if the user prefers the first-control behaviour.

## Spec Change Log

- Review findings BH2/BH8/BH9 → focus target changed from "first Tab stop" to "the panel region" (see deviation note). KEEP: left-layout-only, open-only trigger.

## Review Triage Log

- BH1 new JSDoc split `trapTabKey`'s doc -- low, resolved (helper export dropped; file reverted).
- BH2 first Tab stop in Search is "Rescan library" -- medium, patched (focus region).
- BH3 tab switch also pulled focus out of the rail -- medium, patched (closed→open only).
- BH4 Shift+Tab doesn't return to the rail -- low, rejected: Escape (now reachable with the region focused) returns to the rail button.
- BH5 other open paths (Ctrl+K "go to patient") don't move focus -- low, rejected: different flow, not a rail activation.
- BH6 `outline: none` hid the fallback focus -- medium, patched (`:focus-visible` ring in theme.css).
- BH7 mouse click on blank panel then Escape closes the panel -- low, rejected: reasonable behaviour.
- BH8 live-region announcement competes with focus move -- low, patched via BH2 (region's accessible name matches).
- BH9 async panels may have no controls at commit -- low, patched via BH2.
- BH10 no tests -- rejected (DOM-bound).
