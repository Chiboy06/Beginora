# Study mode v2: implementation plan

This plan builds on [STUDY_MODE_V2_PLAN.md](STUDY_MODE_V2_PLAN.md), which has the critique and the reasons.

- Base: 0.2.19 (commit 8c04c15) on branch `fix/v0.2.9-hands-free`.
- Every phase ends with a version bump, the full checks and an EAS preview APK, then a phone test before the next phase starts.

**Checks for every phase**
- `npx tsc --noEmit`
- `npx eslint .` (0 errors)
- `npx jest`
- `npm run audit:ci`
- `npx expo export --platform android`

**Rules for every phase**
- Local first: the phone model runs first, then the online model, then rules. Use `answers()` from `lib/planner/weekly-ai.ts`.
- Every long AI job shows progress and can be cancelled. A cancelled job keeps the work already done.
- New tap targets are at least 44 px and have an `accessibilityLabel`.

---

## Phase 0: fixes (0.2.20)

### 0.1 Embedding role on download

Problem: `lib/store/model-store.ts` always saves custom and repo downloads with `role: "primary"`. That covers `runDownload` (repo path) and the file-import path near line 198.

Changes:
- **`lib/models/model-registry.ts`:** add `guessRole(fileName): ModelRole`. It returns `"embedding"` when the name matches `/embed|minilm|bge|e5-|gte-|arctic-embed/i`, otherwise `"primary"`.
- **`lib/store/model-store.ts`:** use `guessRole(fileName)` at both insert sites, in place of the hard-coded `"primary"`.
- **`lib/models/model-registry.ts`:** add `setModelRole(id, role)`. If the model was the active chat model, clear the active flag.
- **`app/models.tsx`:** each installed model gets a "Use for: Chat / Documents" toggle that calls `setModelRole`.

- **Name guessing is a fallback.** When `validateGguf` can read `general.architecture`, `bert` or `nomic-bert` means embedding, whatever the file name says.

Test: `guessRole` returns embedding for `all-MiniLM-L6-v2-Q8_0.gguf` and `nomic-embed-text-v1.5.Q4_K_M.gguf`, and primary for `LFM2.5-1.2B-Instruct-Q4_K_M.gguf`.

### 0.2 Prefixes and vector size

- **`lib/llm/embed-engine.ts`:**
  - Export `embedPrefixes()`. It returns the Nomic prefixes only when the loaded model's file name contains `nomic`, and empty strings otherwise.
  - Callers (`document-manager.ts`, `document-retriever.ts`) use it in place of the constants.
- **Migration v9:** `ALTER TABLE documents ADD COLUMN embed_model TEXT`. Set it from the file name of the embedding model used at indexing.
- **Mismatch rule:** retrieval skips chunks whose `embed_model` differs from the loaded model. When it skips any, it returns a message: "Re-index N documents for the new embedding model".
  - This matters because `dot()` in `lib/documents/similarity.ts` compares only `min(a.length, b.length)` entries. Mixed 384-length and 768-length vectors give silent nonsense.
- **Score floor per model:** `MIN_SCORE = 0.28` was tuned for Nomic, and MiniLM's scores sit lower. Keep the floor per model family, with MiniLM starting at 0.2, and tune it on the phone.
- **Documents screen:** a "Re-index" button. It re-embeds the stored chunk text; the original file is not needed.

Test: the retriever ignores a chunk whose `embed_model` differs from the loaded model.

### 0.3 Model check before waiting

- **`lib/study/ai.ts`:** add `aiReady(): Promise<"phone" | "online" | null>`. It reports whether a ready primary model or online mode exists.
  - Each Study AI button calls it first. On `null`, it shows one sheet with "Download a model" and "Turn on online AI", without waiting.
- **Remove the size gate.** Replace "needs 1.7B or more" in all errors with a format check plus one retry at `temperature: 0.2`. LFM2.5 1.2B then passes when its output parses.

