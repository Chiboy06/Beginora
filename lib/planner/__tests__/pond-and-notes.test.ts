import { pondLayout, stepsOf } from "../pond";
import { noticed, type NoticeInput } from "../noticed";
import { helpedFromWords, moodFromWords, readWithRules, tidy } from "../tone";
import type { Task } from "../../storage/database";

jest.mock("../weekly-ai", () => ({ answers: jest.fn() }));
jest.mock("../../store/prefs", () => ({ prefs: { language: "en" } }));

const now = new Date(2026, 11, 22, 15).getTime();
const day = 86_400_000;
const empty: NoticeInput = { now, finished: [], tasks: [], outcomes: [], journal: [], feeds: null };
const task = (over: Partial<Task>): Task => ({ id: "t", title: "Essay", firstAction: null, steps: [], reminderId: null, status: "pending", priority: 0, dueAt: null, completedAt: null, createdAt: now, updatedAt: now, ...over });

test("the next step is found whether or not the first action is in the list", () => {
  expect(stepsOf({ firstAction: "a", steps: ["b", "c"] })).toEqual({ all: ["a", "b", "c"], at: 0 });
  expect(stepsOf({ firstAction: "b", steps: ["a", "b", "c"] })).toEqual({ all: ["a", "b", "c"], at: 1 });
  expect(stepsOf({ firstAction: null, steps: [] })).toEqual({ all: [], at: 0 });
});

test("stones stay inside the pond, however many there are", () => {
  for (const n of [0, 1, 7, 22, 500]) {
    for (const s of pondLayout(n, 3).path) {
      expect(s.x - s.r).toBeGreaterThan(0);
      expect(s.x + s.r).toBeLessThan(342);
      expect(s.y + s.r * 0.6).toBeLessThan(226);
      expect(s.r).toBeGreaterThan(4);
    }
  }
});

test("a spoken entry is tidied without changing the words", () => {
  expect(tidy("um, the lecture was long, uh, but I stayed")).toBe("The lecture was long, but I stayed.");
  expect(tidy("  ")).toBe("");
});

test("mood comes from the words, with 'not' understood", () => {
  expect(moodFromWords("I am so tired and exhausted")).toBe("tired");
  expect(moodFromWords("I was not happy")).toBe("okay");
  expect(moodFromWords("it was not as bad as I thought, I finished it")).toBe("good");
  expect(moodFromWords("oggi sono stanco")).toBe("tired");
  expect(moodFromWords("I bought milk")).toBe("okay");
  expect(helpedFromWords("I finally started the report with friends")).toEqual(["Friends", "Got started"]);
});

test("crisis wording gets the fixed support message", () => {
  expect(readWithRules("I want to kill myself").support).toBeTruthy();
  expect(readWithRules("a normal day").support).toBeNull();
});

test("nothing is noticed without enough to go on", () => {
  expect(noticed(empty)).toEqual([]);
  expect(noticed({ ...empty, tasks: [task({})] })).toEqual([]);
});

test("best time, a stuck task and extra scrolling are noticed", () => {
  const finished = [9, 10, 11, 9, 16].map((h, i) => ({ id: `${i}`, kind: "task" as const, title: "x", at: new Date(2026, 11, 15 + i, h).getTime() }));
  const outcomes = [1, 2, 3].map((i) => ({ id: i, taskId: "t", outcome: "stopped" as const, createdAt: now - i * day }));
  const notes = noticed({ ...empty, finished, tasks: [task({})], outcomes, feeds: { yesterday: 130, usual: 60 } });
  expect(notes.map((n) => n.key)).toEqual(["time", "stuck", "feeds"]);
  expect(notes[0].body).toContain("4 of 5");
  expect(notes[1].body).toContain("3 times");
  expect(notes[2].body).toContain("2 h 10 min");
});
