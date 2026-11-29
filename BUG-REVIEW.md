# ECM Player — Full-Project Bug Review

- **Date:** 2026-11-29
- **Branch:** `feature/mockup-ui-refresh-batch-1`. This includes the uncommitted annotations-persistence work: `src/main/annotations.ts`, `src/main/ipc/annotations.ts`, and the edits to `db.ts`, `types.ts` and `preload`.
- **Scope:** the whole `src/` tree, about 12.5k lines.
- **Method:** `bmad-review` was run with three independent lenses:
  - **adversarial:** attacks on the design and security;
  - **edge-case-hunter:** paths through the code that nothing handles;
  - **verification-gap:** risky logic that no test covers.
- **Line numbers** refer to the working tree as reviewed.

Findings are not ranked, because the review method doesn't rank them. When more than one lens reports the same defect, the overlap is noted rather than removed, since agreement between lenses is a useful signal. These issues were checked by hand against the source: the import path traversal, the non-atomic DB write, the missing single-instance lock, `sandbox: false` with an unfiltered `openExternal`, the converter's `-y` overwrite, and the `encodeURI` file-URL problem. The other findings come from the reviewers and have not been re-checked one by one.

---

## Cross-lens hotspots (reported by 2–3 lenses)

| Area | Lenses | Findings |
|---|---|---|
| DB is overwritten in place with no atomic write, no backup and no transactions (`db.ts:90-110`) | adversarial, edge-case, verification-gap | A-3, A-5, E-1, E-2, E-4, E-22, V-7 |
| Import package path traversal (`import.ts:303-326`) | adversarial, edge-case | A-1, A-2, E-25 |
| ffmpeg cache serves partial or stale files; no `maxBuffer` or timeout (`ffmpeg.ts`) | adversarial, edge-case | A-6, A-7, E-5, E-6, E-7, E-8 |
| Converter overwrites with `-y`, shares global options, and Cancel doesn't stop a running job (`converter.ts`) | adversarial, edge-case | A-8, A-9, A-10, E-10, E-11, E-12 |
| DICOM jobs can't be resumed after a restart (`dicom.ts` / `converter.ts`) | adversarial, edge-case | A-22, E-14 |
| Anonymised imports merge into an unrelated patient; patients with the same name collide | adversarial, edge-case | A-12, A-13, E-26, E-27 |
| Re-importing a package duplicates notes and bookmarks | adversarial, edge-case, verification-gap | A-14, E-30, V-8 |
| Rescan overwrites probe data with NULL and never fixes `assessment_id` (`scan.ts`) | adversarial, edge-case | A-20, E-19, E-20 |
| Rescan imports the hidden `_annotated_base.png` files | edge-case, verification-gap | E-21, V-5 |
| Moving a playlist group into itself or a descendant creates a cycle (`playlists.ts:212-228`) | adversarial, edge-case | A-19, E-23 |
| `ensureRecordingForFile` races and hits a UNIQUE violation (`recordings.ts:95-108`) | adversarial, edge-case | A-21, E-18 |

---

## Adversarial lens (23 findings)

**A-1 — `src/main/import.ts:303-326`**
- **Problem:** The `manifest.checksums` keys come from an untrusted package and are joined into both the read path and the write path with no containment check. A key such as `media/../../…/Startup/evil.cmd` writes outside the import folder.
- **Fix:** `const dest = resolve(destRoot,'_media',rel); if (!dest.startsWith(resolve(destRoot)+sep)) continue;`. Apply the same check to the source path, and reject absolute keys and keys that contain `..`.
- **Consequence:** Opening a crafted package from a USB stick lets it write any file the user can write, including one that runs at startup.

**A-2 — `src/main/import.ts:170-174, 94-98`**
- **Problem:** `manifest.exportId` and `ref.fileName` are joined into paths without validation.
- **Fix:** Check `exportId` against a UUID regex. Require `fileName` to match `^playlists/[^\\/]+\.json$`.
- **Consequence:** Path traversal for creating directories and reading files outside the package.