### 0.4 Tutor waits for the student

- **`app/study/tutor.tsx`:** remove the auto-start in `useEffect`. Show a "Start walk-through" button and the mic instead.
- Speech stops when the mic opens; this already happens in `talk()`.

### 0.5 Phone test log

Run the timetable import on a phone: typed, voice, text PDF, scanned PDF, photo and camera. Record pass or fail in `docs/PHONE_TEST_STUDY.md`. Failures become fixes in this phase.

---

## Phase 1: course hub, materials, course summary, course chat (0.2.21)

### 1.1 Data (migration v10)

```sql
ALTER TABLE documents ADD COLUMN course_id TEXT;      -- null = general document
ALTER TABLE documents ADD COLUMN file_uri TEXT;       -- kept copy for the reader
ALTER TABLE documents ADD COLUMN summary TEXT;        -- per-file summary (cached)
ALTER TABLE documents ADD COLUMN topics TEXT;         -- JSON string[] from this file
ALTER TABLE documents ADD COLUMN summary_state TEXT DEFAULT 'none'; -- none|running|done|failed
ALTER TABLE chunks ADD COLUMN page INTEGER;           -- PDF page or PPTX slide, 1-based
CREATE INDEX IF NOT EXISTS idx_documents_course ON documents(course_id);

ALTER TABLE courses ADD COLUMN summary TEXT;          -- whole-course summary
ALTER TABLE courses ADD COLUMN summary_sources TEXT;  -- JSON document ids it was built from

CREATE TABLE IF NOT EXISTS study_chats (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  role TEXT NOT NULL,            -- student | tutor
  text TEXT NOT NULL,
  cites TEXT,                    -- JSON [{documentId, page, chunkId}]
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_study_chats_course ON study_chats(course_id, created_at);
```

`deleteCourse` in `lib/study/db.ts` also deletes that course's documents, chunks, chats and kept files, all in the same transaction.

### 1.2 Parsing with pages, and PPTX

- **`lib/documents/parsers.ts`:**
  - Add `parsePages(uri, filename, mime): Promise<string[]>`.
  - PDF returns its existing per-page array; that array is currently joined.
  - PPTX is new. Open it with `jszip`, which is already a dependency. Sort `ppt/slides/slideN.xml` by N, take the text of each `<a:t>`, and add the speaker notes from `ppt/notesSlides/notesSlideN.xml` when present.
  - DOCX, TXT and MD return a single page.
  - `parseDocument` becomes `(await parsePages(...)).join("\n\n")`, so current callers do not change.
- **`lib/documents/parse-util.ts`:** `classifyDocument` accepts `.pptx` and the presentationml mime type. Add `"pptx"` to `DocKind`.
- **`lib/documents/document-manager.ts`:**
  - `importAndIndexDocument` gets an options argument `{ courseId?, keepFile? }`.
  - It chunks each page on its own, so every chunk has one `page`.
  - When `keepFile` is set, it copies the file to `documentDirectory/study-files/<docId>.<ext>`.
- Old `.ppt` files are not supported. Show the message "Save as .pptx and try again".

Tests:
- A small fixture PPTX, built in the test with `jszip`, gives slides in order, including the notes.
- Chunks carry the right page numbers.

### 1.3 Per-file summary and topics

- **`lib/study/summarise.ts`** (new): `summariseDocument(docId, onProgress, signal)`.
  1. **Map:** take the chunks in order and group them into windows of about 3,000 characters. For each window, ask for "5–8 bullet points of what this section teaches" with `maxTokens` of 300. Save each result as it arrives in `documents.summary`, so a cancel keeps the work done.
  2. **Reduce:** merge the bullets in one call into a summary of at most 400 words plus `Topics:` lines. Parse the topics into `documents.topics`.
  3. Set `summary_state` to `done`. On error, set `failed` and keep the partial text.
