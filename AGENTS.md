<!-- bmad:context -->
<!-- Verified 2026-12-19 against 9b811dd. Managed by bmad-project-context; edits inside this block are replaced on refresh. Keep anything you want preserved outside the markers. -->

## ECM Player

Cardiac video review desktop app: browse patient folders, play/transcode recordings, bookmark and annotate, and organize playlists. Electron (electron-vite) + React 18 renderer, TypeScript throughout, zustand for renderer state, sql.js for storage. Intended behaviour is the user guide, `resource docs/ECM Player — User Introduction.md` (commits cite its sections as "guide §N"; PDF alongside).

## Policy

- Never add telemetry, analytics, or any network call that could transmit patient or assessment data off the device — it stays in the local SQLite file only.

## Where things are

- Main process: `src/main/` — `db.ts` (SQLite), `ffmpeg.ts` (probe/transcode/thumbnail), `scan.ts` (library folder scan), `import.ts` (assessment package import), `ipc/*.ts` (one file per IPC domain, registered in `ipc/index.ts`).
- Renderer: `src/renderer/src/` — components in `components/`, state in `state/store.ts`.
- Shared contract: `src/shared/types.ts` — also where the renderer-to-main API surface (`PreloadApi`) is declared.
- Changing `package.json` `build`, the installer, the app icon, or cutting a release? Read `resource docs/ECM Player — Build and Deploy Guide.md` first.
- Fixing an open finding (N/NT ids), or meeting a review code in a comment? See `resource docs/ECM Player — Architecture.md` §30 (open findings) and §27 (decisions D/ND, what the codes mean).

## Running and verifying

- Needs Node.js 22 LTS (stated in the README; `package.json` declares no `engines`).
- `npm test` (Vitest) does not typecheck — also run `npm run typecheck` before calling work done.
- `npm run dist` (Windows installer; config in `package.json` `build`) runs typecheck, tests and `check:ffmpeg` first, then builds.

## Conventions that differ from defaults

- Renderer never calls `ipcRenderer` directly — all main↔renderer calls go through `window.api` (`src/preload/index.ts`), typed by `PreloadApi` in `src/shared/types.ts`. Adding a call means updating that type, the preload binding, and the handler in `src/main/ipc/`.
- The projector window loads `src/preload/projector.ts`, a reduced `window.api`. A call made from `src/renderer/src/ProjectorWindow.tsx` or anything it renders must also be added there (and to `ProjectorApi` in `src/shared/types.ts`); typecheck catches an omission in `ProjectorWindow.tsx` itself, but not in components it renders. Expose only what the projector needs, since an audience sees that window.
- Window and projector control handlers must reject senders other than the main window (`fromMainWindow` in `src/main/index.ts`, `fromMain` in `ipc/projector.ts`).
- DB is sql.js (WASM), not better-sqlite3 — this machine has no native (node-gyp) build toolchain. It's an in-memory database persisted atomically to disk after every write (`src/main/db.ts`); don't swap it for a native driver. Run multi-statement writes inside `getDb().transaction(fn)` with a synchronous `fn` (an async one is refused), so they persist all-or-nothing.
- Never write an output file in place: write a temp file, then rename it — use `writeFileViaTemp` / `copyViaPart` in `src/main/partFiles.ts` where they fit (`<final>.part` for a new file, a hidden `.tmp` beside the target for an overwrite). Outputs in folders the app doesn't own (converter copies, exports, captures) also register with `src/main/partials.ts`, which those helpers do, so a crash leaves nothing half-written.
- Build any file or folder name from a recording, patient or user string with `safeNameSegment` in `src/shared/fileNameSlug.ts`; never write a local sanitizer — separate copies had drifted apart.
- Run ffmpeg/ffprobe only through `src/main/ffmpeg.ts` with `execOptions(kind)` / `quiet()` from `ffmpegExec.ts`. A bare `execFile` overflows its buffer or hangs.
- Patient names shown on screen or leaving the app (projector, exports, converter output names) go through `src/shared/patientMask.ts` when Hide patient names / De-identify is on. Real paths stay unmasked in the data used to open, convert or export files. `src/main/maskingCallSites.test.ts` checks renderer call sites by variable name only — it misses values passed under a neutral prop name and everything outside the renderer, so a passing test is not proof.
- Tests are unit tests of pure logic only: colocated `src/**/*.test.ts`, `node` environment, no jsdom/React Testing Library/Electron. To test behaviour, extract the logic into a pure module (`src/renderer/src/lib/`, `src/shared/`, or an Electron-free file beside its caller in `src/main/`, as in `dbWrap.ts`) and test that.

## Known pitfalls

- Keep `"signAndEditExecutable": false` in `package.json` `build.win` — the installer build failed with an error without it.
- Keep the `afterPack` hook (`build/afterPack.cjs`): because of the setting above, it alone puts the app icon and the product/company details into `ECM Player.exe`. Without it the installed app silently shows Electron's.
- Keep `ffmpeg-static` and `ffprobe-static` in `package.json` `build.asarUnpack` — `ffmpeg.ts` looks for the binaries in `app.asar.unpacked`. Packed inside the archive, playback, transcoding and thumbnails all fail in the installed app while `npm run dev` still works.
- Upgrade the bmad-loop skills with `bmad setup bmad-loop`, never `bmad-loop init --force-skills`: the `.claude/skills/` entries are junctions into `.agents/skills/` (BMAD v7) and init aborts on them ("Cannot call rmtree on a symbolic link"). When re-running `bmad-loop init`, pass `--no-skills`.
- `npm run dev` loosens the renderer CSP (`src/renderer/index.html`; inline/eval scripts, localhost connects — `electron.vite.config.ts`) and the build does not, so renderer code can work in dev and fail in the app. Check anything touching scripts, styles, URLs or fetches with `npm run preview`; never widen the CSP to a remote origin (see Policy).

<!-- /bmad:context -->
