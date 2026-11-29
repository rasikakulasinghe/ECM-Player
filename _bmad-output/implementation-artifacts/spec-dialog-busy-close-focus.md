---
title: 'Block dialog close and keep focus while busy'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** While "Add videos" or an export is running, the backdrop, header ✕ and footer Cancel still close `AddVideosModal.tsx`/`ExportModal.tsx` mid-operation (only Escape was blocked). And in those dialogs and `NewFromFolderDialog.tsx`, disabling controls while busy drops focus from the pressed button to `<body>`, outside the panel's Tab trap and Escape handling.

**Approach:** Decision (user, 2026-11-29): block every close path while busy. Gate the backdrop click on the busy flag and disable ✕/Cancel while busy. Add a small shared hook, `lib/useKeepFocusWhileBusy.ts`, that moves focus to the (tabIndex=-1) panel when busy starts, unless an enabled element inside it already has focus. Make a press on the backdrop itself keep focus where it is (`preventDefault` on backdrop-target mousedown), so focus never reaches `<body>`, where App.tsx's global Escape could still close Export.

</frozen-after-approval>

## Implementation Notes
- New `lib/useKeepFocusWhileBusy.ts` (layout effect; checks `:disabled`), used by AddVideos (`adding`), Export (`exporting`), NewFromFolder (`busy`); AddVideos/NewFromFolder panels got a `dialogRef`.
- Backdrop: click gated on the busy flag; `onMouseDown` on the backdrop target itself calls `preventDefault` so focus stays in the dialog. ✕/Cancel `disabled` while busy.
- From review: every input in AddVideos (search, checkboxes) and Export (playlist checkboxes, Hide patient names, Change…) is disabled while busy; panels carry `aria-busy`.
- Ledger: removed the busy-close and busy-focus-loss entries; added AddVideos missing-catch entry.

## Review Triage Log

- BH1 `useEffect` runs after paint -- low, patched (`useLayoutEffect`).
- BH2 focus not restored to a control when busy ends -- low, rejected: Tab from the focused panel reaches its first control.
- BH3 Export result view drops focus to body -- false: focus was moved to the panel when export started, and the panel persists into the result view.
- BH4 inputs still usable while busy (Hide patient names mid-export looks applied) -- medium, patched.
- BH5 no `aria-busy` -- low, patched.
- BH6 hook doesn't enforce panel tabIndex -- low, rejected: all three panels have it.
- BH7 `.disabled` misses fieldset/inert -- low, patched (`:disabled`); no fieldsets/inert in these dialogs.
- BH8 RelinkDialog same gap -- covered by the existing other-overlays entry.
- BH9 backdrop markup duplicated, suggest shared component -- low, rejected (refactor).
- BH10 AddVideos no catch -- medium, pre-existing, deferred.
- BH11 no tests -- rejected here; DOM-bound, outside the planned Vitest pure-logic scope.