- **Context budget:** custom models load with `contextSize: 4096`. One window of 3,000 characters is about 750 tokens, plus a 300-token answer, so it fits.
- **Resume:** save the index of the last finished window. A job killed by Android, for example when the app goes to the background, resumes from there the next time it runs, instead of starting over.
  - `shortcut: runs only while the app is open, move to expo-background-task when students ask for overnight summaries.`
- **One job at a time:** while a summary runs, other AI buttons show "Busy summarising, 3 of 12" instead of queueing behind it unseen.
- It runs only when the student taps "Summarise". It is never automatic on upload, because import is already slow on a phone.

### 1.4 Whole-course summary (requested)

`lib/study/summarise.ts` also gets `summariseCourse(courseId, onProgress, signal)`.

1. Find the course's documents whose `summary_state` is not `done`, and run `summariseDocument` on each. Show progress as "File 2 of 5", then "Section 3 of 12".
2. **Reduce over the per-file summaries,** not the raw chunks. This keeps the final step to one model call of about 8,000 input characters, whatever the course size.
   - When the per-file summaries are longer than that, merge them in pairs first. That is a tree reduce, so any number of files works.
3. The output contains:
   - an overview of 300 to 600 words;
   - a topic list in teaching order, with each topic tagged by the files it comes from;
   - the 5 to 10 ideas most likely to be examined, using `exam_at` and any past questions in `practice_items`.
4. Save the result to `courses.summary`, with `courses.summary_sources` holding the ids of the files it was built from.
5. **Stale check:** when the course's current document ids differ from `summary_sources`, the course screen shows "Summary is out of date: Update". Updating re-runs only the new files plus the final merge.
6. The student reviews the topic list, then taps "Use these topics" to write them into `courses.topics`, which already drives practice and weakness.

Typed notes are included: each `study_notes` body counts as one more "file" summary input.

Tests use a mocked `answers`:
- The map → reduce order is right.
- Pairwise merging runs when inputs exceed the budget.
- The stale check turns on after a document is added.
- A cancel keeps the per-file summaries already finished.

On-device timing is not known. Measure it on the phone with LFM2.5 1.2B and record it in the phone test log.

### 1.5 Course retrieval and chat

- **`lib/study/retrieve.ts`** (new): `searchCourse(courseId, query, k = 6)`.
  - It embeds the query, loads that course's chunks only (a new `getCourseChunks(courseId)` in `database.ts`), ranks them with `topKByCosine`, and applies the same `MIN_SCORE` floor.
  - It also adds note chunks: notes are chunked and embedded when the student leaves the note editor, not on every keystroke. That uses a hidden document row per note, with `mime = "study/note"`, so one search covers both. `listDocuments` hides `study/note` rows from the Documents screen.
  - Course materials stay searchable from the main chat's `query_document` tool, so "what did CSC201 slide 4 say" works there too.
