# Study mode v2: critique and plan

Written 8 December 2026, against 0.2.19 (commit 8c04c15). Nothing here is built yet.

## 1. Answers to the open questions

### How the installed models work together

Beginora uses two kinds of model, and each does a different job.

| Role | Example | What it does |
|------|---------|--------------|
| Chat model ("primary") | LFM2.5 1.2B Instruct, Qwen3 | Writes every answer, question, card and summary |
| Embedding model | all-MiniLM-L6-v2, Nomic Embed | Turns text into numbers so the app can find the right page of a document |

They run side by side: `lib/llm/embed-engine.ts` keeps a second llama.rn context only for embeddings.

**Bug found:** a model added from a Hugging Face repo is always saved with `role: "primary"` (`lib/store/model-store.ts`, `runDownload` and the file-import path). So all-MiniLM-L6-v2 is listed as a chat model and is never used for documents. Only the catalog's Nomic Embed gets the `embedding` role.

**Second issue:** queries get the Nomic prefixes `search_query:` and `search_document:`. MiniLM was not trained on them. Retrieval still works but is a little worse.

**Third issue:** documents are used only by the main chat's `query_document` tool. Study mode never reads them.

### Why the study chat does not work

- There is no course-level chat. The only conversation is "Talk me through it", which opens from one note.
- It sees only the first 5,000 characters of that note. It never sees documents.
- It asks for a 1.7B model or larger. LFM2.5 1.2B can answer, but it is below the size the error message names.
- The exact failure on the phone is not known. The error text or a screen recording is needed to confirm the cause.

### Is the timetable from PDF, photo or camera working?

The code exists, but it is untested on a phone.
- **PDF:** reads the text layer only. A scanned PDF has none.
- **Photo and camera:** need the 545 MB vision model, or an online model.

## 2. What similar apps get wrong, and how Beginora wins

| App | What users complain about | What Beginora does instead |
|-----|---------------------------|----------------------------|
| NotebookLM | Online only. 50 chats a day on the free plan. Audio Overviews capped behind a paid plan. With many sources it repeats one or two documents. Locked to Gemini. | Offline with no caps. Choose the sources per course. Every answer cites its page. Use any model. |
| Quizlet | Learn mode and offline access moved behind a paywall (Plus is $7.99 a month). | Everything is free and offline. |
| Knowt and StudySmarter | AI cards with the definitions flipped. Free features shrinking. | Every AI card shows the passage it came from. The student checks and edits it before saving. |
| Anki and AnkiDroid | Steep setup. Dated UI. Review notifications unreliable on Android. | No setup: a deck per course is automatic. Exact alarms already work. |
| MyStudyLife | A good timetable, but holds no course content and has no tutor. | Timetable, materials, tutor and review in one place. |

What students praise, and Beginora should match: NotebookLM's click from an answer to the exact page and paragraph, and Anki's spaced repetition that works.