**A-3 — `src/main/db.ts:90-94, 147`**
- **Problem:** The whole DB is rewritten in place with `writeFileSync` on every write. A crash, power loss or antivirus file lock leaves the file corrupt. On the next start, `new SQL.Database(...)` throws inside `whenReady`, nothing handles the error, and no window opens.
- **Fix:** Write to `.tmp`, fsync, then rename over the original, and keep a `.bak`. Fall back to the `.bak` when loading fails.
- **Consequence:** All bookmarks, notes, annotations, playlists and settings are lost, and the app won't launch.

**A-4 — `src/main/index.ts:50-59`**
- **Problem:** There is no `app.requestSingleInstanceLock()`. Each instance holds its own in-memory DB and overwrites the whole file.
- **Fix:** `if (!app.requestSingleInstanceLock()) app.quit()`, and focus the existing window on `second-instance`.
- **Consequence:** Double-launching the app silently discards one instance's writes.

**A-5 — `db.ts:104-110`, `scan.ts:150`, `import.ts:306-397`, `converter.ts:104-107`**
- **Problem:** Every `run()` exports the full DB and writes it synchronously. Scan, import and converter progress cause N full rewrites. Multi-step operations (`moveItem`, import) are not atomic.
- **Fix:** Add `db.transaction(fn)` with BEGIN/COMMIT and a single persist, or debounce `persist()`.
- **Consequence:** The UI freezes for minutes on large libraries, and a failed import leaves data half-applied.

**A-6 — `src/main/ffmpeg.ts:99-118, 303-324`**
- **Problem:** The cache key is a hash of the path only, though a comment calls it a content hash. A hit is decided by `existsSync`. ffmpeg writes straight to the final path, so a partial MP4 from a killed job is served from then on. Two concurrent requests both write the same file.
- **Fix:** Add size and mtime to the hash. Write to `.part` and rename when done. Track in-flight jobs in a `Map<string, Promise>`.
- **Consequence:** Clinicians review a truncated or stale recording without any warning.

**A-7 — `ffmpeg.ts:104, 235, 255, 282`**
- **Problem:** `execFile` has a default `maxBuffer` of 1 MB, which ffmpeg's stderr overflows, and there is no timeout or abort.
- **Fix:** Use `-nostats -loglevel error` and `maxBuffer: 64MB`, and add a timeout or AbortSignal.
- **Consequence:** Long recordings fail to play or convert at random, and the truncated output is cached (see A-6).

**A-8 — `src/main/converter.ts:173-186`**
- **Problem:** The output name is `slug(stem)+ext` and ffmpeg runs with `-y`. Sources with the same stem overwrite each other, and an existing `<stem>.mp4` in a patient folder is overwritten and then re-linked to another assessment.
- **Fix:** Reuse `uniqueOutputPath` from library.ts, and drop `-y`.
- **Consequence:** Original patient recordings are destroyed and attributed to the wrong assessment.

**A-9 — `converter.ts:235-266`**
- **Problem:** `enqueue` replaces the global `destinationFolder` and `activeOptions`, so jobs already queued run with the new batch's settings.
- **Fix:** Store the destination and options on each job.
- **Consequence:** Files get the wrong format or folder, and de-identification may be applied or skipped unexpectedly.

**A-10 — `converter.ts:270-277, 166-171`**
- **Problem:** Cancel doesn't kill an ffmpeg that is already running. When it finishes, the job is marked `done`.
- **Fix:** Use an AbortController per job, and check `canceledJobIds` after `convert` returns.
- **Consequence:** Cancel does nothing, and the output, possibly with patient metadata, still lands on disk.

**A-11 — `export.ts:105-115, 136, 155`; `scan.ts:9-11`**
- **Problem:** "Hide patient names" only swaps the patient label. File names still contain the patient ID and name (`05996_26_BONAKA_…`), and they're copied into the media paths, the playlist JSON and the checksum keys. Notes are exported unfiltered.
- **Fix:** When names are hidden, name files `${label}_${id}${ext}`, and warn that free-text notes are exported as written.
- **Consequence:** A PHI leak in an export the user believes is anonymised.