- **`lib/study/ai.ts`:** add `courseChat({ course, summary, hits, turns })`.
  - The system prompt holds the course code, the first 1,500 characters of the course summary, and the hits labelled `[1] file p.4`.
  - It must answer from the sources and cite them as `[n]`, or else say that the materials do not cover the question.
  - The `[n]` labels are parsed into `cites`.
  - **Token budget:** a 4096-token context holds 1,500 characters of summary, 4 hits of up to 2,000 characters each (the chunker's maximum) and the last 6 turns, with about 500 tokens left for the answer. Trim the hits first, then the turns. Add a test that the prompt stays under budget.
  - **Speed:** keep each course's chunk vectors in memory after the first search. Clear the cache when a file is added or removed.
  - **With no embedding model,** it falls back to the course summary plus the note titles, and shows a hint to install an embedding model.
- Voice: the mic uses `listen()`, and replies are read with `useReader`. A "Speak replies" toggle is off by default.

Tests:
- The parser maps `[2]` to the second hit.
- Search never returns another course's chunks.

### 1.6 Screens

`app/study/course.tsx` becomes a hub with a segmented control: **Chat · Materials · Notes · Quiz · Cards**. Each tab is a component in a new `components/study/` folder.

- **ChatTab:** messages from `study_chats`, with citation chips. A chip opens the reader at that page.
- **MaterialsTab:**
  - The course summary card, with Update and Use-topics actions.
  - The file list, each with its state: indexed, summarised, failed.
  - "Add file" uses `expo-document-picker`, which is already used in `app/documents.tsx`, for PDF, DOCX, PPTX, TXT and MD.
  - Indexing progress is shown in a banner.
- **NotesTab:** the existing note list, moved from `course.tsx`.
- **QuizTab:** Phase 2. Until then it links to the current practice screen.
- **CardsTab:** the due count and buttons that open the existing `app/study/cards.tsx`.
- **`app/study/reader.tsx`** (new): shows the text of a document page by page from its chunks, or the note.
  - Selecting text, via a long-press menu, offers Ask (sends it to course chat), Make card and Make question.
  - It shows text, not the original layout. "Open original" passes the kept `file_uri` to `expo-sharing`, so the phone's own viewer can open it.
  - `expo-sharing` is a new dependency; Phase 4 backup also uses it. Add it with `npx expo install expo-sharing`.
  - A "Listen" button reads the material aloud with the existing `useReader`, page by page, like the note player.
  - Text follows the system font size; no fixed `fontSize` without `allowFontScaling`.
  - `shortcut: text-only reader, render PDF pages when students ask for layout.`

Accessibility: tabs use `accessibilityRole="tab"` with the selected state. Citation chips read as "Source 2, lecture 3, slide 12".

### 1.7 Voice and hands-free

- **`lib/voice/hands-free.ts`:** add `/study/course?code=X&tab=chat` for "ask CSC201 …".
- Also route "summarise CSC201" to the Materials tab with summarise started.

---

## Phase 2: quizzes and tests (0.2.22)

### 2.1 Data (migration v11)

```sql
CREATE TABLE IF NOT EXISTS quizzes (
  id TEXT PRIMARY KEY, course_id TEXT NOT NULL, title TEXT NOT NULL,
  mode TEXT NOT NULL,              -- quiz | test
  time_limit_s INTEGER,            -- test only
  source TEXT,                     -- JSON {documentIds, noteIds, topics}
  score REAL, out_of REAL, started_at INTEGER, finished_at INTEGER, created_at INTEGER NOT NULL
);
ALTER TABLE practice_items ADD COLUMN quiz_id TEXT;
ALTER TABLE practice_items ADD COLUMN kind TEXT DEFAULT 'short';   -- short | mcq
ALTER TABLE practice_items ADD COLUMN choices TEXT;                -- JSON string[] for mcq
ALTER TABLE practice_items ADD COLUMN cite TEXT;                   -- JSON {documentId, page}
```

Questions stay in `practice_items`, so weakness ranking, the error log and review need no change.

### 2.2 Generation

- **`lib/study/ai.ts`:** `generateQuiz({ course, sources, count, kinds })`.
  - It retrieves chunks per chosen topic with `searchCourse`, or takes chunks from the chosen files.
  - It asks for questions in a strict text form:
    `Q: … / A) … B) … C) … D) … / Answer: B / Why: … / Source: [n]`
  - A short-answer question has no choices.
- **`parseQuiz(text)`** is a parser with tests. It drops a question whose answer letter has no matching choice, or that has duplicate choices.
- When fewer than half the requested questions parse, it retries once, then shows what it got.
- The student can edit or delete each question before starting.

### 2.3 Taking it

- **`app/study/quiz.tsx`:** one question per screen.
  - **Quiz mode:** instant feedback after each answer, showing Why and the source chip.
  - **Test mode:** a countdown with no feedback until the end; it is submitted automatically at 0.
  - MCQ is auto-marked. Short answers use the existing `suggestMark`, which the student can override, and marks out of N use the existing `out_of`.
- **End screen:** score, the missed items (sent to `logError` by the existing rule), and "Make cards from what I missed".
- Course weakness recomputes on return, which already happens on focus.

Tests:
- `parseQuiz` handles good, missing and duplicate input.
- The test timer submits automatically when it reaches 0.
- A missed MCQ creates an error log entry.

---

## Phase 3: phone and Google calendar, both ways (0.2.23)

### 3.0 How it pairs today, and the design

Today the app only **reads** the phone calendar.
- `lib/native/calendar.ts` reads every calendar for the chat assistant and the preparation screen.
- `app/appointment/new.tsx` opens the phone's own "new event" screen, and the student saves the event there.
- Study classes, exams and Beginora reminders never reach the phone calendar.
- Phone and Google events never appear in Study.

**The Google link works offline, with no sign-in.**
- On Android, a Google account added to the phone already syncs Google Calendar into the phone's calendar store.
- Beginora writes into that store. Android keeps the change offline, and the Google sync adapter streams it to Google when the network returns.
- Reading works the same way: Google events are already on the phone, including offline, from the last sync.
- So "connect Google" means picking the student's Google calendar on the phone. It needs no OAuth, no API keys and no server.

**Correction to the first draft:** a calendar that Beginora creates itself is a *local* calendar. Android never syncs local calendars to Google. The target must be a calendar whose `source.type` is `com.google`.

### 3.1 Data (migration v12)

```sql
CREATE TABLE IF NOT EXISTS calendar_links (
  key TEXT PRIMARY KEY,          -- e.g. "event:<studyEventId>:rule0:day1", "exam:<courseId>"
  calendar_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  hash TEXT NOT NULL,            -- of title|time|place|rule, to skip unchanged writes
  removed_by_user INTEGER DEFAULT 0
);
```

Prefs gain two settings:
- `studyCalendarId`: the target calendar, or null when sync is off.
- `studyCalendarAlarms`: false by default.

### 3.2 Choose the calendar

`app/study/settings.tsx` gets "Sync to calendar". It asks for calendar permission and lists the writable calendars (`allowsModifications`), grouped by account.
- The default is the primary calendar of the first `com.google` source.
- When the phone has no Google account, for example a Huawei phone without Google services, it offers a local "Beginora Study" calendar. It says plainly that this one stays on the phone.
- The student can pick a different Google calendar, such as one named "School" that they created on the Google Calendar website.

### 3.3 Write: `lib/study/calendar-sync.ts`

- **Classes are recurring events, not 14 days of copies.** Each rule day becomes one weekly event with a `recurrenceRule` of `{ frequency: WEEKLY, endDate: semester end }`, with `timeZone` set to the rule's `tz`.
  - `daysOfTheWeek` is iOS-only in `expo-calendar`, so a Monday-and-Wednesday class becomes two events.
  - This means a handful of writes per semester instead of hundreds, so Google sync stays clean.
- **Exams:** one event each, from `exam_at`.
- **Beginora reminders:** a second toggle, "Also add reminders", writes timed tasks and reminders as single events.
- **Ownership:**
  - Every event's notes end with `Added by Beginora · beginora:<key>`.
  - Before creating, the app scans the target calendar for that marker and adopts any match. After a reinstall or a restore, it therefore updates instead of duplicating.
- **Sync rule:** the app is the source of truth for the events it wrote.
  - Changed hash: update the event.
  - Event deleted by the student in Google: set `removed_by_user` and never recreate it.
  - Edited in Google: Beginora's next change overwrites it. The settings screen says so.
- **Removal:** these actions delete Beginora's events in that calendar:
  - turning sync off;
  - archiving a semester, which deletes the events for its courses;
  - deleting a course or an event.
  The app never touches events without the marker.
- **When it runs:** a run is a no-op for unchanged events. It runs:
  - after any change to the timetable, exams or reminders;
  - on app start, debounced, the same place as `refreshStudyAlerts()`.
- **Alarms:** calendar alarms stay off by default, so there are no double alerts with Beginora's own. The setting is "Also alert from calendar".

### 3.4 Read: phone and Google events inside Study

- `getBusyEvents(from, to)` uses the existing reader in `lib/native/calendar.ts`. It drops events carrying the `beginora:` marker, so Beginora's own events are not shown twice or imported back.
- **WeekGrid** shows those events as grey "busy" blocks with their title, read by TalkBack as "Busy, Dentist, 2 to 3 pm".
- **`generatePlan`** gets an optional `busy` list. It does not place a study block that overlaps a busy event; that block moves to the next free study block that day, or is dropped. Add a test for this.
- **Import:** `app/study/calendar-import.tsx` lists the next 30 days.
  - Tapping an event turns it into a class (a weekly rule from its weekday and time), an exam (sets `exam_at`) or a one-off study event.
  - The imported event's id is stored, so a second import does not duplicate it.

### 3.5 Not doing

- **Google Tasks** (Google's "reminders" and tasks) are not in the phone's calendar store. Reading them needs OAuth and the online Tasks API, so they are left out.
- **Google Calendar API sign-in.** The phone's sync adapter already gives offline-first, two-way streaming.

### 3.6 Tests

- Recurrence: a Monday-and-Wednesday 10:00–12:00 rule gives two weekly events ending at the semester end, in the rule's time zone.
- Marker adoption: an existing marked event is updated, not duplicated.
- `removed_by_user` stops recreation.
- Turning sync off deletes marked events only.
- Busy events overlapping a study block move or drop it.
- Our own marked events are filtered out of the busy list and the import list.

### 3.7 Phone test

- Add a class offline. Turn the network on, and check that it appears in Google Calendar on the web within a few minutes.
- Delete it in Google, and check that Beginora does not bring it back.

---

## Phase 4: backup (0.2.24)

- **`lib/study/backup.ts`:**
  - `exportBackup()` copies the SQLite file using `VACUUM INTO` to a temporary path, then zips it with `jszip` together with `study-images/` and `study-files/`. It shares the zip with `expo-sharing`, added in Phase 1.
  - `importBackup(uri)` unzips the file and checks that the database opens and that `user_version` is ≤ the current version. It replaces the files only after that check passes.
  - Before replacing anything, it closes the database connection, then makes a copy of the current database. The app reloads with `expo-updates`' `reloadAsync`, or asks for a restart.
- After a restore, calendar sync re-adopts events by their `beginora:` marker, so nothing is duplicated.
- Model files are not included, because they are hundreds of MB. After a restore, the app tells the student which models to download again.
- Settings → "Back up Study" and "Restore".

Test: export, then import, round-trips a course, a note, a card and a quiz in a test database.

---

## Order, size and risk

| Phase | Main files | Size | Main risk |
|-------|-----------|------|-----------|
| 0 | model-store, embed-engine, ai.ts, tutor.tsx | Small | Existing documents indexed with mismatched vectors need re-indexing |
| 1 | parsers, document-manager, summarise.ts, retrieve.ts, course hub, reader | Large | Summarise speed on a phone with a 1.2B model; PPTX layouts vary |
| 2 | quiz.tsx, ai.ts, migration v11 | Medium | A small model's MCQs can be wrong, so the student review step stays |
| 3 | calendar-sync.ts, calendar-import.tsx, plan.ts | Medium | Google sync delay is the phone's, not ours; edits made in Google get overwritten |
| 4 | backup.ts | Small | A restore over a newer schema, which the version check blocks |

Phase 1 is the biggest. When it is too slow to test in one go, split it: 1a is materials, retrieval and chat; 1b is the per-file and course summaries.
