import { addDaysKey, expand, weekdayOf, zonedMs } from "../recurrence";
import { accuracyOf, markFromScore, needsErrorLog, nextReview, rankWeakness } from "../score";
import { generatePlan } from "../plan";
import { alertsIn, parseCourses, parseTimetable, parseTopics, timeRange } from "../parse";
import type { DayType, StudyEvent } from "../types";

const ev = (over: Partial<StudyEvent>): StudyEvent => ({
  id: "e1",
  courseId: null,
  title: "Reading",
  category: "study",
  rules: [],
  startDate: "2026-12-01",
  endDate: null,
  tz: "Africa/Lagos",
  alerts: [],
  location: null,
  checklist: [],
  createdAt: 0,
  ...over,
});

describe("recurrence", () => {
  it("knows weekdays and adds days across months", () => {
    expect(weekdayOf("2026-12-01")).toBe(2); // Tuesday
    expect(addDaysKey("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("places wall-clock times in the event's time zone", () => {
    expect(new Date(zonedMs("2026-12-01", "08:30", "Africa/Lagos")).toISOString()).toBe("2026-12-01T07:30:00.000Z");
    expect(new Date(zonedMs("2026-07-01", "08:30", "Europe/London")).toISOString()).toBe("2026-07-01T07:30:00.000Z");
    expect(new Date(zonedMs("2026-12-01", "08:30", "Europe/London")).toISOString()).toBe("2026-12-01T08:30:00.000Z");
  });

  it("expands weekday subsets with different times per day", () => {
    const e = ev({ startDate: "2026-11-30", rules: [{ days: [1, 2, 4], start: "19:00", end: "20:00" }, { days: [0, 3, 5, 6], start: "20:00", end: "21:00" }] });
    const blocks = expand([e], "2026-11-30", "2026-12-06"); // Mon..Sun
    expect(blocks.map((b) => `${b.date} ${b.start}`)).toEqual([
      "2026-11-30 19:00", "2026-12-01 19:00", "2026-12-02 20:00", "2026-12-03 19:00",
      "2026-12-04 20:00", "2026-12-05 20:00", "2026-12-06 20:00",
    ]);
  });

  it("respects the date range and runs past midnight", () => {
    const e = ev({ startDate: "2026-12-02", endDate: "2026-12-03", rules: [{ days: [0, 1, 2, 3, 4, 5, 6], start: "23:00", end: "01:00" }] });
    const blocks = expand([e], "2026-12-01", "2026-12-05");
    expect(blocks.map((b) => b.date)).toEqual(["2026-12-02", "2026-12-03"]);
    expect(blocks[0].endMs - blocks[0].startMs).toBe(2 * 3600_000);
  });
});

describe("scores", () => {
  it("turns marks out of N into the same scale", () => {
    expect(markFromScore(5, 10)).toBe("partly");
    expect(markFromScore(8, 10)).toBe("got");
    expect(markFromScore(1, 10)).toBe("missed");
    expect(accuracyOf({ mark: "partly", score: 7, outOf: 10 })).toBe(0.7);
    expect(accuracyOf({ mark: "got", score: null, outOf: null })).toBe(1);
  });

  it("sends misses and unsure answers to the error log", () => {
    expect(needsErrorLog("missed", 3)).toBe(true);
    expect(needsErrorLog("got", 1)).toBe(true);
    expect(needsErrorLog("got", 3)).toBe(false);
  });

  it("ranks the weakest course by confidence, accuracy, errors and exams", () => {
    const now = Date.UTC(2026, 11, 1);
    const ranked = rankWeakness([
      { id: "a", label: "A", confidence: 5, accuracies: [1, 1, 1], openErrors: 0, examAt: null },
      { id: "b", label: "B", confidence: 2, accuracies: [0, 0.5], openErrors: 4, examAt: null },
      { id: "c", label: "C", confidence: 3, accuracies: [], openErrors: 1, examAt: now + 2 * 86_400_000 },
    ], now);
    expect(ranked.map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(ranked[0].reasons.join(" ")).toMatch(/2\/5/);
    expect(ranked[1].reasons.join(" ")).toMatch(/exam in 2 days/);
    expect(ranked[2].score).toBe(0);
  });

  it("schedules fixed reviews and restarts on a miss", () => {
    const s0 = { reps: 0, ease: 2.5, intervalDays: 1, dueAt: 0, resolved: false };
    const s1 = nextReview(s0, "got", "fixed", 0);
    expect(s1.intervalDays).toBe(3);
    expect(nextReview(s1, "missed", "fixed", 0).intervalDays).toBe(1);
    let s = s0;
    for (let i = 0; i < 5; i++) s = nextReview(s, "got", "fixed", 0);
    expect(s.resolved).toBe(true);
  });

  it("schedules adaptive (SM-2) reviews", () => {
    let s = { reps: 0, ease: 2.5, intervalDays: 0, dueAt: 0, resolved: false };
    s = nextReview(s, "got", "adaptive", 0);
    expect(s.intervalDays).toBe(1);
    s = nextReview(s, "got", "adaptive", 0);
    expect(s.intervalDays).toBe(6);
    s = nextReview(s, "got", "adaptive", 0);
    expect(s.intervalDays).toBeGreaterThan(14);
    const missed = nextReview(s, "missed", "adaptive", 0);
    expect(missed.intervalDays).toBe(1);
    expect(missed.ease).toBeLessThan(s.ease);
  });
});

describe("plan generator", () => {
  const type: DayType = {
    id: "t",
    name: "Day",
    createdAt: 0,
    blocks: [
      { start: "09:00", end: "11:00", kind: "study" },
      { start: "12:00", end: "13:00", kind: "study" },
      { start: "15:00", end: "16:00", kind: "mock" },
      { start: "20:00", end: "20:20", kind: "errors" },
    ],
  };
  const courses = [
    { id: "w", code: "MTH101", topics: ["Limits", "Derivatives"], examDate: "2026-12-10" },
    { id: "s", code: "CSC201", topics: ["Stacks"], examDate: "2026-12-05" },
  ];

  it("fills blocks, gives the day before an exam to that course and drops it after", () => {
    const plan = generatePlan({ from: "2026-12-01", to: "2026-12-10", courses, dayTypeFor: () => type });
    const dec4 = plan.filter((p) => p.date === "2026-12-04" && p.category === "study");
    expect(dec4.every((p) => p.courseId === "s" && /final revision/.test(p.title))).toBe(true);
    expect(plan.some((p) => p.date > "2026-12-05" && p.courseId === "s")).toBe(false);
    expect(plan.filter((p) => p.category === "errors")).toHaveLength(10);
    expect(plan.find((p) => p.date === "2026-12-01" && p.category === "mock")?.courseId).toBe("s");
  });

  it("leaves out study blocks that clash with phone calendar events", () => {
    const busy = [{ date: "2026-12-01", start: "10:30", end: "12:30" }];
    const plan = generatePlan({ from: "2026-12-01", to: "2026-12-01", courses, dayTypeFor: () => type, busy });
    expect(plan.map((p) => p.start)).toEqual(["15:00", "20:00"]);
  });

  it("adds weakest-course slots near the end", () => {
    const plan = generatePlan({ from: "2026-12-01", to: "2026-12-10", courses, dayTypeFor: () => type });
    expect(plan.some((p) => /weakest course/.test(p.title) && p.courseId === "w")).toBe(true);
  });
});

describe("timetable and course parsing", () => {
  it("reads ranges with and without am/pm", () => {
    expect(timeRange("8:30 to 11")).toEqual({ start: "08:30", end: "11:00" });
    expect(timeRange("2-4pm")).toEqual({ start: "14:00", end: "16:00" });
    expect(timeRange("11-1pm")).toEqual({ start: "11:00", end: "13:00" });
    expect(timeRange("14:00-16:00")).toEqual({ start: "14:00", end: "16:00" });
    expect(timeRange("at 10 for 2 hours")).toEqual({ start: "10:00", end: "12:00" });
  });

  it("reads alert offsets", () => {
    expect(alertsIn("remind me 30 and 10 minutes before")).toEqual([30, 10]);
    expect(alertsIn("remind me an hour before")).toEqual([60]);
  });

  it("reads a spoken timetable line", () => {
    const [e] = parseTimetable("CSC201 lecture, Mondays and Thursdays 8:30 to 11, in LT2, remind me 30 minutes before");
    expect(e).toMatchObject({ code: "CSC201", category: "lecture", location: "LT2", alerts: [30] });
    expect(e.rules).toEqual([{ days: [1, 4], start: "08:30", end: "11:00" }]);
  });

  it("merges the same course on other days and reads model lines", () => {
    const events = parseTimetable("MTH101 Mon 8-10\nMTH101 Wed 12-2pm\nPHY102 | lab | Tue,Fri | 14:00-17:00 | Physics Lab");
    expect(events).toHaveLength(2);
    expect(events[0].rules).toHaveLength(2);
    expect(events[0].rules[1]).toEqual({ days: [3], start: "12:00", end: "14:00" });
    expect(events[1]).toMatchObject({ code: "PHY102", category: "lab", location: "Physics Lab" });
  });

  it("reads a course list and an outline", () => {
    expect(parseCourses("CSC201 Data Structures 3 units\nMTH 101 - Calculus I (4 credits)")).toEqual([
      { code: "CSC201", title: "Data Structures", credits: 3 },
      { code: "MTH101", title: "Calculus I", credits: 4 },
    ]);
    expect(parseTopics("1. Limits\n2. Derivatives\n- Integrals")).toEqual(["Limits", "Derivatives", "Integrals"]);
    expect(parseTopics("Sets, Relations, Functions")).toEqual(["Sets", "Relations", "Functions"]);
  });
});
