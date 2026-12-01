# Beginora Study mode: plan

Date: 1 December 2026. Study mode lives inside Beginora (not a separate app). It is for university and college students anywhere, phone first; a laptop version comes later. It is local first: the phone model first, then the user's online model, then rules.

## Decisions from the owner

| Topic | Decision |
|---|---|
| Product | A **Study mode inside Beginora**. It shares tasks, voice, reminders, routines and storage. |
| Users | Students anywhere, in Nigeria and abroad. |
| Time zone | **Detected automatically** from the phone and stored with each event. No manual override. |
| Views | A **day view** (time blocks) **and** a **week grid** (timetable style). |
| Notes | **Markdown, code blocks and LaTeX equations**, plus the student's **own diagrams**, which the AI reads and gives feedback on. |
| Listening | Notes can be **played aloud like a podcast**, and a **spoken walk-through** explains a note and checks understanding. |
| Memory | **Flashcards** with a **memory palace** (a place and a vivid picture per card). |
| Where | **Study is its own tab** (the fifth). |
| Semester end | Courses are **archived** with their semester (hidden, kept). |
| Practice questions | **Students type their own, and AI generates them** from their notes. |
| Marking | **Self-marking** (Got it / Partly / Missed with sureness), or **marks out of N** for past papers. |
| Weakest course | **A mix of** confidence rating, practice score and error count. |
| Spaced review | **The student chooses:** fixed intervals or adaptive (SM-2). |
| Day types | A **default per weekday**, and the student can change any single day. |
| Timetable input | **All of:** spoken (main), typed, imported from a **photo** or a **PDF**. |
| Course setup | The student guides it: course list per semester, course synopsis (outline), timetable. |
| Exams and deadlines | The student provides exam dates; plans run up to them. |
| Devices | Phone only for now. |

## How the key parts work

**Time and recurrence**
- Each event stores: start date and optional end date, start and end time, weekdays (for example Mon/Tue/Thu), the IANA time zone detected when it was created, category, course, and alert offsets (for example 30 and 10 minutes before).
- Different days can have different times: Mon/Tue/Thu 19:00 and Wed/Fri/Sat/Sun 20:00 are two rules of the same block.
- Past sessions can be logged (backfilled). Times in the past are accepted for logs; only alerts must be in the future.

**Alerts**
- Android limits how many alarms an app can have waiting, so Beginora schedules alerts for the **next 14 days** and tops them up when the app opens and in the existing background task.

