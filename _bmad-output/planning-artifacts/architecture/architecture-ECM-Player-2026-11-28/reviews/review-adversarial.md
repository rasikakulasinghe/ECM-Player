---
name: 'ECM Player — Adversarial Spine Review'
type: architecture-review
lens: adversarial (construct two spine-compliant units that don't fit together)
target: ARCHITECTURE-SPINE.md (architecture-ECM-Player-2026-11-28)
status: draft
created: '2026-11-28'
---

# Adversarial Review — ECM Player Architecture Spine

**Method:** for each AD under scrutiny, two hypothetical developers ("Dev A", "Dev B") each read *only* the spine (not each other's code, not this review) and build the unit they're each responsible for. Every finding below is a concrete pair of spine-compliant implementations that collide — a shared-data shape clash, a double-owned entity, or a conflicting mutation path. Grounded against the current codebase (`src/main/db.ts`, `src/main/scan.ts`, `src/main/ipc/library.ts`, `src/main/converter.ts`, `src/main/ipc/projector.ts`, `src/main/recordings.ts`) where that codebase already shows the seam the spine leaves open.

## Summary verdict

The spine is strong on the two-process boundary and persistence mechanics but leaves four genuinely load-bearing lifecycle questions unresolved — entity-deletion cleanup across the new polymorphic Tags system, the edit-vs-save lifecycle of a persisted Annotation, Compare's place in the Annotation model, and the actual converter↔projector query interface — each of which two compliant developers would resolve differently and incompatibly.

---

## Finding 1 — [CRITICAL] AD-10 doesn't say whether re-editing a saved Annotation reuses its row or mints a new one, and AD-8's only persistence entrypoint (`saveAnnotatedFrame`) structurally forces the "mint a new one" answer

**ADs:** AD-8, AD-10. Also flagged, half-acknowledged, in **Deferred**: *"Whether editing a saved Annotation re-flattens the source PNG, or keeps the flattened image and the vector `shapes_json` independently editable."*

The Deferred entry calls this "a single-feature implementation detail, not a cross-unit divergence risk." It is not single-feature: AD-8 names `saveAnnotatedFrame` as *the* operation that inserts a `recordings` row (`kind='image'`), and AD-10 hangs `annotations.recording_id UNIQUE REFERENCES recordings(id)` off exactly that id. There is no other persistence entrypoint named anywhere in the spine for "I edited an existing annotation, save my changes." That forces a choice the spine never makes explicit, and the two obvious compliant choices produce incompatible data:

- **Dev A** builds the Annotations panel's "Save" button to call the existing `library:saveAnnotatedFrame(recordingId, frame, pngData)` again when the user re-opens and edits a previously-saved annotation — it's the only "persist a picture" IPC call the spine defines. Per AD-8 to the letter, this inserts a **second** `recordings` row (new file path via the existing `uniqueOutputPath` " (2)" suffixing already in `library.ts`) and, per AD-10, a **second** `annotations` row. The original recording + annotation are never deleted — they're just orphaned duplicates sitting in the library and in every export count.
- **Dev B** builds a dedicated `annotations:update(annotationId, shapesJson)` IPC call (new, not named anywhere in the spine's Structural Seed or Capability Map) that `UPDATE`s `shapes_json` in place on the existing row and re-flattens the PNG at the *existing* `file_path`, respecting the `UNIQUE(recording_id)` constraint as presumably intended.

These are not just "two implementation styles" — they produce **different row counts for the same user action**, which directly contradicts AD-10's own stated motivation ("the mockup's 'Annotations' export count... can't be produced today" — Dev A's path makes that count inflate with every re-edit, which is the exact bug AD-10 exists to fix). Whichever dev builds Export/Import first will get a count that silently depends on which of the other two built the editing flow.

**Fix:** AD-10 (not Deferred) needs an explicit rule: either "editing calls a dedicated `annotations:update` that never touches `recordings`" (promote it to the Structural Seed / Capability Map / `PreloadApi` surface now), or "every edit is a new capture + new annotation, and the old recording's `annotations` row is deleted and its PNG removed" with an explicit cleanup step. Leaving it to "the Annotations feature's own build" guarantees whichever of Export or Annotations ships first locks in an assumption the other breaks.

---

## Finding 2 — [CRITICAL] AD-8 and AD-10 never say whether `saveCompareFrame` produces an Annotation, leaving Compare's capture in an undefined position between "Picture" and "Annotation"

**ADs:** AD-8, AD-10.

AD-8's rule text lists all three save paths side by side as structurally identical: *"`saveCapture`, `saveAnnotatedFrame`, and `saveCompareFrame` insert a `recordings` row (`kind='image'`) in the same operation..."* AD-10 then defines Annotations as "one row per picture (`kind='image'`) recording, keyed to the capture's id from AD-8," and separately states the ephemeral-vs-persisted line only in terms of *"[l]ive drawing on a video... only becomes a persisted Annotation when the user saves it as a capture."* It never says whether a Compare-pane save (which the mockup/compare feature composes from two video frames, not a single annotated frame) counts as "saved as a capture" for AD-10's purposes.

- **Dev A** (building `annotations.ts` per AD-10) reads "Annotations... keyed to a `kind='image'` recording" literally and inserts an `annotations` row for **every** `kind='image'` recording that has non-trivial content, including Compare's output — reasoning that a flattened two-pane PNG is still "a picture with shapes/markup baked in," so it deserves `shapes_json` (even if empty/null) for symmetry.
- **Dev B** (building the Compare panel / `saveCompareFrame` caller, reading AD-10's narrower sentence — "drawing... saved as a capture" — as specifically about the annotation *draw tool*, which Compare's frame-freeze doesn't use) treats `saveCompareFrame` as producing a plain Picture with no `annotations` row at all, same as a bare `saveCapture`.

Both are AD-8/AD-10-compliant readings. The consequence is exactly the ambiguity AD-10 was written to resolve: the mockup's distinct "Pictures" vs "Annotations" export counts become **implementation-dependent** for Compare captures specifically — the one case the spine explicitly calls out as its original motivating problem. Worse, if Dev A's reading wins, every Compare save acquires a `recording_id UNIQUE` annotations row with empty `shapes_json`, which a query doing `COUNT(*) FROM annotations` (to produce the "Annotations" export count) will silently include, inflating that count with captures the user never actually annotated.

**Fix:** AD-10 needs one explicit sentence: either "`saveCompareFrame` output is always a Picture, never an Annotation" or "Compare gets its own `shapes_json` representing the frozen two-pane layout" — and the Capability Map's "Compare" row should then cite AD-10, which it currently doesn't (it only cites AD-1/AD-3).

---

## Finding 3 — [HIGH] AD-9's own text contradicts itself on whether Annotations are taggable *now*, and neither `tags.id` nor `tag_links.target_id`/`target_kind` has a stated FK/cascade — so entity deletion has no owner

**ADs:** AD-9, AD-10.

AD-9's **Binds** line reads: *"Tags, `marks`, `video_notes`, (later) `annotations`"* — present tense for marks/video_notes, future/deferred for annotations. But AD-9's **Rule** text, two lines down, defines `target_kind` as `'mark' | 'video_note' | 'annotation'` with no qualifier — i.e. the schema itself supports tagging an Annotation *today*, in the same migration that creates `tag_links`. These two statements license two incompatible builds:

- **Dev A** (building `tags.ts`, following the Rule literally) ships full support for `target_kind='annotation'` in the initial Tags IPC domain — `tags:attach`, `tags:listForTarget`, etc. all accept `'annotation'` from day one.
- **Dev B** (building `annotations.ts`, following the Binds line, which says annotations are tagged "(later)") never wires a Tags UI affordance into the Annotations panel, and never calls `tags:listForTarget('annotation', id)` anywhere — reasoning the spine itself marked that integration as future work.

Net result: a fully-functional `target_kind='annotation'` code path in the Tags domain that nothing in the UI ever calls — dead, untested surface that looks finished but isn't reachable, which is worse than either consistently deferring it or consistently shipping it.

Separately — and more seriously — **no FK/cascade is stated for either side of `tag_links`.** Unlike every other relationship in the spine (`annotations.recording_id ... ON DELETE CASCADE`, `assessments.patient_id ... ON DELETE CASCADE`), AD-9's Rule gives `tag_links(tag_id, target_id, target_kind)` with no `REFERENCES`/`ON DELETE` clause at all — and *can't*, straightforwardly, because `target_id` is polymorphic across three tables with three independent `AUTOINCREMENT` sequences, which SQLite's FK mechanism can't express as a single constraint. That leaves "who deletes a mark/video_note/annotation's `tag_links` rows when the mark/video_note/annotation itself is deleted" completely unowned:

- **Dev A** (Bookmarks feature, `marks.ts`) implements `marks:delete` as a bare `DELETE FROM marks WHERE id = ?`, exactly matching every other "delete" handler's simplicity in the spine's conventions table.
- **Dev B** (Tags feature, `tags.ts`) assumes — because the ERD draws `tag_links }o--|| marks` with the same cascading-looking notation as the FK-backed relationships elsewhere in the same diagram — that deleting a mark cleans up its tags automatically, and never adds a cleanup call to `marks:delete`/`videoNotes:delete`/`annotations:delete`.

Orphaned `tag_links` rows accumulate forever (a plain `DELETE` is the obvious, spine-consistent implementation for all three target deletes, and nothing in AD-9 says otherwise). A later "tags per recording" count, or a "how many things have this tag" query, silently over-reports against targets that no longer exist, and `tags:delete` for the `tags` row itself has the identical, separately-unstated problem on the other axis.

**Fix:** (a) make AD-9's Binds line match its Rule ("annotations" now, not "(later)"), and (b) add one explicit sentence: "deleting a mark/video_note/annotation (or a tag) must delete its `tag_links` rows in the same handler — there is no DB-level cascade for the polymorphic side, so each of the three target-owning domains is responsible for its own `tag_links` cleanup on delete."

---

## Finding 4 — [HIGH] AD-9 conflates "taggable" with "bookmarked" via the shared `marks` table — deleting a bookmark (Bookmarks feature) can silently delete that entity's tags (Tags feature), and nothing says who creates the `marks` row a tag needs to hang off

**ADs:** AD-9 (binds `marks`), capability map rows for Bookmarks and Tags.

`tag_links.target_kind` is `'mark' | 'video_note' | 'annotation'` — there's no `'patient'` or `'recording'` target kind. A patient or a video file only gets a taggable identity by *already having a `marks` row* (`kind='patient'|'file'`). But `marks` today is purely the Bookmarks feature's table (`AD binds: Bookmarks ("marks")` — Capability Map row), and nothing in the spine says a patient/file must be bookmarked before it can be tagged, nor who creates that `marks` row on a user's first "tag this patient" action if no bookmark exists yet.

- **Dev A** (Tags panel on a patient/file card) implements "add a tag" by first doing `SELECT id FROM marks WHERE kind=? AND ref_id=?`, and — finding none, because the user never bookmarked this patient — **silently inserts a `marks` row** (empty `note`) just to get an id to hang `tag_links` off of. The user now sees the item as "bookmarked" in the Bookmarks panel, something they never asked for, purely as a side effect of tagging.
- **Dev B** (Bookmarks panel's "remove bookmark" action) implements unbookmarking as the natural `DELETE FROM marks WHERE id = ?` (the same pattern flagged in Finding 3). Per Finding 3's orphaning problem, this also strands — or, if Dev B *did* add tag cleanup per Finding 3's fix — **deletes the user's tags**, because the tag and the bookmark state share the exact same row. A user who tags a patient (incidentally bookmarking them per Dev A's implementation) and later un-bookmarks them loses their tags as a side effect of an action that, from the UI, looks unrelated to tagging at all.

This is a two-owners-of-one-entity problem: the Bookmarks feature and the Tags feature both treat `marks` rows as theirs to create/destroy, with opposite assumptions about what a row's lifetime should track (bookmark-flag lifetime vs. tag-attachment lifetime), and the spine never separates the two concerns.

**Fix:** either (a) give tag targets their own identity independent of bookmarking — e.g. `target_kind` grows `'patient' | 'recording'` alongside `'mark'`, so tagging never needs a `marks` row to exist — or (b) if `marks` is deliberately the single "taggable + bookmarkable" identity table, say so explicitly and define the implied decoupling: a `marks` row with tags attached but `note=''`/not bookmarked is a valid, intentional state, and "remove bookmark" must stop short of deleting the row when tags remain (demote to an "unbookmarked but still tracked" state instead of a hard delete).

---

## Finding 5 — [HIGH] AD-11 names no actual interface between `converter.ts` and `projector.ts`, and today's converter has no concurrency model at all to retrofit one onto — two compliant schedulers diverge on exactly the race the brief asks about

**ADs:** AD-11.

Checked against the current code: `src/main/ipc/projector.ts`'s `projectorWindow` is a **private closure variable** inside `registerProjectorHandlers`, with no exported getter, event emitter, or any other way for another module to ask "is it open" — `registerProjectorHandlers(getMainWindow)` takes only a main-window accessor, nothing goes the other direction. And `src/main/converter.ts`'s `processQueue()` is **fully sequential today** — one `running` boolean, one job at a time, no concurrency primitive to speak of. AD-11's "up to 2 concurrent, 1 while Projector is open, both read from main-process module state directly... the scheduler queries the projector module" describes a target state neither module currently has a seam for, and the Rule doesn't specify the interface shape, only the outcome. Two compliant builds:

- **Dev A** (owns the converter rewrite) adds `export function isProjectorOpen(): boolean { return projectorWindow !== null }` to `projector.ts` and has the scheduler call it **synchronously, once, at the moment it's about to pop a new job off the queue** (matching the existing `processQueue` loop shape — check-and-start, nothing re-evaluated for jobs already running).
- **Dev B** (owns the projector rewrite, working independently, also AD-11-compliant) instead has `projector.ts` **emit** an internal event (or push a boolean via the existing `projector:closed`/open IPC path) that the converter module subscribes to and caches, updated asynchronously whenever the projector's window open/close state changes.

Both satisfy "the scheduler queries the projector module, not the other way around" only in Dev A's reading — Dev B's push-based design has the *projector* module initiating contact with the *converter* module, the literal opposite of AD-11's one stated directional constraint, and yet nothing else in AD-11 rules it out since "queries" is never defined as synchronous-pull vs event-push.

More concretely, the brief's own race is unresolved either way: **AD-11 never says whether dropping to 1 concurrent job stops an already-in-flight second job or only blocks a third job from starting.** If the projector opens mid-batch while 2 jobs are already running, Dev A's synchronous-pull scheduler (checked only at the next dequeue, per the existing `for (;;) { find queued job }` loop shape) lets both already-started jobs run to completion — concurrency only actually drops once one of them finishes and the *next* dequeue sees the projector open. A reviewer reading AD-11 literally ("reduced to 1 while the Projector window is open") would reasonably expect the second job to pause or be throttled immediately, not just "no new third job starts." Neither behavior is wrong per the text — which is exactly the problem.

**Fix:** AD-11 needs (a) a named interface, not just a directional constraint — e.g. "`projector.ts` exports `isProjectorOpen(): boolean`; the converter scheduler calls it synchronously at every dequeue decision, never the reverse" — and (b) an explicit statement of whether concurrency-already-in-flight is throttled mid-batch or only gates the next job start.

---

## Finding 6 — [MEDIUM] AD-8 doesn't say whether capture saves populate `thumb_path`/probe metadata the way `scan.ts`/`recordings.ts` do, so two capture handlers can produce inconsistently-populated `recordings` rows

**ADs:** AD-8.

Every existing path that inserts a `recordings` row (`scan.ts`'s `upsertRecording`, `recordings.ts`'s `ensureRecordingForFile`/`insertRecordingForAssessment`) calls the shared `probeAndThumbnail()` helper first, populating `fps`/`frame_count`/`duration`/`codec`/`thumb_path`. AD-8's rule text for the three new capture-save handlers says only "insert a `recordings` row... in the same operation as writing the PNG" — it names the row insert but not the metadata/thumbnail step `probeAndThumbnail` exists specifically to centralize (per `recordings.ts`'s own comment: *"the one piece of logic shared byte-for-byte across every 'insert a recording row' call site"*).

- **Dev A** (implementing `saveCapture`) treats the capture PNG itself as small enough to BE its own thumbnail and skips `thumb_path` generation, leaving it `null` — "it's a save, not a scan," and AD-8 never says otherwise.
- **Dev B** (implementing `saveAnnotatedFrame`/`saveCompareFrame` later, reusing the `probeAndThumbnail` helper out of habit since it's the established call site for "insert a recordings row") generates a real `thumb_path` for those two.

Since `scan.ts` already permanently excludes capture-pattern filenames from ever being touched again (`CAPTURE_FILE_PATTERN`, confirmed in `scan.ts` lines 13-19/137-141), there is no later rescan that will ever backfill a missing `thumb_path` on Dev A's rows — whatever AD-8's three handlers do or don't populate at save time is permanent. The result: library/grid views that show thumbnails for annotated/compare captures but not for plain captures, with no later pass able to fix it, and nothing in AD-8 flags this as a decision at all.

**Fix:** AD-8 should say explicitly that all three capture-save handlers call the existing `probeAndThumbnail()` (kind=`'image'`) before/alongside the insert, exactly like every other `recordings`-row-creating call site — one line closes this off.

---

## Minor / nits (not full findings)

- **Capability Map inconsistency:** the "Tags (new)" and "Annotations (new)" rows cite only AD-9/AD-10 respectively, omitting AD-2 even though AD-2 is the rule that mandates their one-file-per-domain structure (`tags.ts`, `annotations.ts` are named explicitly in AD-2's own Rule text). Low-stakes, but an easy copy-paste fix while touching AD-9 for Finding 3.
- **Capability Map "Compare" row** cites AD-1/AD-3 only — once Finding 2 is resolved, it should also cite AD-8 and (if Compare gets an Annotation) AD-10.

---

## Cross-reference back to the task's own prompts

- *"Does the spine say what happens when a user deletes a tagged mark (does `tag_links` get orphaned)?"* — No. See Finding 3.
- *"Who clears the NEW badge / handles a rescan of an already-save-time-inserted capture?"* — Already solved in the existing codebase independently of AD-8 (scan.ts's filename-pattern skip, confirmed unrelated to the `playlist_items.added_at` NEW-badge mechanism, which is a separate, already-working feature for linked-folder rescans) — not a spine gap, but see Finding 6 for the adjacent gap AD-8 does leave open (thumbnail/metadata parity).
- *"Does AD-10's one-annotation-per-picture conflict with Compare's `saveCompareFrame`?"* — Yes, materially. See Finding 2.
- *"Does AD-11 say which module owns reading 'is the projector open' at the exact dequeue moment?"* — No, and the current codebase has no such interface to begin with. See Finding 5.
