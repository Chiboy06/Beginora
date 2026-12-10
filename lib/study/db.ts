// Study mode storage on the app's SQLite database (tables from migration 8).

import { v4 as uuid } from "uuid";
import { getDatabase } from "../storage/database";
import { deviceTimeZone, toDateKey } from "./recurrence";
import { COURSE_COLOURS, DEFAULT_DAY_TYPES, DEFAULT_WEEK, type ChatMessage, type Course, type DayType, type Flashcard, type PracticeItem, type Quiz, type Semester, type StudyError, type StudyEvent, type StudyLog, type StudyNote } from "./types";

const json = <T>(s: string | null, fallback: T): T => {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
};

// --- Semesters and courses ---

export async function getSemesters(): Promise<Semester[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<any>("SELECT * FROM semesters ORDER BY archived ASC, created_at DESC");
  return rows.map((r) => ({ id: r.id, name: r.name, startsOn: r.starts_on, endsOn: r.ends_on, archived: !!r.archived, createdAt: r.created_at }));
}

export async function saveSemester(s: Semester): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "INSERT OR REPLACE INTO semesters (id, name, starts_on, ends_on, archived, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    s.id, s.name, s.startsOn, s.endsOn, s.archived ? 1 : 0, s.createdAt,
  );
}

// The semester new courses go into: the newest one not archived, made if none.
export async function currentSemester(): Promise<Semester> {
  const open = (await getSemesters()).find((s) => !s.archived);
  if (open) return open;
  const s: Semester = { id: uuid(), name: "This semester", startsOn: toDateKey(new Date()), endsOn: null, archived: false, createdAt: Date.now() };
  await saveSemester(s);
  return s;
}

function toCourse(r: any): Course {
  return {
    id: r.id,
    semesterId: r.semester_id,
    code: r.code,
    title: r.title,
    credits: r.credits,
    mode: r.mode,
    location: r.location,
    colour: r.colour,
    confidence: r.confidence,
    topics: json<string[]>(r.topics, []),
    examAt: r.exam_at,
    createdAt: r.created_at,
  };
}

// Courses of semesters that are not archived, unless all are asked for.
export async function getCourses(includeArchived = false): Promise<Course[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<any>(
    `SELECT c.* FROM courses c JOIN semesters s ON s.id = c.semester_id ${includeArchived ? "" : "WHERE s.archived = 0"} ORDER BY c.code`,
  );
  return rows.map(toCourse);
}

export async function getCourse(id: string): Promise<Course | null> {
  const d = await getDatabase();
  const r = await d.getFirstAsync<any>("SELECT * FROM courses WHERE id = ?", id);
  return r ? toCourse(r) : null;
}

export async function saveCourse(c: Course): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    `INSERT OR REPLACE INTO courses (id, semester_id, code, title, credits, mode, location, colour, confidence, topics, exam_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    c.id, c.semesterId, c.code, c.title, c.credits, c.mode, c.location, c.colour, c.confidence, JSON.stringify(c.topics), c.examAt, c.createdAt,
  );
}

export async function newCourse(fields: Pick<Course, "code" | "title" | "credits"> & Partial<Course>): Promise<Course> {
  const sem = await currentSemester();
  const existing = await getCourses();
  const same = existing.find((c) => c.code === fields.code);
  if (same) return same;
  const c: Course = {
    id: uuid(),
    semesterId: sem.id,
    mode: "in_person",
    location: null,
    colour: COURSE_COLOURS[existing.length % COURSE_COLOURS.length],
    confidence: 3,
    topics: [],
    examAt: null,
    createdAt: Date.now(),
    ...fields,
  };
  await saveCourse(c);
  return c;
}

// Deleting a course takes its notes, questions, errors and timetable with it.
export async function deleteCourse(id: string): Promise<void> {
  const d = await getDatabase();
  await d.withTransactionAsync(async () => {
    for (const t of ["study_notes", "practice_items", "study_errors", "study_events", "flashcards"]) {
      await d.runAsync(`DELETE FROM ${t} WHERE course_id = ?`, id);
    }
    await d.runAsync("DELETE FROM courses WHERE id = ?", id);
  });
}

// --- Events ---

function toEvent(r: any): StudyEvent {
  return {
    id: r.id,
    courseId: r.course_id,
    title: r.title,
    category: r.category,
    rules: json(r.rules, []),
    startDate: r.start_date,
    endDate: r.end_date,
    tz: r.tz,
    alerts: json(r.alerts, []),
    location: r.location,
    checklist: json(r.checklist, []),
    createdAt: r.created_at,
  };
}

// Events of archived semesters' courses stay out of the timetable.
export async function getEvents(): Promise<StudyEvent[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<any>(
    `SELECT e.* FROM study_events e
     LEFT JOIN courses c ON c.id = e.course_id
     LEFT JOIN semesters s ON s.id = c.semester_id
     WHERE e.course_id IS NULL OR s.archived = 0`,
  );
  return rows.map(toEvent);
}

export async function getEvent(id: string): Promise<StudyEvent | null> {
  const d = await getDatabase();
  const r = await d.getFirstAsync<any>("SELECT * FROM study_events WHERE id = ?", id);
  return r ? toEvent(r) : null;
}

export async function saveEvent(e: StudyEvent): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    `INSERT OR REPLACE INTO study_events (id, course_id, title, category, rules, start_date, end_date, tz, alerts, location, checklist, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    e.id, e.courseId, e.title, e.category, JSON.stringify(e.rules), e.startDate, e.endDate, e.tz, JSON.stringify(e.alerts), e.location, JSON.stringify(e.checklist), e.createdAt,
  );
}