**Weakest course score** (0 to 1; higher means weaker; shown with its reasons):
- 40%: low confidence (the student's 1–5 rating);
- 35%: low practice accuracy (the last 20 questions);
- 25%: unresolved errors in the error log, compared with the student's other courses.

Courses with an exam within 14 days get extra weight. The student can always override the pick.

**Self-marking (recommended)**
- After each question: **Got it / Partly / Missed**, plus "How sure were you?" (1–3).
- "Missed", or "Got it" while unsure, goes to the error log automatically.
- When a model is available, Beginora can also compare the answer with the worked solution and suggest a mark; the student has the final say.

**Spaced review** (the student picks in Study settings)
- **Fixed:** review again after 1, 3, 7, 14 and 30 days.
- **Adaptive (SM-2):** the next review moves earlier or later based on each self-mark.

**Timetable import.** Every route ends on one **review screen** before anything is saved:
- **Spoken or typed:** for example "CSC201 lecture, Mondays and Thursdays 8:30 to 11, LT2, remind me 30 minutes before". This extends the existing schedule reader.
- **PDF:** the text is read on the phone (pdf.js is already in the app). Course codes and times are found by rules first, then the phone model, then the online model.
- **Photo:** an optional on-phone vision model (SmolVLM 500M through llama.rn) reads it, then the user's online model if it accepts images. This replaced Google ML Kit, whose React Native package was last updated in September 2025 and carried a 16 KB page-size risk.

**Course synopsis**
- The student speaks, types or imports the course outline.
- It becomes a topic list per course, which the plan generator and the question generator use.

## Build phases (each one ships on its own, with tests)

**Phase 1: Study foundations**
1. Database:
   - `semesters` and `courses` (code, title, credit load, online or in-person and location, colour, confidence 1–5, synopsis topics);
   - `study_events` with the recurrence rules above, time zone and alert offsets.
2. A pure recurrence engine to expand the rules into dated blocks for any range, with tests for weekday subsets, date ranges and time zones.
3. A **Study** tab, the fifth tab (the Apple guidelines allow at most five), with a day view and a week grid of blocks coloured by course.
4. Alerts with several offsets per event, defaults per category, and the 14-day rolling schedule.

**Phase 2: Courses and timetable input**
1. The course manager and semester setup.
2. Timetable input by voice and typing (follow-up questions fill in anything missing), PDF import, photo import, and the review screen.
3. A student step in onboarding: "Are you a student? Let's add your courses."

**Phase 3: Day types and the study plan generator**
1. Day types (Lecture Day, Free Day, Weekend Deep Work …) with reusable blocks, defaults per weekday, and changes for single dates.
2. Exam dates per course.
3. The plan generator: choose a date range up to the exams, then fill the day-type blocks with topic study, lecture review, timed mock papers and **weakest-course slots** near the end. Everything can be edited before saving.

**Phase 4: Study workspace**
1. Notes per course and topic: Markdown, code blocks and **LaTeX** (KaTeX inside a WebView, bundled so it works offline), plus formula sheets.
2. A session checklist on every study block (default: "Learn the topic, then practice 5 questions"; changeable).
3. A practice log: the question, the worked solution and the self-mark. Questions typed by the student or **generated from the notes** (local first).

**Phase 5: Error log and spaced review**
1. Flag a missed question or weak concept from any session; it goes to the course's error log.
2. A daily **"Error log & plan tomorrow"** block and a weekly **"Weekly review"** block show unresolved errors due for review and the relevant formula sheets.
3. The review schedule: fixed or SM-2, as the student chose.

**Phase 6: Study by voice**
- For example: "Add my lecture…", "log a practice session for MTH101", "what's my weakest course?", "plan my exam prep from today to 15 January", "open my CSC201 notes".

**Already done and reused:** routines and habit blocks (morning, wind-down, micro-learning), Focus timers, reminders, weekly planning, the journal, voice and the schedule reader.

## New dependencies (all native, so each needs a new APK build)

| Package | Version | For | Risk |
|---|---|---|---|
| `react-native-webview` | 14.0.1 | Showing LaTeX equations with KaTeX | Low |
| `katex` | 0.19.1 | Equation rendering, bundled offline | Low |
| `expo-image-picker` | 58.0.10 | Timetable photos | Low |

## Not now

- A laptop or desktop version, manual time-zone override, cloud sync, FSRS (SM-2 is used; `ts-fsrs` is the upgrade path).

## Status

All phases were built in one run for version 0.2.19 (see the changelog). The three open questions were answered: Study is its own tab, courses are archived with their semester, and past papers are marked out of N.

## Research notes

- **Spaced review:** `ts-fsrs` (MIT, FSRS v6) is the strongest TypeScript scheduler; SM-2 is a few lines and enough for now.
- **Equations:** WebView wrappers around KaTeX (for example `react-native-katex`) exist; Beginora renders KaTeX to MathML itself, so no fonts or stylesheets are bundled.
- **Vision on the phone:** llama.rn 0.11 supports multimodal models with an image projector (`initMultimodal`). SmolVLM 500M (437 MB + 109 MB) is the smallest usable one; Qwen2.5-VL 3B reads text better but is about 2.8 GB.
- **Similar open-source apps:** study planners in Expo (for example `vishantmehta/study-app-mobile`) and flashcard apps (for example FlashWords, SM-2 with Zustand) confirmed the approach; none had a licence and scope that made copying code worthwhile.
- **React Native practice followed:** uncontrolled text inputs for long notes, no barrel imports, and a 16 KB page-size check (`zipalign -c -P 16 -v 4`) on the release APK for the new native libraries.
