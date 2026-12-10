// The study plan generator: fills each day's day-type blocks, from a start
// date up to the exams, with topic study, lecture review, timed mocks, the
// daily error log and the weekly review. Weakest-course slots come near the end.
// The student edits the result before anything is saved.

import { addDaysKey, daysApart } from "./recurrence";
import { CATEGORY_LABELS, type Category, type DayType } from "./types";

export interface PlanCourse {
  id: string;
  code: string;
  topics: string[];
  examDate: string | null; // "YYYY-MM-DD"
}

export interface PlanItem {
  date: string;
  start: string;
  end: string;
  category: Category;
  courseId: string | null;
  title: string;
}

export function generatePlan(input: {
  from: string;
  to: string;
  courses: PlanCourse[]; // weakest first
  dayTypeFor: (date: string) => DayType | null;
  // Times already taken in the phone calendar; study blocks that overlap them
  // are left out. shortcut: dropped, not moved; move them if students ask.
  busy?: { date: string; start: string; end: string }[];
}): PlanItem[] {
  const { from, to, courses } = input;
  const total = daysApart(from, to) + 1;
  if (total <= 0 || total > 366) return [];
  const topicAt = new Map<string, number>();
  const nextTopic = (c: PlanCourse) => {
    const i = topicAt.get(c.id) ?? 0;
    topicAt.set(c.id, i + 1);
    return c.topics.length ? c.topics[i % c.topics.length] : "Past questions and notes";
  };
  const items: PlanItem[] = [];
  let turn = 0;

  for (let d = 0; d < total; d++) {
    const date = addDaysKey(from, d);
    const type = input.dayTypeFor(date);
    if (!type) continue;
    // A course drops out of the plan after its exam.
    const active = courses.filter((c) => !c.examDate || c.examDate >= date);
    const examTomorrow = active.find((c) => c.examDate === addDaysKey(date, 1));
    const lateStage = d >= Math.floor(total * 0.7);
    const nearestExam = [...active].filter((c) => c.examDate).sort((a, b) => (a.examDate! < b.examDate! ? -1 : 1))[0] ?? active[0];
    let studyCount = 0;

    for (const b of type.blocks) {
      const base = { date, start: b.start, end: b.end };
      if (b.kind === "free") continue;
      if (input.busy?.some((x) => x.date === date && x.start < b.end && b.start < x.end)) continue;
      if (b.kind === "errors" || b.kind === "weekly") {
        items.push({ ...base, category: b.kind, courseId: null, title: b.label ?? CATEGORY_LABELS[b.kind] });
        continue;
      }
      if (active.length === 0) continue;
      if (b.kind === "review") {
        items.push({ ...base, category: "review", courseId: null, title: b.label ?? CATEGORY_LABELS.review });
        continue;
      }
      if (b.kind === "mock") {
        const c = examTomorrow ?? nearestExam;
        items.push({ ...base, category: "mock", courseId: c.id, title: `Timed mock: ${c.code}` });
        continue;
      }
      // Study: the day before an exam belongs to that course; near the end,
      // every other block goes to the weakest course still to be examined.
      let c: PlanCourse;
      let title: string;
      if (examTomorrow) {
        c = examTomorrow;
        title = `${c.code}: final revision`;
      } else {
        c = lateStage && studyCount % 2 === 0 ? active[0] : active[turn++ % active.length];
        title = `${c.code}: ${nextTopic(c)}${lateStage && c === active[0] && studyCount % 2 === 0 ? " (weakest course)" : ""}`;
      }
      studyCount++;
      items.push({ ...base, category: "study", courseId: c.id, title });
    }
  }
  return items;
}
