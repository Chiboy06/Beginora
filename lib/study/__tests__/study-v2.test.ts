// Study v2: course chat prompt budget and citations, quiz parsing, summary
// sections, topic lists, tree merging and PowerPoint text.
jest.mock("../../planner/weekly-ai", () => ({ answers: jest.fn() }));
jest.mock("../../llm/vision-engine", () => ({ readImage: jest.fn() }));
jest.mock("../materials", () => ({ getMaterials: jest.fn(), useStudyJob: { getState: () => ({ set: jest.fn() }) } }));
jest.mock("../db", () => ({}));
jest.mock("../../storage/database", () => ({}));

import { CHAT_BUDGET_CHARS, citedIndexes, courseChatMessages, parseQuiz } from "../ai";
import { isStale, reduceToFit, sections, splitTopics } from "../summarise";
import { slideOrder, slideXmlToText, classifyDocument } from "../../documents/parse-util";

describe("course chat", () => {
  it("keeps the prompt within budget by trimming passages, then old turns", () => {
    const long = "x".repeat(5000);
    const msgs = courseChatMessages({
      course: "CSC201",
      summary: long,
      sources: [1, 2, 3, 4, 5].map((i) => ({ text: long, label: `L${i}.pdf, p. ${i}` })),
      turns: Array.from({ length: 11 }, (_, i) => ({ role: i % 2 ? ("tutor" as const) : ("student" as const), text: long })),
    });
    const size = msgs.reduce((n, m) => n + m.content.length, 0);
    expect(size).toBeLessThanOrEqual(CHAT_BUDGET_CHARS);
    expect(msgs[msgs.length - 1].role).toBe("user");
    expect(msgs[0].content).toContain("[1] L1.pdf, p. 1");
    expect(msgs[0].content).not.toContain("[5]");
  });

  it("reads cited source numbers and ignores ones out of range", () => {
    expect(citedIndexes("Stacks are LIFO [2]. Queues are FIFO [1, 3]. See [9].", 3)).toEqual([1, 0, 2]);
    expect(citedIndexes("No sources.", 3)).toEqual([]);
  });
});

describe("parseQuiz", () => {
  it("reads multiple choice and short answers, and drops broken ones", () => {
    const text = [
      "Q1: What does a stack return first?",
      "A) The oldest item",
      "B) The newest item",
      "C) A random item",
      "D) Nothing",
      "Answer: B",
      "Why: Last in, first out.",
      "Source: [2]",
      "",
      "Q2: Define a queue in one line.",
      "Answer: A first-in, first-out list.",
      "",
      "Q3: Which is not a data structure?",
      "A) Tree",
      "B) Tree",
      "Answer: A",
      "",
      "Q4: Which letter is right here?",
      "A) One",
      "B) Two",
      "Answer: E",
    ].join("\n");
    const qs = parseQuiz(text, 2);
    expect(qs).toHaveLength(2);
    expect(qs[0]).toMatchObject({ choices: ["The oldest item", "The newest item", "A random item", "Nothing"], answer: "B", why: "Last in, first out.", source: 1 });
    expect(qs[1]).toMatchObject({ choices: null, answer: "A first-in, first-out list.", source: null });
  });
});

describe("summaries", () => {
  it("packs texts into sections no longer than the limit", () => {
    const out = sections(["a".repeat(1000), "b".repeat(1000), "c".repeat(1500), "d".repeat(4000)], 3000);
    expect(out.map((s) => s.length)).toEqual([2002, 1500, 4000]);
  });

  it("splits the summary from its topic list, stopping at the next heading", () => {
    const r = splitTopics("Overview of the course.\n\nTopics:\n1. Limits\n- **Derivatives**\n\nLikely in the exam:\n- Chain rule");
    expect(r).toEqual({ summary: "Overview of the course.", topics: ["Limits", "Derivatives"] });
    expect(splitTopics("Short summary. Topics: Stacks, Queues").topics).toEqual([]);
    expect(splitTopics("Short summary.\nTopics: Stacks, Queues").topics).toEqual(["Stacks", "Queues"]);
  });

  it("merges in groups until everything fits one call", async () => {
    const merge = jest.fn(async (g: string[]) => `m${g.length}`);
    const out = await reduceToFit(["a".repeat(40), "b".repeat(40), "c".repeat(40), "d".repeat(40)], merge, { cancelled: false }, 100);
    expect(out).toEqual(["m2", "m2"]);
    expect(merge).toHaveBeenCalledTimes(2);
  });

  it("stops when cancelled", async () => {
    await expect(reduceToFit(["a".repeat(40), "b".repeat(40), "c".repeat(40)], jest.fn(), { cancelled: true }, 100)).rejects.toThrow("Stopped");
  });

  it("is out of date when a file or note changes", () => {
    expect(isStale(["a", "n@1"], ["a", "n@1"])).toBe(false);
    expect(isStale(["a", "n@1"], ["a", "n@2"])).toBe(true);
    expect(isStale(["a"], ["a", "b"])).toBe(true);
  });
});

describe("PowerPoint text", () => {
  it("reads slide paragraphs and orders slides by number", () => {
    const xml = '<p:sld><a:p><a:r><a:t>Big </a:t></a:r><a:r><a:t>O &amp; growth</a:t></a:r></a:p><a:p><a:r><a:t>n log n</a:t></a:r></a:p></p:sld>';
    expect(slideXmlToText(xml)).toBe("Big O & growth\nn log n");
    expect(slideOrder(["ppt/slides/slide10.xml", "ppt/slides/slide2.xml", "ppt/slides/_rels/slide2.xml.rels", "ppt/media/a.png"], "slides").map((s) => s.n)).toEqual([2, 10]);
    expect(classifyDocument("Week 3.PPTX")).toBe("pptx");
  });
});

import { joinChunks } from "../../documents/chunker";

describe("joinChunks", () => {
  it("drops the overlap between consecutive chunks", () => {
    expect(joinChunks(["The stack is a list where the last item in is the first out.", "the last item in is the first out. A queue is the opposite."])).toBe(
      "The stack is a list where the last item in is the first out. A queue is the opposite.",
    );
    expect(joinChunks(["First part.", "Unrelated second part."])).toBe("First part.\n\nUnrelated second part.");
  });
});
