// Quizzes and timed tests made from a course's files and notes. Questions are
// written five at a time from four passages, so each model call fits a small
// phone model's context. They are saved as practice items, so marks feed the
// weakest-course ranking and the error log like any other practice.

import { v4 as uuid } from "uuid";
import { getCourseChunks, getDocuments, type StoredChunk } from "../storage/database";
import { generateQuiz, type QuizQuestion } from "./ai";
import { citeLabel, searchCourse } from "./materials";
import type { Cite, Course, Mark, PracticeItem, Quiz } from "./types";
import { tx } from "../ui/tr";

export const BATCH = 5;

// n items spread evenly through the list, starting at `offset` (wraps around).
export function spread<T>(items: T[], n: number, offset = 0): T[] {
  if (items.length <= n) return items;
  const step = items.length / n;
  return Array.from({ length: n }, (_, i) => items[(Math.floor(i * step) + offset) % items.length]);
}

const POINTS: Record<Mark, number> = { got: 1, partly: 0.5, missed: 0 };

// One point per question, half for "partly". Unmarked questions count as missed.
export function scoreQuiz(items: Pick<PracticeItem, "mark">[]): { score: number; outOf: number } {
  return { score: items.reduce((n, i) => n + (i.mark ? POINTS[i.mark] : 0), 0), outOf: items.length };
}

// A multiple-choice solution is stored as the letter, optionally followed by a
// blank line and "Why: …"; the letter is always first.
export function rightLetter(q: Pick<PracticeItem, "solution">): string {
  return q.solution?.trim().charAt(0).toUpperCase() ?? "";
}

// Multiple-choice answers are marked at once; short answers need a mark.
export function markChoice(q: Pick<PracticeItem, "solution">, letter: string): Mark {
  return rightLetter(q) === letter.toUpperCase() ? "got" : "missed";
}

export interface QuizSetup {
  mode: "quiz" | "test";
  count: number;
  kinds: "mcq" | "short" | "mixed";
  documentIds: string[]; // empty: the whole course
  topics: string[]; // searched when given
  minutes: number | null; // test time limit
}

export async function buildQuiz(course: Course, setup: QuizSetup, onProgress: (label: string) => void): Promise<{ quiz: Quiz; items: PracticeItem[] }> {
  const names = new Map((await getDocuments()).map((d) => [d.id, d.filename]));
  const all = await getCourseChunks(course.id);
  const pool: StoredChunk[] = setup.documentIds.length ? all.filter((c) => setup.documentIds.includes(c.documentId)) : all;
  const cite = (c: StoredChunk): Cite => ({ documentId: c.documentId, filename: names.get(c.documentId) ?? "?", page: c.page });

  const batches = Math.ceil(setup.count / BATCH);
  const items: PracticeItem[] = [];
  const quizId = uuid();
  for (let b = 0; b < batches; b++) {
    onProgress(`Writing questions ${b * BATCH + 1}–${Math.min(setup.count, (b + 1) * BATCH)} of ${setup.count}…`);
    let passages: { text: string; cite: Cite }[];
    if (setup.topics.length) {
      const topic = setup.topics[b % setup.topics.length];
      passages = (await searchCourse(course.id, topic, 4)).map((h) => ({ text: h.text, cite: h.cite }));
    } else {
      passages = spread(pool, 4, b * 7).map((c) => ({ text: c.text, cite: cite(c) }));
    }
    if (!passages.length) {
      if (b === 0) throw new Error(tx("There is nothing to make questions from yet. Add a file or write a note first. If you just added a file, wait until it says Ready."));
      break;
    }
    let qs: QuizQuestion[];
    try {
      qs = await generateQuiz({
        course: `${course.code} ${course.title}`,
        passages: passages.map((p) => ({ text: p.text, label: citeLabel(p.cite) })),
        count: Math.min(BATCH, setup.count - b * BATCH),
        kinds: setup.kinds,
      });
    } catch (e) {
      // Keep what earlier batches made; fail only if there is nothing.
      if (items.length) break;
      throw e;
    }
    const now = Date.now();
    qs.forEach((q, i) =>
      items.push({
        id: uuid(), courseId: course.id, topic: setup.topics[b % Math.max(1, setup.topics.length)] ?? null, question: q.question,
        solution: `${q.answer}${q.why ? `\n\nWhy: ${q.why}` : ""}`, answer: null, source: "ai", mark: null, sure: null,
        score: null, outOf: null, createdAt: now + items.length + i, markedAt: null, quizId, kind: q.choices ? "mcq" : "short",
        choices: q.choices, cite: q.source !== null ? passages[q.source]?.cite ?? null : null,
      }),
    );
  }
  const quiz: Quiz = {
    id: quizId, courseId: course.id, title: `${setup.mode === "test" ? "Test" : "Quiz"} · ${new Date().toLocaleDateString()}`, mode: setup.mode,
    timeLimitS: setup.mode === "test" && setup.minutes ? setup.minutes * 60 : null, score: null, outOf: null, startedAt: null, finishedAt: null,
    createdAt: Date.now(),
  };
  return { quiz, items };
}
