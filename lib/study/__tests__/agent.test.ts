const mockCourses: object[] = [];
const mockDocs: object[] = [];
jest.mock("../db", () => ({
  getCourses: jest.fn(async () => mockCourses),
  getCards: jest.fn(async () => [{ courseId: "c2", dueAt: 1 }]),
  getErrors: jest.fn(async () => []),
  getPractice: jest.fn(async () => []),
}));
jest.mock("../../storage/database", () => ({
  getDocuments: jest.fn(async () => mockDocs),
  getDocumentChunks: jest.fn(async () => [{ page: 5, text: "Cutoff frequency" }]),
}));
jest.mock("../../documents/document-manager", () => ({ NOTE_MIME: "note" }));
jest.mock("../../documents/importer", () => ({ isReady: (d: { state?: string }) => (d.state ?? "ready") === "ready" }));
jest.mock("../../store/prefs", () => ({ prefs: { language: "en" } }));

import { parseStudy, setReading, studyTurn } from "../agent";

const em = { id: "c1", code: "EEE301", title: "Electromagnetic fields and waves", topics: ["Waveguides"], confidence: 3, examAt: null };
const ds = { id: "c2", code: "CSC201", title: "Data structures", topics: ["Stacks"], confidence: 3, examAt: null };
beforeEach(() => {
  mockCourses.splice(0, 9, em, ds);
  mockDocs.splice(0, 9, { id: "d1", courseId: "c1", filename: "Week 1.pdf" }, { id: "d2", courseId: "c1", filename: "Antennas.pdf" }, { id: "d3", courseId: "c2", filename: "Trees.pdf" });
});

test("cards and quizzes: course, count, topic and file come from the words", async () => {
  expect((await studyTurn("Make 5 cards from my electromagnetics file"))?.open).toBe("/study/cards?courseId=c1&go=1&count=5");
  expect((await studyTurn("please create ten flashcards from the antennas pdf"))?.open).toBe("/study/cards?courseId=c1&go=1&count=10&documentId=d2");
  expect((await studyTurn("make 12 cards from EEE301"))?.open).toBe("/study/cards?courseId=c1&go=1&count=12");
  expect((await studyTurn("Quiz me on waveguides."))?.open).toBe("/study/quiz?courseId=c1&go=1&count=5&topic=waveguides");
  expect((await studyTurn("quiz me on CSC 201"))?.open).toBe("/study/quiz?courseId=c2&go=1&count=5");
  expect((await studyTurn("make cards on hash tables from CSC201"))?.open).toBe("/study/cards?courseId=c2&go=1&count=5&topic=hash%20tables");
});

test("asks which course, takes the answer, and lets go when the subject changes", async () => {
  expect(await studyTurn("make 8 flashcards")).toEqual({ reply: "Which course? EEE301, CSC201." });
  expect((await studyTurn("csc 201"))?.open).toBe("/study/cards?courseId=c2&go=1&count=8");
  await studyTurn("quiz me");
  expect(await studyTurn("remind me at 6 to call mum")).toBeNull();
  expect(await studyTurn("CSC201")).toBeNull();
});

test("explain uses the course only when the words point at it", async () => {
  expect((await studyTurn("explain waveguides"))?.open).toBe("/study/chat?courseId=c1&ask=Explain%20waveguides");
  expect(await studyTurn("explain inflation")).toBeNull();
  expect(await studyTurn("explain the structures of a poem")).toBeNull();
  expect((await studyTurn("explain page 5 of the antennas file"))?.open).toContain("Cutoff%20frequency");
  expect((await studyTurn("explain this page"))?.open).toBeUndefined();
  setReading({ courseId: "c1", ask: "Explain page 2" });
  expect((await studyTurn("explain this page"))?.open).toBe("/study/chat?courseId=c1&ask=Explain%20page%202");
});

test("what to study now starts with cards that are due", async () => {
  const r = await studyTurn("What should I study now?");
  expect(r?.reply).toContain("CSC201");
  expect(r?.open).toBe("/study/cards?courseId=c2");
});

test("assignments open the guide; files that are missing or still reading are said so", async () => {
  expect((await studyTurn("help me with this assignment: find the cutoff frequency"))?.open).toBe("/study/tutor?task=1&text=find%20the%20cutoff%20frequency");
  mockDocs.splice(0, 9, { id: "d1", courseId: "c1", filename: "Week 1.pdf", state: "reading" });
  expect((await studyTurn("make 5 cards from EEE301"))?.reply).toContain("not ready yet");
  expect((await studyTurn("make 5 cards from CSC201"))?.reply).toContain("no files or notes");
  mockCourses.splice(0, 9);
  expect((await studyTurn("quiz me"))?.open).toBe("/study/courses");
});

test("other requests are left alone", () => {
  for (const s of ["remind me to make flashcards", "make a birthday card for Ada", "help me start my assignment", "I need to study for my exam", "text me the test results", "add task finish my homework", "what should I cook tonight", "help me with my mood"])
    expect([s, parseStudy(s)]).toEqual([s, null]);
});

test("Italian requests", () => {
  expect(parseStudy("fammi 10 schede da CSC201")).toMatchObject({ kind: "cards", count: 10, tail: "CSC201" });
  expect(parseStudy("cosa devo studiare adesso?")).toEqual({ kind: "now" });
  expect(parseStudy("aiutami con questo compito")).toEqual({ kind: "assignment", text: "" });
});