**A-12 — `import.ts:146-158, 249-264`**
- **Problem:** Anonymised exports always use the ids `P01`, `P02` and so on. A second anonymised import matches the existing `P01` and merges into it silently.
- **Fix:** For anonymised packages, always create a namespaced id (for example `${exportId.slice(0,8)}-P01`).
- **Consequence:** Recordings from different patients are merged under one patient record.

**A-13 — `import.ts:266-278, 316-321`**
- **Problem:** Media is matched to a patient by `slug(name)`, so patients with the same name collapse into one. The assessment `ON CONFLICT` then reassigns `patient_id`.
- **Fix:** Name export folders by patient id or label, and map folders back by id.
- **Consequence:** Recordings are attached to the wrong patient.

**A-14 — `import.ts:378-410`**
- **Problem:** Importing the same `exportId` again inserts the notes and bookmarks again, plus a second `imported_packages` row.
- **Fix:** Skip the import, or ask first, when the `exportId` is already imported. Dedupe notes.
- **Consequence:** Duplicate notes, bookmarks and package entries.

**A-15 — `export.ts:8-14`; `import.ts:70-76, 112-131`**
- **Problem:** `sha1File` reads the whole file into memory with `readFileSync` on the main process.
- **Fix:** Hash with a stream: `createReadStream(p).pipe(createHash('sha1'))`.
- **Consequence:** Files of several GB break the buffer limit, the hash comes back empty, and import reports the file as "missing". Smaller files freeze the UI.

**A-16 — `index.ts:19-22, 30-33`; `ipc/projector.ts:33-40`; `renderer/index.html`**
- **Problem:** `sandbox: false`, there's no CSP, and `setWindowOpenHandler` passes any URL scheme to `shell.openExternal`. There's no `will-navigate` guard, and the projector window has no window-open handler. `window.api` exposes reads and writes to arbitrary paths.
- **Fix:** Allow only `https:` and `mailto:`, block navigation, add a CSP, set `sandbox: true`, and validate renderer-supplied paths.
- **Consequence:** Any injected content can lead to code execution or full filesystem access.

**A-17 — `src/renderer/src/lib/fileUrl.ts:2-6`**
- **Problem:** `encodeURI` doesn't encode `#` or `?`, so a path like `Echo #2.avi` is cut off at the `#`.
- **Fix:** Apply `encodeURIComponent` to each path segment, keeping the drive-letter colon.
- **Consequence:** Some recordings and pictures can't be played or previewed.

**A-18 — `ipc/library.ts:161-189`; `Stage.tsx:610, 671-679`**
- **Problem:** Main and the renderer decide separately whether a save overwrites in place. If Ctrl+S fires before `loadAnnotation` resolves, the renderer composites over the already-annotated image with `shapes=[]`, and main saves `shapes_json='[]'`.
- **Fix:** Send an explicit mode and base path, or block saving until the annotation has loaded.
- **Consequence:** The drawings are burned into the image for good and can no longer be edited.

**A-19 — `playlists.ts:212-228`**
- **Problem:** `moveItemToGroup` doesn't check whether the target is the item itself or one of its descendants. The drop handler also trusts any numeric `text/plain` payload.
- **Fix:** Walk up the parent chain and abort if it reaches the item.
- **Consequence:** Subtrees vanish from the UI and from exports.

**A-20 — `scan.ts:62-73, 146-161`**
- **Problem:** A rescan sets the probe fields to NULL when the probe fails briefly, and `assessment_id` is never updated.
- **Fix:** Use `COALESCE(excluded.x, recordings.x)` for the probe fields, and `assessment_id = COALESCE(recordings.assessment_id, excluded.assessment_id)`.
- **Consequence:** Frame stepping and duration break, and some files never show under their patient.

**A-21 — `recordings.ts:95-108`**
- **Problem:** The code checks for a row, awaits the probe, then runs INSERT without `ON CONFLICT`, so concurrent scans race.
- **Fix:** `INSERT … ON CONFLICT(file_path) DO NOTHING`, then select the row.
- **Consequence:** Files are reported as "skipped" at random and left out of playlists.