export async function saveEvents(events: StudyEvent[]): Promise<void> {
  const d = await getDatabase();
  await d.withTransactionAsync(async () => {
    for (const e of events) await saveEvent(e);
  });
}

export async function deleteEvent(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM study_events WHERE id = ?", id);
}

export function makeEvent(fields: Pick<StudyEvent, "title" | "category" | "rules"> & Partial<StudyEvent>): StudyEvent {
  return {
    id: uuid(),
    courseId: null,
    startDate: toDateKey(new Date()),
    endDate: null,
    tz: deviceTimeZone(),
    alerts: [],
    location: null,
    checklist: [],
    createdAt: Date.now(),
    ...fields,
  };
}

// --- Day types ---

export async function getDayTypes(): Promise<DayType[]> {
  const d = await getDatabase();
  let rows = await d.getAllAsync<any>("SELECT * FROM day_types ORDER BY created_at");
  if (rows.length === 0) {
    // First use: the starting day types and a default for each weekday.
    const now = Date.now();
    const made = DEFAULT_DAY_TYPES.map((t, i) => ({ ...t, id: uuid(), createdAt: now + i }));
    await d.withTransactionAsync(async () => {
      for (const t of made) await saveDayType(t);
      for (let w = 0; w < 7; w++) await setDayAssignment(`w${w}`, made[DEFAULT_WEEK[w]].id);
    });
    rows = await d.getAllAsync<any>("SELECT * FROM day_types ORDER BY created_at");
  }
  return rows.map((r) => ({ id: r.id, name: r.name, blocks: json(r.blocks, []), createdAt: r.created_at }));
}

export async function saveDayType(t: DayType): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("INSERT OR REPLACE INTO day_types (id, name, blocks, created_at) VALUES (?, ?, ?, ?)", t.id, t.name, JSON.stringify(t.blocks), t.createdAt);
}

export async function deleteDayType(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM day_types WHERE id = ?", id);
  await d.runAsync("DELETE FROM study_days WHERE day_type_id = ?", id);
}

// Keys: "w0".."w6" for the weekday defaults, "YYYY-MM-DD" for one date.
export async function getDayAssignments(): Promise<Record<string, string>> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<{ key: string; day_type_id: string }>("SELECT * FROM study_days");
  return Object.fromEntries(rows.map((r) => [r.key, r.day_type_id]));
}

export async function setDayAssignment(key: string, dayTypeId: string | null): Promise<void> {
  const d = await getDatabase();
  if (dayTypeId) await d.runAsync("INSERT OR REPLACE INTO study_days (key, day_type_id) VALUES (?, ?)", key, dayTypeId);
  else await d.runAsync("DELETE FROM study_days WHERE key = ?", key);
}

// --- Notes ---

function toNote(r: any): StudyNote {
  return { id: r.id, courseId: r.course_id, topic: r.topic, title: r.title, body: r.body, kind: r.kind, images: json(r.images, []), createdAt: r.created_at, updatedAt: r.updated_at };
}

export async function getNotes(courseId?: string): Promise<StudyNote[]> {
  const d = await getDatabase();
  const rows = courseId
    ? await d.getAllAsync<any>("SELECT * FROM study_notes WHERE course_id = ? ORDER BY updated_at DESC", courseId)
    : await d.getAllAsync<any>("SELECT * FROM study_notes ORDER BY updated_at DESC");
  return rows.map(toNote);
}

export async function getNote(id: string): Promise<StudyNote | null> {
  const d = await getDatabase();
  const r = await d.getFirstAsync<any>("SELECT * FROM study_notes WHERE id = ?", id);
  return r ? toNote(r) : null;
}

