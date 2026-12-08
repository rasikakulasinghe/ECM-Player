---
title: 'Windows app icon for the installer and installed app'
type: 'feature'
created: '2026-12-08'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The Windows build ships Electron's default icon. The app's own icons are in `icons/` but nothing uses them.

**Approach:** Point the packaging configuration at `icons/ecm-player.ico` so the installer, uninstaller and installed app show it, and update the Build and Deploy Guide to match.

</frozen-after-approval>

## Implementation Notes

- `build.win.signAndEditExecutable` stays `false` (AGENTS.md pitfall), so electron-builder will not write the icon into `ECM Player.exe`. `build/afterPack.cjs` writes it with `resedit`, a dependency of electron-builder 25 (installing `rcedit` was denied by the permission classifier, and turned out unnecessary).
- `win.icon` points at `icons/ecm-player.ico` directly; no copy under `build/`. The `icons/` folder gets committed.
- Files: `package.json`, `build/afterPack.cjs`, `icons/`, the Build and Deploy Guide.
- Verified with `electron-vite build` and `electron-builder --win --x64` into a scratch folder: app `.exe` holds all 10 icon sizes and keeps the asar integrity resource; app and installer show the new icon. Not installed on a clean PC.

## Review Triage Log

- low (deferred): `resedit` not declared in `devDependencies`; works through the lockfile, declaring it needs an npm install.
- low (patched): spec notes named `rcedit` and lacked verification.
- low (rejected): `dist/` still holds the old build; expected until the next release build.
- low (deferred): `.exe` version details still say Electron; predates this change.
- maybe-false, medium if true (deferred): no `app.setAppUserModelId`; a pinned shortcut may not group with the window.
- low (patched): Part 8 omitted `check:ffmpeg`.
- low (patched): `afterPack` troubleshooting row listed too few causes.
- low (patched): Part 4 omitted uninstaller and Apps entry.
- low (patched): icon cache advice was weak.
- low (rejected): `icons/README.txt` covers other toolchains; it is the supplied asset's own note.
- low (rejected): no steps to regenerate the `.ico` from the SVGs; no tooling exists and it is rarely needed.
- low (patched/deferred): Part 5 now mentions the hook; the AGENTS.md note is deferred.