**A-22 — `dicom.ts:34, 143, 177-181`; `converter.ts:119-127`**
- **Problem:** DICOM series files are kept in a single-slot in-memory map that each read replaces. The uncompressed path buffers the whole series in memory.
- **Fix:** Store the instance files with the queue item, or key the cache by root and series and re-read on demand. Stream frames to disk.
- **Consequence:** Resuming a batch can't work for DICOM, and large series can exhaust memory.

**A-23 — `export.ts:94-98`**
- **Problem:** The export folder name is the playlist names plus the date only, so a second export on the same day writes into the same folder.
- **Fix:** Add the time or a counter, or refuse if the folder exists.
- **Consequence:** The package mixes old and new files, and import reports checksum mismatches.

---

## Edge-case hunter lens (33 findings)

**E-1 — `db.ts:90-94`**
- **Problem:** A crash, EBUSY or ENOSPC during the full `writeFileSync`.
- **Fix:** Write to a temp file and rename it into place, report the failure, and stop further writes.
- **Consequence:** The DB file is corrupt and all data is lost.

**E-2 — `db.ts:147-148`**
- **Problem:** The existing DB file is corrupt.
- **Fix:** Wrap the load in try/catch, run `integrity_check`, rename the bad file to `.corrupt`, and start a fresh DB.
- **Consequence:** `initDb` rejects and the app hangs with no window.

**E-3 — `index.ts:50-54`**
- **Problem:** `initDb`, a migration or `markImportedPackagesMissing` throws.
- **Fix:** Wrap startup in try/catch and call `dialog.showErrorBox` and then `app.quit()`.
- **Consequence:** The process keeps running with no UI and no error message.

**E-4 — `db.ts:104-109`**
- **Problem:** `persist()` throws after the in-memory DB has already changed.
- **Fix:** Use transactions, and roll back or retry when persist fails.
- **Consequence:** The UI shows an error, yet the change is saved silently by the next write.

**E-5 — `ffmpeg.ts:99-118`**
- **Problem:** A transcode is killed or the app quits mid-write.
- **Fix:** Write to `.part` and rename when done.
- **Consequence:** The truncated proxy is cached for good.

**E-6 — `ffmpeg.ts:93-121`**
- **Problem:** `ensurePlayable` is called concurrently for the same file, from Stage, Projector and Compare.
- **Fix:** Keep an in-flight promise map.
- **Consequence:** Two ffmpeg processes write one file, or a caller gets a half-written file.

**E-7 — `ffmpeg.ts:27-29, 99`**
- **Problem:** A source file is replaced at the same path.
- **Fix:** Include mtime and size in the cache key.
- **Consequence:** The old proxy keeps playing.

**E-8 — `ffmpeg.ts:104, 235, 255, 282, 308`**
- **Problem:** ffmpeg hangs, or its stderr goes over 1 MB.
- **Fix:** Pass `timeout` and `maxBuffer: 64MB`, plus `-loglevel error`.
- **Consequence:** The converter queue blocks forever, or the job is killed partway.

**E-9 — `ffmpeg.ts:310-321`**
- **Problem:** The video is shorter than 1 s, and `-ss 00:00:01` seeks past the end.
- **Fix:** Retry without `-ss`, or return null.
- **Consequence:** `thumb_path` points at a file that doesn't exist.

**E-10 — `converter.ts:173-175`**
- **Problem:** Two sources share a stem, or the destination already has the file.
- **Fix:** Pick a unique output path that is reserved for the batch.
- **Consequence:** `-y` overwrites existing outputs or recordings.

**E-11 — `converter.ts:270-277`**
- **Problem:** Cancel is used while a job is running.
- **Fix:** Kill the child process, and check the cancel state after `convert()`.
- **Consequence:** Cancel does nothing, and the job is linked into the library.

**E-12 — `converter.ts:235-268`**
- **Problem:** `enqueue` runs while a batch is active, for example after a remount.
- **Fix:** Throw if a batch is running, or store the options on each job.
- **Consequence:** Queued jobs switch settings, and jobs are converted twice.

**E-13 — `Converter/index.tsx:54-56, 147-150`**
- **Problem:** The tab remounts during an active batch, and a resume banner appears for jobs that are still running.
- **Fix:** Fetch the live queue on mount, and hide the banner while jobs are running.
- **Consequence:** Resume enqueues the running jobs again, and the queue state becomes corrupt.