export async function saveNote(n: StudyNote): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    `INSERT OR REPLACE INTO study_notes (id, course_id, topic, title, body, kind, images, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    n.id, n.courseId, n.topic, n.title, n.body, n.kind, JSON.stringify(n.images), n.createdAt, n.updatedAt,
  );
}

export async function deleteNote(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM study_notes WHERE id = ?", id);
}

// --- Practice ---

function toPractice(r: any): PracticeItem {
  return {
    id: r.id, courseId: r.course_id, topic: r.topic, question: r.question, solution: r.solution, answer: r.answer,
    source: r.source, mark: r.mark, sure: r.sure, score: r.score, outOf: r.out_of, createdAt: r.created_at, markedAt: r.marked_at,
    quizId: r.quiz_id ?? null, kind: r.kind === "mcq" ? "mcq" : "short", choices: json(r.choices, null), cite: json(r.cite, null),
  };
}

export async function getPractice(courseId?: string): Promise<PracticeItem[]> {
  const d = await getDatabase();
  const rows = courseId
    ? await d.getAllAsync<any>("SELECT * FROM practice_items WHERE course_id = ? ORDER BY created_at DESC", courseId)
    : await d.getAllAsync<any>("SELECT * FROM practice_items ORDER BY created_at DESC");
  return rows.map(toPractice);
}

export async function savePractice(p: PracticeItem): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    `INSERT OR REPLACE INTO practice_items (id, course_id, topic, question, solution, answer, source, mark, sure, score, out_of, created_at, marked_at, quiz_id, kind, choices, cite)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    p.id, p.courseId, p.topic, p.question, p.solution, p.answer, p.source, p.mark, p.sure, p.score, p.outOf, p.createdAt, p.markedAt,
    p.quizId, p.kind, p.choices ? JSON.stringify(p.choices) : null, p.cite ? JSON.stringify(p.cite) : null,
  );
}

export async function deletePractice(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM practice_items WHERE id = ?", id);
}

// --- Error log ---

function toError(r: any): StudyError {
  return {
    id: r.id, courseId: r.course_id, topic: r.topic, text: r.text, practiceId: r.practice_id, resolved: !!r.resolved,
    reps: r.reps, ease: r.ease, intervalDays: r.interval_days, dueAt: r.due_at, createdAt: r.created_at,
  };
}

export async function getErrors(opts: { courseId?: string; open?: boolean } = {}): Promise<StudyError[]> {
  const d = await getDatabase();
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.courseId) {
    where.push("course_id = ?");
    args.push(opts.courseId);
  }
  if (opts.open) where.push("resolved = 0");
  const rows = await d.getAllAsync<any>(`SELECT * FROM study_errors ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY due_at ASC`, ...args);
  return rows.map(toError);
}

export async function saveError(e: StudyError): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    `INSERT OR REPLACE INTO study_errors (id, course_id, topic, text, practice_id, resolved, reps, ease, interval_days, due_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    e.id, e.courseId, e.topic, e.text, e.practiceId, e.resolved ? 1 : 0, e.reps, e.ease, e.intervalDays, e.dueAt, e.createdAt,
  );
}

// A new error is first due for review tomorrow.
export async function logError(fields: Pick<StudyError, "courseId" | "text"> & Partial<StudyError>): Promise<void> {
  const now = Date.now();
  if (fields.practiceId) {
    const d = await getDatabase();
    const dup = await d.getFirstAsync<any>("SELECT id FROM study_errors WHERE practice_id = ? AND resolved = 0", fields.practiceId);
    if (dup) return;
  }
  await saveError({ id: uuid(), topic: null, practiceId: null, resolved: false, reps: 0, ease: 2.5, intervalDays: 1, dueAt: now + 86_400_000, createdAt: now, ...fields });
}

export async function deleteError(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM study_errors WHERE id = ?", id);
}

// --- Logged sessions (past ones too) ---

export async function getLogs(sinceDate?: string): Promise<StudyLog[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<any>("SELECT * FROM study_logs WHERE date >= ? ORDER BY date DESC, created_at DESC", sinceDate ?? "0000");
  return rows.map((r) => ({ id: r.id, courseId: r.course_id, eventId: r.event_id, date: r.date, minutes: r.minutes, note: r.note, createdAt: r.created_at }));
}

export async function saveLog(l: Omit<StudyLog, "id" | "createdAt">): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "INSERT INTO study_logs (id, course_id, event_id, date, minutes, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    uuid(), l.courseId, l.eventId, l.date, l.minutes, l.note, Date.now(),
  );
}

// --- Flashcards ---

function toCard(r: any): Flashcard {
  return {
    id: r.id, courseId: r.course_id, topic: r.topic, front: r.front, back: r.back, place: r.place, picture: r.picture,
    reps: r.reps, ease: r.ease, intervalDays: r.interval_days, dueAt: r.due_at, createdAt: r.created_at,
  };
}

export async function getCards(courseId?: string): Promise<Flashcard[]> {
  const d = await getDatabase();
  const rows = courseId
    ? await d.getAllAsync<any>("SELECT * FROM flashcards WHERE course_id = ? ORDER BY created_at", courseId)
    : await d.getAllAsync<any>("SELECT * FROM flashcards ORDER BY created_at");
  return rows.map(toCard);
}

export async function saveCard(c: Flashcard): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    `INSERT OR REPLACE INTO flashcards (id, course_id, topic, front, back, place, picture, reps, ease, interval_days, due_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    c.id, c.courseId, c.topic, c.front, c.back, c.place, c.picture, c.reps, c.ease, c.intervalDays, c.dueAt, c.createdAt,
  );
}

