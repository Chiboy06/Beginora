# Study phone test log

Fill in one row per check on a real phone. "Fail" rows become fixes before the next phase starts.

**Phone:**
**RAM:**
**Android version:**
**APK:** 0.2.21 (build 23)

**Models**
- **Chat:**
- **Embedding:**
- **Vision:**
- **Online AI:** on or off

## Do these first (0.2.21)

| Check | How | Expected | Result |
|-------|-----|----------|--------|
| Update keeps data | Install over 0.2.20 | Tasks, notes and courses still there | |
| Microphone | Talk → tap the orb → allow → speak | Your words appear | |
| Guide | Today → Finish setting up → allow the microphone → go back | That step is ticked | |
| Upload | Course → Files → add a 50+ page PDF | Page count moves, then "Ready" | |
| Upload survives | Close the app while it reads, reopen | It carries on | |
| Topics | After "Ready" | Topics offered, one tap adds them | |
| Cards | Flashcards → pick the file → Make cards | Cards appear one batch at a time | |
| Quiz | Quizzes → New → pick the file | Questions from that file | |
| Photo timetable | Import → Camera, airplane mode, no picture model | Classes found | |
| Spoken journal | You → Journal → talk | Text and a face, both editable | |
| Italian | Settings → language → restart | Screens in Italian, Italian speech understood | |
| Rest game | Finish a focus → Rest | Ends after 30 seconds | |
| Speed test | Settings → Advanced → Speed test | Picks a number, chat still works | |
| Smoothness | Scroll Today, Plan, Study | No stutter | |

## Models (0.2.20 fixes)

| Check | How | Expected | Result | Notes |
|-------|-----|----------|--------|-------|
| MiniLM role | Models screen, look at all-MiniLM-L6-v2 | "Used for: searching your documents", no "Use this model" | | |
| Role switch | Tap "Use for chat", then "Use for documents" | The label and buttons change | | |
| Re-index | Documents screen, after switching embedding model | "Re-index N documents" button, then it disappears | | |
| Document answer | Chat: ask about an imported PDF | Answer quotes the document | | |

## Study AI with LFM2.5 1.2B

| Check | How | Expected | Result | Seconds |
|-------|-----|----------|--------|---------|
| No model | Unload all models, online off, tap Generate questions | Instant message on how to get a model | | |
| Questions | Note → Generate questions | 5 Q/A pairs | | |
| Flashcards | Note → Make cards | Cards saved | | |
| Walk-through | Note → Talk me through it | Waits for "Start walk-through", then speaks | | |
| Mic interrupts | Tap the mic while the tutor speaks | Speech stops, then it listens | | |

## Timetable import

| Source | Input used | Result | Classes found or missed |
|--------|-----------|--------|---------------------|
| Typed | | | |
| Voice ("Add my lecture CSC201 Mondays 8 to 10") | | | |
| PDF with text | | | |
| Scanned PDF (no text layer) | | | Expected: fails, with a message |
| Photo from gallery | | | Needs the vision model or online AI |
| Camera | | | Needs the vision model or online AI |

## Other Study checks

| Check | Result | Notes |
|-------|--------|-------|
| Alert rings before a class | | |
| Equation note displays | | |
| Diagram "Read with AI" | | |
| Listen to a note | | |
| Flashcard review and memory palace | | |
| Past question marked out of 10 | | |

## Course files, summary and chat

Needs a document-search model (all-MiniLM-L6-v2 or Nomic Embed) and a chat model.

| Check | How | Expected | Result | Seconds |
|-------|-----|----------|--------|---------|
| Add PDF | Course → Files → Add file | Indexed, passage count shown | | |
| Add PowerPoint | Add a .pptx with speaker notes | Slides and "Notes:" text in the reader | | |
| Old .ppt | Add a .ppt | Asks for .pptx | | |
| No search model | Remove the embedding model, add a file | Message on which model to add | | |
| Reader | Tap a file | Pages or slides; Listen plays; Open original works | | |
| Long-press a page | Ask about it / Make flashcards / Make questions | Each works and cites the page | | |
| Summarise | Files → Summarise this course | Overview, topics, "Likely in the exam" | | |
| Stop and resume | Stop mid-way, then summarise again | Carries on, does not restart | | |
| Out of date | Edit a note after summarising | "Out of date" shows | | |
| Use topics | Tap "Use these topics" | Topics added to the course | | |
| Chat | Chat with CSC201 → ask a question | Answer with source chips; chip opens the page | | |
| Note in chat | Write a note, leave it, ask about it in chat | Chat finds it | | |
| Delete course | Delete a course with files | Files, chats and quizzes gone | | |

## Quizzes and tests

| Check | How | Expected | Result |
|-------|-----|----------|--------|
| Quiz, mixed, 10 | Quizzes → New → Write the questions | Up to 10 questions for review | |
| Delete a question | Delete one in the check list | Gone from the quiz | |
| Multiple choice | Tap a choice | Right answer shown, with reason and source | |
| Short answer | Type and check | Suggested mark, can change it | |
| Timed test | Test, 10 min | Countdown in the title; no answers until the end | |
| Time up | Let the timer run out | Hands in and marks | |
| Results | After finishing | Score, missed in error log, change a mark updates score | |
| Cards from misses | Tap "Make flashcards from what I missed" | Cards added | |

## Phone and Google calendar

| Check | How | Expected | Result |
|-------|-----|----------|--------|
| Link | Study settings → Link a calendar → pick the Google one | Classes appear as weekly events in Google Calendar on the phone | |
| Offline | Airplane mode, add a class, then go online | Event reaches calendar.google.com after sync | |
| Edit a class | Change its time in Beginora | Calendar event moves, no duplicate | |
| Deleted in calendar | Delete one event series in Google Calendar, then open Study | Not added back | |
| Reinstall | Backup, reinstall, restore, link the same calendar | No duplicates | |
| Busy time | Have a calendar event this week | Grey block in the week grid | |
| Exam plan | Make a plan over a day with calendar events | No study block on top of them | |
| Import | Settings → Import events | Event becomes class / exam / study block, then hides | |
| Stop link | Stop calendar link | Only Beginora's events removed | |

## Backup

| Check | How | Expected | Result |
|-------|-----|----------|--------|
| Save | Study settings → Save a backup → Drive | Zip saved | |
| Restore | Restore from that zip | App restarts with the data, pictures and files | |
| Wrong file | Restore from a random zip | "Not a Beginora backup", nothing changed | |
