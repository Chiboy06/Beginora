jest.mock("../../storage/database", () => ({ getCourseChunks: jest.fn(), getDocuments: jest.fn(async () => [{ id: "d1", filename: "Week1.pdf" }]) }));
jest.mock("../ai", () => ({ generateCards: jest.fn() }));
jest.mock("../db", () => ({ getCards: jest.fn(async () => [{ front: "Stack?" }]), makeCard: (c: object) => c, saveCard: jest.fn(async () => {}) }));
jest.mock("../materials", () => ({ citeLabel: (c: { filename: string; page: number }) => `${c.filename}, p. ${c.page}`, searchCourse: jest.fn() }));
jest.mock("../quiz", () => ({ spread: (pool: unknown[], n: number) => pool.slice(0, n) }));

import { getCourseChunks } from "../../storage/database";
import { generateCards } from "../ai";
import { saveCard } from "../db";
import { buildDeck } from "../deck";
import type { Course } from "../types";

const course = { id: "c1", code: "CSC201", title: "Data structures" } as Course;
const chunks = [1, 2, 3, 4].map((page) => ({ documentId: "d1", page, text: `text ${page}` }));
const card = (front: string) => ({ front, back: "x" });
beforeEach(() => {
  jest.clearAllMocks();
  (getCourseChunks as jest.Mock).mockResolvedValue(chunks);
});

test("saves each batch with its page, skips cards already there, survives a bad batch", async () => {
  (generateCards as jest.Mock).mockResolvedValueOnce([card("stack?"), card("Queue?")]).mockRejectedValueOnce(new Error("unreadable"));
  expect(await buildDeck(course, { count: 10 }, () => {}, { cancelled: false })).toBe(1);
  expect(saveCard).toHaveBeenCalledTimes(1);
  expect(saveCard).toHaveBeenCalledWith(expect.objectContaining({ front: "Queue?", topic: "Week1.pdf, p. 1" }));
});

test("says why when nothing could be made", async () => {
  (generateCards as jest.Mock).mockRejectedValue(new Error("unreadable"));
  await expect(buildDeck(course, { count: 5 }, () => {}, { cancelled: false })).rejects.toThrow("unreadable");
  (getCourseChunks as jest.Mock).mockResolvedValue([]);
  await expect(buildDeck(course, { count: 5 }, () => {}, { cancelled: false })).rejects.toThrow("nothing to make cards from");
});