// New cards are due straight away.
export function makeCard(fields: Pick<Flashcard, "courseId" | "front" | "back"> & Partial<Flashcard>): Flashcard {
  const now = Date.now();
  return { id: uuid(), topic: null, place: null, picture: null, reps: 0, ease: 2.5, intervalDays: 0, dueAt: now, createdAt: now, ...fields };
}

export async function deleteCard(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM flashcards WHERE id = ?", id);
}

// --- Course chat ---

export async function getChat(courseId: string): Promise<ChatMessage[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<any>("SELECT * FROM study_chats WHERE course_id = ? ORDER BY created_at", courseId);
  return rows.map((r) => ({ id: r.id, courseId: r.course_id, role: r.role, text: r.text, cites: json(r.cites, []), createdAt: r.created_at }));
}

export async function addChat(m: Omit<ChatMessage, "id" | "createdAt">): Promise<ChatMessage> {
  const d = await getDatabase();
  const full: ChatMessage = { ...m, id: uuid(), createdAt: Date.now() };
  await d.runAsync(
    "INSERT INTO study_chats (id, course_id, role, text, cites, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    full.id, full.courseId, full.role, full.text, JSON.stringify(full.cites), full.createdAt,
  );
  return full;
}

export async function clearChat(courseId: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM study_chats WHERE course_id = ?", courseId);
}

// --- Quizzes and tests ---

function toQuiz(r: any): Quiz {
  return {
    id: r.id, courseId: r.course_id, title: r.title, mode: r.mode, timeLimitS: r.time_limit_s, score: r.score, outOf: r.out_of,
    startedAt: r.started_at, finishedAt: r.finished_at, createdAt: r.created_at,
  };
}

export async function getQuizzes(courseId: string): Promise<Quiz[]> {
  const d = await getDatabase();
  return (await d.getAllAsync<any>("SELECT * FROM quizzes WHERE course_id = ? ORDER BY created_at DESC", courseId)).map(toQuiz);
}

export async function getQuiz(id: string): Promise<Quiz | null> {
  const d = await getDatabase();
  const r = await d.getFirstAsync<any>("SELECT * FROM quizzes WHERE id = ?", id);
  return r ? toQuiz(r) : null;
}

export async function getQuizItems(quizId: string): Promise<PracticeItem[]> {
  const d = await getDatabase();
  return (await d.getAllAsync<any>("SELECT * FROM practice_items WHERE quiz_id = ? ORDER BY created_at", quizId)).map(toPractice);
}

export async function saveQuiz(q: Quiz): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    `INSERT OR REPLACE INTO quizzes (id, course_id, title, mode, time_limit_s, score, out_of, started_at, finished_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    q.id, q.courseId, q.title, q.mode, q.timeLimitS, q.score, q.outOf, q.startedAt, q.finishedAt, q.createdAt,
  );
}

// A quiz and its questions together, so a half-saved quiz never appears.
export async function saveQuizWithItems(q: Quiz, items: PracticeItem[]): Promise<void> {
  const d = await getDatabase();
  await d.withTransactionAsync(async () => {
    await saveQuiz(q);
    for (const p of items) await savePractice(p);
  });
}

export async function deleteQuiz(id: string): Promise<void> {
  const d = await getDatabase();
  await d.withTransactionAsync(async () => {
    await d.runAsync("DELETE FROM practice_items WHERE quiz_id = ?", id);
    await d.runAsync("DELETE FROM quizzes WHERE id = ?", id);
  });
}
