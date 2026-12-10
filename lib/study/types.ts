// Shared types and defaults for Study mode.

// One time slot of a repeating event. days: 0 = Sunday ... 6 = Saturday.
// Different times on different days are two rules of the same event.
export interface Rule {
  days: number[];
  start: string; // "HH:MM", 24-hour
  end: string;
}

export type Category = "lecture" | "lab" | "tutorial" | "study" | "review" | "mock" | "errors" | "weekly" | "exam" | "other";

export interface Semester {
  id: string;
  name: string;
  startsOn: string | null; // "YYYY-MM-DD"
  endsOn: string | null;
  archived: boolean;
  createdAt: number;
}

export interface Course {
  id: string;
  semesterId: string;
  code: string;
  title: string;
  credits: number | null;
  mode: "in_person" | "online";
  location: string | null;
  colour: string;
  confidence: number; // 1-5, the student's own rating
  topics: string[]; // from the course synopsis
  examAt: number | null;
  createdAt: number;
}

export interface StudyEvent {
  id: string;
  courseId: string | null;
  title: string;
  category: Category;
  rules: Rule[];
  startDate: string; // first day it can happen
  endDate: string | null; // last day; null = no end
  tz: string; // IANA zone detected when it was made
  alerts: number[]; // minutes before the start
  location: string | null;
  checklist: string[];
  createdAt: number;
}

// One dated occurrence of an event.
export interface Block {
  eventId: string;
  date: string;
  start: string;
  end: string;
  startMs: number;
  endMs: number;
}

export type BlockKind = "study" | "review" | "mock" | "errors" | "weekly" | "free";

export interface DayTypeBlock {
  start: string;
  end: string;
  kind: BlockKind;
  label?: string;
}

export interface DayType {
  id: string;
  name: string;
  blocks: DayTypeBlock[];
  createdAt: number;
}

export interface StudyNote {
  id: string;
  courseId: string;
  topic: string | null;
  title: string;
  body: string; // Markdown with code blocks and $LaTeX$
  kind: "note" | "formula";
  images: { uri: string; reading: string | null }[]; // diagrams, and what the AI read in them
  createdAt: number;
  updatedAt: number;
}

export type Mark = "got" | "partly" | "missed";

export interface PracticeItem {
  id: string;
  courseId: string;
  topic: string | null;
  question: string;
  solution: string | null;
  answer: string | null;
  source: "typed" | "ai" | "past";
  mark: Mark | null;
  sure: number | null; // 1-3: how sure the student was
  score: number | null; // marks out of outOf, e.g. 5 of 10
  outOf: number | null;
  createdAt: number;
  markedAt: number | null;
  quizId: string | null; // set for questions made for a quiz or test
  kind: "short" | "mcq";
  choices: string[] | null; // multiple-choice options, A first
  cite: Cite | null; // where in the course files the question came from
}

// A place in a course file (page or slide) that an answer or question used.
export interface Cite {
  documentId: string;
  filename: string;
  page: number | null;
}

export interface ChatMessage {
  id: string;
  courseId: string;
  role: "student" | "tutor";
  text: string;
  cites: Cite[];
  createdAt: number;
}

export interface Quiz {
  id: string;
  courseId: string;
  title: string;
  mode: "quiz" | "test"; // test: timed, no feedback until the end
  timeLimitS: number | null;
  score: number | null;
  outOf: number | null;
  startedAt: number | null;
  finishedAt: number | null;
  createdAt: number;
}

export interface StudyError {
  id: string;
  courseId: string;
  topic: string | null;
  text: string;
  practiceId: string | null;
  resolved: boolean;
  reps: number;
  ease: number;
  intervalDays: number;
  dueAt: number;
  createdAt: number;
}

export interface StudyLog {
  id: string;
  courseId: string | null;
  eventId: string | null;
  date: string;
  minutes: number;
  note: string | null;
  createdAt: number;
}

export const CATEGORY_LABELS: Record<Category, string> = {
  lecture: "Lecture",
  lab: "Lab / practical",
  tutorial: "Tutorial",
  study: "Study",
  review: "Lecture review",
  mock: "Timed mock",
  errors: "Error log & plan tomorrow",
  weekly: "Weekly review",
  exam: "Exam",
  other: "Other",
};

// Minutes before the start, per category, until the student changes them.
export const DEFAULT_ALERTS: Record<Category, number[]> = {
  lecture: [30, 10],
  lab: [30, 10],
  tutorial: [15],
  study: [10],
  review: [10],
  mock: [15],
  errors: [5],
  weekly: [10],
  exam: [1440, 120],
  other: [10],
};

export const COURSE_COLOURS = ["#4F7CFF", "#F2994A", "#27AE60", "#EB5757", "#9B51E0", "#2D9CDB", "#F2C94C", "#E056A0", "#00B3A4", "#8D6E63"];

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Starting day types; the student can rename, change or add more.
export const DEFAULT_DAY_TYPES: Omit<DayType, "id" | "createdAt">[] = [
  {
    name: "Lecture day",
    blocks: [
      { start: "17:00", end: "17:45", kind: "review", label: "Review today's lectures" },
      { start: "19:00", end: "20:30", kind: "study" },
      { start: "21:00", end: "21:20", kind: "errors" },
    ],
  },
  {
    name: "Free day",
    blocks: [
      { start: "09:00", end: "11:00", kind: "study" },
      { start: "11:30", end: "13:00", kind: "study" },
      { start: "15:00", end: "16:30", kind: "mock" },
      { start: "20:00", end: "20:20", kind: "errors" },
    ],
  },
  {
    name: "Weekend deep work",
    blocks: [
      { start: "09:00", end: "12:00", kind: "study" },
      { start: "14:00", end: "16:00", kind: "review" },
      { start: "17:00", end: "17:45", kind: "weekly" },
    ],
  },
];

// Default type per weekday by index into DEFAULT_DAY_TYPES: Sun weekend, Mon-Fri lecture, Sat free.
export const DEFAULT_WEEK = [2, 0, 0, 0, 0, 0, 1];

// A flashcard. place and picture are the memory-palace parts: a spot on a
// route the student knows well, and an odd, vivid image that links the front
// to the back.
export interface Flashcard {
  id: string;
  courseId: string;
  topic: string | null;
  front: string;
  back: string;
  place: string | null;
  picture: string | null;
  reps: number;
  ease: number;
  intervalDays: number;
  dueAt: number;
  createdAt: number;
}
