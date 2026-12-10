// Study v2: quizzes, the phone calendar plan, and backup file checks.
jest.mock("uuid", () => ({ v4: () => "id" }));
jest.mock("expo-calendar/legacy", () => ({ Frequency: { WEEKLY: "weekly" } }));
jest.mock("expo-file-system/legacy", () => ({ documentDirectory: "file:///docs/", cacheDirectory: "file:///cache/" }));
jest.mock("expo-document-picker", () => ({}));
jest.mock("expo-sharing", () => ({}));
jest.mock("expo-updates", () => ({}));
jest.mock("../../storage/database", () => ({ MIGRATIONS: [{ version: 10, sql: "" }] }));
jest.mock("../../store/prefs", () => ({ prefs: {} }));
jest.mock("../db", () => ({}));
jest.mock("../ai", () => ({}));
jest.mock("../materials", () => ({}));

import { markChoice, rightLetter, scoreQuiz, spread } from "../quiz";
import { firstOnWeekday, hashOf, wantedEvents } from "../calendar-sync";
import { headerUserVersion } from "../backup";
import type { StudyEvent } from "../types";

describe("quiz", () => {
  it("spreads picks through the list and wraps", () => {
    expect(spread([1, 2, 3, 4, 5, 6, 7, 8], 4)).toEqual([1, 3, 5, 7]);
    expect(spread([1, 2, 3, 4, 5, 6, 7, 8], 4, 1)).toEqual([2, 4, 6, 8]);
    expect(spread([1, 2], 4)).toEqual([1, 2]);
  });

  it("marks multiple choice by the leading letter and scores half for partly", () => {
    const q = { solution: "B\n\nWhy: newest first" };
    expect(rightLetter(q)).toBe("B");
    expect(markChoice(q, "b")).toBe("got");
    expect(markChoice(q, "A")).toBe("missed");
    expect(scoreQuiz([{ mark: "got" }, { mark: "partly" }, { mark: null }, { mark: "missed" }])).toEqual({ score: 1.5, outOf: 4 });
  });
});

describe("calendar plan", () => {
  const ev: StudyEvent = {
    id: "e", courseId: "c", title: "Lecture", category: "lecture", rules: [{ days: [1, 3], start: "09:00", end: "11:00" }],
    startDate: "2026-12-10", endDate: null, tz: "UTC", alerts: [30], location: "LT1", checklist: [], createdAt: 0,
  };
  const course = { id: "c", code: "CSC201", title: "Data", examAt: Date.UTC(2027, 0, 20, 9), location: null };

  it("finds the first date on a weekday", () => {
    expect(firstOnWeekday("2026-12-10", 4)).toBe("2026-12-10"); // a Thursday
    expect(firstOnWeekday("2026-12-10", 1)).toBe("2026-12-14");
  });

  it("makes one weekly event per class day, plus the exam", () => {
    const w = wantedEvents([ev], [course], "2027-01-31", false);
    expect(w.map((x) => x.key)).toEqual(["ev:e:0:1", "ev:e:0:3", "exam:c"]);
    expect(w[0]).toMatchObject({ title: "CSC201 Lecture", startMs: Date.UTC(2026, 11, 14, 9), weeklyUntil: "2027-01-31", alarms: [] });
    expect(w[2]).toMatchObject({ title: "CSC201 exam", weeklyUntil: null });
    expect(wantedEvents([ev], [course], "2027-01-31", true)[0].alarms).toEqual([30]);
  });

  it("changes the hash only when the event changes", () => {
    const [a] = wantedEvents([ev], [course], "2027-01-31", false);
    const [b] = wantedEvents([ev], [course], "2027-01-31", false);
    const [c] = wantedEvents([{ ...ev, location: "LT2" }], [course], "2027-01-31", false);
    expect(hashOf(a)).toBe(hashOf(b));
    expect(hashOf(a)).not.toBe(hashOf(c));
  });
});

describe("backup", () => {
  it("reads the schema version from a SQLite header and rejects other files", () => {
    const bytes = new Uint8Array(100);
    bytes.set([..."SQLite format 3"].map((c) => c.charCodeAt(0)));
    bytes[63] = 10;
    expect(headerUserVersion(bytes)).toBe(10);
    expect(headerUserVersion(new Uint8Array(100))).toBeNull();
    expect(headerUserVersion(new Uint8Array(10))).toBeNull();
  });
});