**E-14 — `converter.ts:119-128`; `dicom.ts:178-181`**
- **Problem:** A batch with DICOM sources is resumed after a restart.
- **Fix:** Store the series root, and call `readDicomDir` again on a cache miss.
- **Consequence:** Every resumed DICOM job fails.

**E-15 — `ProjectorWindow.tsx:37-47`**
- **Problem:** The projector is opened on an image recording, and it always calls `ensurePlayable`.
- **Fix:** Use the original file for `kind==='image'`, and catch errors.
- **Consequence:** The PNG is transcoded or fails, and the window is stuck on "Loading".

**E-16 — `store.ts:364-378`**
- **Problem:** `ensurePlayable` rejects, or a stale request finishes late.
- **Fix:** Add a catch, and guard both `playbackError` and `playbackLoading` with the selected id.
- **Consequence:** An unhandled rejection with no error shown, and the late request clears the loading state of the current one.

**E-17 — `store.ts:420-423`**
- **Problem:** When switching recordings quickly, an older `videoNotes.list` resolves last.
- **Fix:** Check that the selected id still matches before calling `set`.
- **Consequence:** The previous recording's notes are shown and edited under the current one.

**E-18 — `recordings.ts:95-108`**
- **Problem:** Two concurrent syncs reach the same new file.
- **Fix:** `ON CONFLICT DO NOTHING`, then select the row.
- **Consequence:** A UNIQUE error, and the file is skipped.

**E-19 — `scan.ts:62-73`**
- **Problem:** The file already has a row from a linked folder, a capture or an import.
- **Fix:** Update `assessment_id` on conflict.
- **Consequence:** The recording never appears under its patient.

**E-20 — `scan.ts:139-161`**
- **Problem:** The probe fails briefly on a known recording.
- **Fix:** Use `COALESCE` for the probe fields.
- **Consequence:** fps, duration and thumbnail are wiped.

**E-21 — `scan.ts:113-127`; `ipc/library.ts:238`**
- **Problem:** A rescan finds `_annotated_base.png`.
- **Fix:** Skip any file that is an `annotations.base_path`, or whose stem ends in `_annotated_base`.
- **Consequence:** The hidden base image shows up as a library picture.

**E-22 — `scan.ts:84-164`; `db.ts:104-106`**
- **Problem:** On a large library, every upsert rewrites the whole DB.
- **Fix:** Run the scan in one transaction.
- **Consequence:** Disk writes grow as files × DB size, and the main thread blocks.

**E-23 — `playlists.ts:212-228`**
- **Problem:** A group is moved into itself or one of its descendants.
- **Fix:** Walk the parent chain first.
- **Consequence:** A cycle forms, and the subtree vanishes.

**E-24 — `playlists.ts:340-350`**
- **Problem:** A linked folder that has subfolders is relinked to a new path.
- **Fix:** Rewrite the descendants' `folder_path` prefixes before rescanning.
- **Consequence:** Everything is duplicated, and the old entries show as missing.

**E-25 — `import.ts:303-326`**
- **Problem:** A checksums key contains `../`.
- **Fix:** Contain paths with a `resolve` plus `startsWith` check.
- **Consequence:** Reads and writes happen outside the package or import folder.

**E-26 — `import.ts:249-263, 153-158`**
- **Problem:** An anonymised package is imported after an earlier anonymised import.
- **Fix:** Always create fresh patient ids for anonymised packages.
- **Consequence:** Unrelated patients are merged.

**E-27 — `import.ts:266-274, 318-321`; `export.ts:105-114, 133`**
- **Problem:** Two patients in one export share a name.
- **Fix:** Key folders by patient id or label.
- **Consequence:** Media is attributed to the wrong patient.

**E-28 — `export.ts:162-169`**
- **Problem:** Two playlists slug to the same name.
- **Fix:** Add a counter to the file name.
- **Consequence:** One playlist JSON overwrites the other.