Sources:
- [G2: NotebookLM](https://www.g2.com/products/google-notebooklm/reviews_and_filters)
- [Trustpilot: NotebookLM](https://ca.trustpilot.com/review/notebooklm.google)
- [TechRadar: NotebookLM review](https://www.techradar.com/pro/notebooklm-review)
- [Trustpilot: Quizlet](https://ca.trustpilot.com/review/www.quizlet.com?page=5)
- [Flashcard apps ranked, 2026](https://unstar.app/blog/quizlet-anki-brainscape-knowt-studysmarter-flashcard-study-apps-ranked-2026)
- [Trustpilot: Knowt](https://nz.trustpilot.com/review/knowt.io)
- [G2: Anki](https://www.g2.com/products/anki/reviews_and_filters)
- [AnkiWeb FSRS forum](https://forums.ankiweb.net/c/anki/fsrs/19.md?page=1)
- [MyStudyLife on the App Store](https://apps.apple.com/app/id910639339)
- [Offline LFM2 and RAG tutor (DEV)](https://dev.to/ksirailway_base/how-i-built-an-offline-ai-tutor-that-actually-understands-textbooks-lfm2-rag-1mpm)
- [Offline RAG with a small model (arXiv 2510.06255)](https://www.arxiv.org/abs/2510.06255)

## 3. Critique of Beginora's Study mode today

**Usability**
1. Study is a set of separate screens, with no course hub. Notes, practice, cards and the tutor each sit behind a different button.
2. Content can only be typed in. A student cannot attach the lecturer's slides or PDF, which is where most course content lives.
3. Questions and cards are made from one note at a time. They cannot cover a whole topic or the whole course.
4. The AI fails without a 1.7B+ model and only says so after the student has waited.
5. Class times are not sent to the phone calendar, so they do not appear in Google Calendar.

**Accessibility**
1. WeekGrid blocks need TalkBack labels that give the course, time and place.
2. Grid text does not grow with the system font size.
3. Math is in a WebView, so TalkBack reading of the MathML needs checking on a device.
4. The tutor starts talking as soon as it opens. It should wait for a tap, matching the earlier "keep quiet and hear me" request.

**Scale**
1. Retrieval loads every chunk into memory (`getAllChunks`). A semester of slides, about 5,000 to 10,000 chunks, still fits. Filtering by course keeps it small.
2. All data lives on one phone. A lost phone means a lost semester. No backup exists.

**Trust**
1. AI output is saved without the student seeing its source.
2. Notes over 5,000 characters are silently cut.

## 4. Plan

The phases are in order. Each phase ships as its own APK so it can be tested on the phone.

### Phase 0: fixes (small, do first)

- **Embedding role.** When a downloaded GGUF's name contains `embed`, `MiniLM`, `bge` or `e5`, save it with `role: "embedding"`. Let a model's role be changed on the Models screen.
- **Prefixes.** Use the `search_query:` and `search_document:` prefixes only for Nomic models.
- **Error before waiting.** Check for a usable model before starting AI work. Allow LFM2.5 1.2B: replace the "1.7B" wording with a format check plus one retry.
- **Tutor waits.** The tutor waits for a tap before its first reply.
- **Phone test.** Test timetable import from typed text, voice, PDF, photo and camera, and write down what fails.

### Phase 1: course hub with materials and course chat (the core)

The course screen becomes tabs: **Chat · Materials · Notes · Quiz · Cards**.

- **Materials tab.** Upload PDF, DOCX, PPTX, TXT and MD files.
  - Reuse `importAndIndexDocument`.
  - Migration v9 adds `course_id` to `documents`.
  - Add a PPTX parser: `jszip` is already installed, so read the `a:t` text of each `ppt/slides/slideN.xml`, keeping the slide number.
  - Text only for now. Slide images can be added later through the vision model.
- **Topics and summary.** "Make topics and a summary" runs per material, in the background, with progress.
  - Summarise one section at a time, then merge.
  - Cache the result, so it runs once per file and not on every open.
  - The student checks the topics, which then fill `courses.topics`.
- **Whole-course summary** (added on request).
  - Built from the cached per-file summaries, not the raw text, so it stays fast however large the course is.
  - It is marked out of date when files change. Updating it re-runs only the new files.
  - Details are in [STUDY_MODE_V2_IMPLEMENTATION.md](STUDY_MODE_V2_IMPLEMENTATION.md) §1.4.
- **Chat tab.** One chat per course, saved in a `study_chats` table.
  - Each question searches that course's chunks only, then answers with citations such as "Slide 12" or "p. 4".
  - Tapping a citation opens that page in the reader.
  - Voice in and voice out reuse `listen()` and `useReader`.
- **Reader.** Open a material inside the app and read it.
  - Select or long-press text to choose Ask, Make card or Make question.

### Phase 2: quizzes and tests

- **Quiz.** 5 to 20 questions, from chosen materials, notes or topics, in multiple-choice or short-answer form.
  - Short answers are AI-marked, with the student allowed to override (the existing `suggestMark` flow).
- **Test mode.** Timed, with no hints, and marks out of N, so it feels like exam conditions.
- **Scoring.** Results go into `practice_items`. That feeds weakness ranking and the error log, which already exist.
- **Sources on cards.** Cards made from materials show the source passage and stay editable before saving.

### Phase 3: phone and Google calendar, both ways

- **Write:** classes become weekly recurring events, plus exams and optionally reminders. They go into the student's own **Google calendar on the phone**.
  - Android stores them offline and streams them to Google when online. No sign-in is needed.
  - Phones without a Google account get a local calendar instead, which does not sync.
- **Read:** phone and Google events show as "busy" in the Study week. The planner does not put study blocks on top of them.
- **Import:** turn any calendar event into a class, an exam or a study event.
- Beginora marks its own events. It never edits anything else and never duplicates after a reinstall.
- Details are in [STUDY_MODE_V2_IMPLEMENTATION.md](STUDY_MODE_V2_IMPLEMENTATION.md) Phase 3.

### Phase 4: backup

- Export everything to one zip of the SQLite tables, images and materials. Import it again on any phone, sharing the zip through any app such as Drive or WhatsApp.

## 5. Not doing, and why

- **Google sign-in and the Calendar and Tasks APIs.** They need OAuth and a network. Android's own Google sync already streams the calendar both ways offline-first. Google Tasks stays out.
- **Laptop app.** Deferred by an earlier decision.
- **Class sharing or a lecturer side.** That is a full LMS with accounts and servers. It is out of scope for an offline, single-student app.
- **FSRS scheduler now.** SM-2 plus fixed steps is enough until real review data exists. `ts-fsrs` stays the upgrade path.
