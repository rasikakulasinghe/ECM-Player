<!-- bmad:context -->
<!-- Verified 2026-12-07 against eebfe92. Managed by bmad-project-context; edits inside this block are replaced on refresh. Keep anything you want preserved outside the markers. -->

## ECM Player

Cardiac video review desktop app: browse patient folders, play/transcode recordings, bookmark and annotate, and organize playlists. Electron (electron-vite) + React 18 renderer, TypeScript throughout, zustand for renderer state. Intended behaviour is the user guide, `resource docs/ECM Player — User Introduction.md` (specs and commits cite its sections as "guide §N"; PDF alongside). Architecture decisions ("AD-N") are in `_bmad-output/planning-artifacts/architecture/architecture-ECM-Player-2026-11-28/ARCHITECTURE-SPINE.md`; specs and the deferred-work ledger are in `_bmad-output/implementation-artifacts/`.

## Policy

- Never add telemetry, analytics, or any network call that could transmit patient or assessment data off the device — it stays in the local SQLite file only.

## Where things are

- Main process: `src/main/` — `db.ts` (SQLite), `ffmpeg.ts` (probe/transcode/thumbnail), `scan.ts` (library folder scan), `import.ts` (assessment package import), `ipc/*.ts` (one file per IPC domain, registered in `ipc/index.ts`).
- Renderer: `src/renderer/src/` — components in `components/`, state in `state/store.ts`.
- Shared contract: `src/shared/types.ts` — also where the renderer-to-main API surface (`PreloadApi`) is declared.
- Bug IDs (A-N, E-N, V-N, UI-N, D-N) are in `BUG-REVIEW.md`, grouped into work packages (WP-n) to fix one per session; an item without a `FIXED` marker is open. Its line numbers are as of `2262c71` or older, so re-check them. After fixing one, mark the item `**FIXED (<sha>)**` there in a separate `docs:` commit.
- Windows installer (`npm run dist`; config in `package.json` `build`): read `resource docs/ECM Player — Build and Deploy Guide.md` before changing or running it.

## Running and verifying

- `npm test` (Vitest) does not typecheck — also run `npm run typecheck` before calling work done.

## Conventions that differ from defaults

- Renderer never calls `ipcRenderer` directly — all main↔renderer calls go through `window.api` (`src/preload/index.ts`), typed by `PreloadApi` in `src/shared/types.ts`. Adding a call means updating that type, the preload binding, and the handler in `src/main/ipc/`.
- The projector window loads `src/preload/projector.ts`, a reduced `window.api`. A call made from `ProjectorWindow.tsx` or anything it renders must also be added there (and to `ProjectorApi` in `src/shared/types.ts`); typecheck catches an omission in `ProjectorWindow.tsx` itself, but not in components it renders. Expose only what the projector needs, since an audience sees that window.
- Window and projector control handlers must reject senders other than the main window (`fromMainWindow` in `src/main/index.ts`, `fromMain` in `ipc/projector.ts`).
- DB is sql.js (WASM), not better-sqlite3 — this machine has no native (node-gyp) build toolchain. It's an in-memory database persisted atomically to disk after every write (`src/main/db.ts`); don't swap it for a native driver. Run multi-statement writes inside `getDb().transaction(fn)` with a synchronous `fn` (an async one is refused), so they persist all-or-nothing.
- Never write an output file in place: write a temp file, then rename it — use `writeFileViaTemp` / `copyViaPart` in `src/main/partFiles.ts` where they fit (`<final>.part` for a new file, a hidden `.tmp` beside the target for an overwrite). Outputs in folders the app doesn't own (converter copies, exports, captures) also register with `src/main/partials.ts`, which those helpers do, so a crash leaves nothing half-written.
- Run ffmpeg/ffprobe only through `src/main/ffmpeg.ts` with `execOptions(kind)` / `quiet()` from `ffmpegExec.ts`. A bare `execFile` overflows its buffer or hangs.
- Patient names shown on screen or leaving the app (projector, exports, converter output names) go through `src/shared/patientMask.ts` when Hide patient names / De-identify is on. Real paths stay unmasked in the data used to open, convert or export files.
- Tests are unit tests of pure logic only: colocated `src/**/*.test.ts`, `node` environment, no jsdom/React Testing Library/Electron. To test behaviour, extract the logic into a pure module (`src/renderer/src/lib/`, `src/shared/`, or an Electron-free file beside its caller in `src/main/`, as in `dbWrap.ts`) and test that.

## Known pitfalls

- Keep `"signAndEditExecutable": false` in `package.json` `build.win` — the installer build failed with an error without it.
- Keep the `afterPack` hook (`build/afterPack.cjs`): because of the setting above, it alone puts the app icon and the product/company details into `ECM Player.exe`. Without it the installed app silently shows Electron's.

<!-- /bmad:context -->
