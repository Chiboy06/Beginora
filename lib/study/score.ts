// Marks, the weakest-course score and the spaced-review schedule. Pure, so
// the numbers can be tested and explained to the student.

import type { Course, Flashcard, Mark, PracticeItem, StudyError } from "./types";

const DAY_MS = 86_400_000;

// Marks out of N turn into Got it / Partly / Missed so both kinds count the same.
export function markFromScore(score: number, outOf: number): Mark {
  const r = outOf > 0 ? score / outOf : 0;
  return r >= 0.8 ? "got" : r >= 0.4 ? "partly" : "missed";
}

// 0 to 1 for one marked question.
export function accuracyOf(p: Pick<PracticeItem, "mark" | "score" | "outOf">): number | null {
  if (p.score !== null && p.outOf) return Math.max(0, Math.min(1, p.score / p.outOf));
  if (p.mark === "got") return 1;
  if (p.mark === "partly") return 0.5;
  if (p.mark === "missed") return 0;
  return null;
}

// "Missed", or "Got it" while unsure, goes to the error log.
export function needsErrorLog(mark: Mark, sure: number | null): boolean {
  return mark === "missed" || mark === "partly" || (mark === "got" && sure === 1);
}

export interface CourseInput {
  id: string;
  label: string;
  confidence: number; // 1-5
  accuracies: number[]; // newest first; the last 20 count
  openErrors: number;
  examAt: number | null;
}

export interface Weakness {
  id: string;
  score: number; // 0-1, higher is weaker
  reasons: string[];
}

// 40% low confidence, 35% low practice accuracy, 25% open errors compared with
// the other courses; an exam within 14 days pushes the course up.
export function rankWeakness(courses: CourseInput[], now: number): Weakness[] {
  const maxErrors = Math.max(1, ...courses.map((c) => c.openErrors));
  return courses
    .map((c) => {
      const reasons: string[] = [];
      const conf = (5 - Math.min(5, Math.max(1, c.confidence))) / 4;
      if (c.confidence <= 2) reasons.push(`you rated your confidence ${c.confidence}/5`);
      const recent = c.accuracies.slice(0, 20);
      const acc = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : null;
      // No practice yet counts as halfway, so it is neither hidden nor top.
      const accPart = acc === null ? 0.5 : 1 - acc;
      if (acc !== null && acc < 0.6) reasons.push(`${Math.round(acc * 100)}% on your last ${recent.length} questions`);
      if (acc === null) reasons.push("no practice logged yet");
      const errPart = c.openErrors / maxErrors;
      if (c.openErrors > 0) reasons.push(`${c.openErrors} open error${c.openErrors === 1 ? "" : "s"}`);
      let score = 0.4 * conf + 0.35 * accPart + 0.25 * errPart;
      if (c.examAt && c.examAt > now) {
        const days = (c.examAt - now) / DAY_MS;
        if (days <= 14) {
          score += 0.2 * (1 - days / 14);
          reasons.push(`exam in ${Math.max(1, Math.ceil(days))} day${days <= 1 ? "" : "s"}`);
        }
      }
      return { id: c.id, score: Math.min(1, Math.round(score * 100) / 100), reasons };
    })
    .sort((a, b) => b.score - a.score);
}

// The course worth time now, why, and how many of its cards are due. Cards that
// are due come first, then the course that needs it most.
export function pickFocus(courses: Course[], practice: PracticeItem[], openErrors: StudyError[], cards: Flashcard[], now: number): { course: Course; why: string; due: number } | null {
  const ranked = rankWeakness(
    courses.map((c) => ({
      id: c.id,
      label: c.code,
      confidence: c.confidence,
      accuracies: practice.filter((p) => p.courseId === c.id).map(accuracyOf).filter((a): a is number => a !== null),
      openErrors: openErrors.filter((e) => e.courseId === c.id).length,
      examAt: c.examAt,
    })),
    now,
  );
  const dueIn = (id: string) => cards.filter((c) => c.courseId === id && c.dueAt <= now).length;
  const pick = ranked.find((r) => dueIn(r.id) > 0) ?? ranked[0];
  const course = courses.find((c) => c.id === pick?.id);
  return course && pick ? { course, why: pick.reasons.join(", "), due: dueIn(course.id) } : null;
}

export type ReviewMode = "fixed" | "adaptive";

export const FIXED_STEPS = [1, 3, 7, 14, 30];

type ReviewState = Pick<StudyError, "reps" | "ease" | "intervalDays" | "dueAt" | "resolved">;

// The next review after the student marks an error again.
// Fixed: 1, 3, 7, 14, 30 days; a miss starts again. Adaptive: SM-2.
// shortcut: SM-2, not FSRS; switch to ts-fsrs if students want finer timing.
export function nextReview(state: ReviewState, mark: Mark, mode: ReviewMode, now: number): ReviewState {
  if (mode === "fixed") {
    const reps = mark === "missed" ? 0 : mark === "partly" ? state.reps : state.reps + 1;
    if (reps >= FIXED_STEPS.length) return { ...state, reps, resolved: true, dueAt: now };
    const intervalDays = FIXED_STEPS[reps];
    return { ...state, reps, intervalDays, dueAt: now + intervalDays * DAY_MS, resolved: false };
  }
  const q = mark === "got" ? 5 : mark === "partly" ? 3 : 1;
  const ease = Math.max(1.3, state.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  let reps = state.reps;
  let intervalDays: number;
  if (q < 3) {
    reps = 0;
    intervalDays = 1;
  } else {
    reps += 1;
    intervalDays = reps === 1 ? 1 : reps === 2 ? 6 : Math.round(state.intervalDays * ease);
  }
  // Two months between reviews means it has stuck.
  const resolved = intervalDays >= 60;
  return { reps, ease, intervalDays, dueAt: now + intervalDays * DAY_MS, resolved };
}
