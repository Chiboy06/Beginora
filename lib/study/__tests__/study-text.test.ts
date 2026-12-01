jest.mock("../../planner/weekly-ai", () => ({ answers: jest.fn() }));
jest.mock("../../llm/vision-engine", () => ({ readImage: jest.fn() }));

import { noteBodyHtml } from "../note-html";
import { mathToWords, noteToSpeech } from "../speech";
import { parseQuestions } from "../ai";
import { blocksToText, textToBlocks } from "../parse";
import { interpretVoice } from "../../voice/hands-free";
import type { Block, StudyEvent } from "../types";

// alerts.ts pulls in expo-notifications; only its pure part is tested here.
jest.mock("expo-notifications", () => ({}));
jest.mock("../../native/reminders", () => ({}));
jest.mock("../db", () => ({}));
import { plannedAlerts } from "../alerts";

describe("note HTML", () => {
  it("renders inline and display maths as MathML, leaving money and code alone", () => {
    const html = noteBodyHtml("Area $A = \\pi r^2$ costs $5 and $10.\n\n$$\\frac{a}{b}$$\n\n```\nlet x = $y$\n```");
    expect(html).toMatch(/<math[^>]*>[\s\S]*<mi>π<\/mi>/);
    expect(html).toMatch(/<math[^>]*display="block"/);
    expect(html).toContain("costs $5 and $10.");
    expect(html).toContain("let x = $y$");
  });

  it("escapes HTML the student typed", () => {
    expect(noteBodyHtml("<script>alert(1)</script>")).toContain("&lt;script&gt;");
  });
});

describe("speech text", () => {
  it("says equations in words", () => {
    expect(mathToWords("\\frac{a}{b} = x^2")).toBe("a over b equals x squared");
  });

  it("turns a note into sentences without symbols", () => {
    expect(noteToSpeech("# Circles\nThe area is $A = \\pi r^2$.\n\n```js\nx()\n```")).toEqual([
      "Circles.",
      "The area is A equals pi r squared.",
      "There is a code example here, shown on screen.",
    ]);
  });
});

describe("model answers", () => {
  it("reads Q/A pairs, with or without numbers and bold", () => {
    const qs = parseQuestions("1. **Q:** What is a stack?\n**A:** Last in, first out.\n2. Q: Define a queue please\nA: First in, first out.");
    expect(qs).toEqual([
      { question: "What is a stack?", solution: "Last in, first out." },
      { question: "Define a queue please", solution: "First in, first out." },
    ]);
  });
});

describe("day-type lines", () => {
  it("round-trips and rejects bad lines", () => {
    const blocks = textToBlocks("19:00-20:30 study\n9:00-11:00 mock Past paper");
    expect(blocks).toEqual([
      { start: "09:00", end: "11:00", kind: "mock", label: "Past paper" },
      { start: "19:00", end: "20:30", kind: "study" },
    ]);
    expect(textToBlocks(blocksToText(blocks!))).toEqual(blocks);
    expect(textToBlocks("evening study")).toBeNull();
  });
});

describe("study by voice", () => {
  it("opens study screens and courses by code", () => {
    expect(interpretVoice("open my CSC201 notes", false)).toMatchObject({ kind: "open", route: "/study/course?code=CSC201" });
    expect(interpretVoice("log a practice session for MTH 101", false)).toMatchObject({ route: "/study/course?code=MTH101" });
    expect(interpretVoice("What's my weakest course?", false)).toMatchObject({ route: "/study/review?weekly=1" });
    expect(interpretVoice("plan my exam prep", false)).toMatchObject({ route: "/study/plan" });
    expect(interpretVoice("open study", false)).toMatchObject({ route: "/study" });
  });

  it("sends a spoken class to the timetable review", () => {
    const i = interpretVoice("Add my lecture CSC201 Mondays 8 to 10 in LT2", false);
    expect(i.kind).toBe("open");
    expect(i.kind === "open" && decodeURIComponent(i.route)).toBe("/study/import?text=Add my lecture CSC201 Mondays 8 to 10 in LT2");
  });

  it("leaves other requests to the assistant", () => {
    expect(interpretVoice("set a reminder for 5pm", false).kind).toBe("message");
  });
});

describe("alerts", () => {
  it("plans each offset before each block, only in the future", () => {
    const ev = { id: "e", courseId: "c", title: "CSC201 lecture", category: "lecture", alerts: [30, 10], location: "LT2" } as StudyEvent;
    const start = Date.UTC(2026, 11, 2, 8, 0);
    const blocks: Block[] = [{ eventId: "e", date: "2026-12-02", start: "09:00", end: "11:00", startMs: start, endMs: start + 7_200_000 }];
    const a = plannedAlerts([ev], blocks, () => "CSC201", start - 20 * 60_000);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ at: start - 10 * 60_000, title: "CSC201 lecture in 10 min" });
    expect(a[0].body).toBe("Lecture · 09:00–11:00 · LT2");
  });
});