**E-29 — `import.ts:336-348`**
- **Problem:** An exported playlist contains `linked_folder` items, and import has no branch for them.
- **Fix:** Create a group for the folder and recurse into its children.
- **Consequence:** Every recording under a linked folder is dropped on import.

**E-30 — `import.ts:377-397, 401-410`**
- **Problem:** The same package is imported twice.
- **Fix:** Skip a known `exportId`, or dedupe the notes and bookmarks.
- **Consequence:** Notes, bookmarks and package entries are duplicated.

**E-31 — `import.ts:232-415`**
- **Problem:** The manifest or playlist JSON is malformed partway through.
- **Fix:** Validate all JSON before writing anything, and run the writes in one transaction.
- **Consequence:** A partial import that isn't tracked.

**E-32 — `export.ts:128-141`**
- **Problem:** `copyFileSync` copies large media inside an async handler.
- **Fix:** Use `await fs.promises.copyFile`.
- **Consequence:** The main process blocks, and the UI and progress freeze.

**E-33 — `db.ts:32`; `playlists.ts:297`**
- **Problem:** The same Windows file is reached with different path casing.
- **Fix:** Normalise and case-fold paths, or use `COLLATE NOCASE`.
- **Consequence:** Duplicate recordings, with notes and annotations split between them.

---

## Verification-gap lens (9 findings)

The repo has no test runner (no vitest, jest, playwright or mocha), no `*.test.*` or `*.spec.*` files, and no CI. The only automatic check is `tsc --build`.

**V-1 — Schema migration and FK repair, `db.ts:204-262`** (*regression-gap*)
- **Gap:** No test opens a legacy-schema DB and runs `migrate()`. The `annotations` table is created before `migrate()` runs, so its FK is only repaired by line 258.
- **Missing test:** Seed the Phase-1 schema with rows, run the migration, then assert that the FK targets, the row counts and the cascades are correct.
- **Consequence:** Reordering `ADD COLUMN` or dropping line 258 breaks startup, or misaligns data, on users' real DBs.

**V-2 — `library:saveAnnotatedFrame`'s three branches, `ipc/library.ts:148-266`** (*regression-gap*)
- **Gap:** No test covers the image-first, video-first and re-annotate branches.
- **Missing test:** One case per branch, against an in-memory DB and a temp directory, checking the files written and the `base_path`.
- **Consequence:** A regression could overwrite the user's original image. Errors are swallowed, so the user still sees "Saved".

**V-3 — `refreshThumbnail`, `annotations.ts:66-75`** (*regression-gap*)
- **Gap:** No test checks that the thumbnail is regenerated after an overwrite.
- **Consequence:** A stale thumbnail goes unnoticed.

**V-4 — Annotation load and merge, `store.ts` `loadAnnotation`; `Stage.tsx:283-306`** (*regression-gap*)
- **Gap:** No test covers the staleness guard or the merge by id.
- **Consequence:** Freshly drawn shapes are lost, or one picture's shapes show on another.

**V-5 — `scan.ts:113-160`; `playlists.ts:293, 387`**
- **Gap:** The `_annotated_base` files are not excluded from scans and rescans.
- **Consequence:** The hidden base becomes a visible and editable recording. This overlaps with E-21.

**V-6 — `annotations.ts:67-74`; `FileListPanel.tsx:420`**
- **Gap:** The thumbnail is regenerated at the same path, and the file list uses no cache-bust.
- **Consequence:** The file list may keep showing the pre-edit thumbnail. This was not checked at runtime.

**V-7 — `db.ts:90-94, 104-110`**
- **Gap:** The DB file is overwritten in place, and there is no BEGIN/COMMIT anywhere in `src/`.
- **Consequence:** Corruption on a crash, and partial state left by multi-step operations. This overlaps with A-3, A-5 and E-1.

**V-8 — `import.ts:367-388`**
- **Gap:** `video_notes` and `marks` are inserted with a plain `INSERT`.
- **Consequence:** Re-importing or retrying duplicates the notes and bookmarks. This overlaps with A-14 and E-30.

**V-9 — `export.ts`, `import.ts`**
- **Gap:** Export and import ignore annotations entirely.
- **Consequence:** Annotated pictures arrive as flat images that can't be edited again.
