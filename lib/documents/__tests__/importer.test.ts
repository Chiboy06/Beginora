// The import pipeline against a real SQLite database with the app's own schema.
import { DatabaseSync } from "node:sqlite";

let mockN = 0;
jest.mock("uuid", () => ({ v4: () => `id${++mockN}` }));
const mockFiles = new Map<string, string>();
jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///docs/",
  getInfoAsync: async (uri: string) => ({ exists: mockFiles.has(uri), md5: mockFiles.get(uri), size: 10 }),
  makeDirectoryAsync: async () => {},
  copyAsync: async ({ from, to }: { from: string; to: string }) => void mockFiles.set(to, mockFiles.get(from)!),
  deleteAsync: async (uri: string) => void mockFiles.delete(uri),
}));
let mockPages: string[] = [];
let mockOnPage: (i: number) => void | Promise<void> = () => {};
jest.mock("../parsers", () => ({
  classifyDocument: (name: string) => (name.endsWith(".pdf") ? "pdf" : null),
  UnsupportedDocumentError: class extends Error {},
  openPages: async () => ({
    total: mockPages.length,
    page: async (i: number) => {
      await mockOnPage(i);
      return mockPages[i];
    },
    close: async () => {},
  }),
}));
let mockModel: string | null = null;
jest.mock("../../llm/embed-engine", () => ({
  embedModelName: async () => {
    if (!mockModel) throw new Error("none");
    return mockModel;
  },
  embedPrefixes: () => ({ doc: "", query: "" }),
  embed: async (t: string[]) => t.map(() => Float32Array.from([1, 0])),
}));
jest.mock("expo-sqlite", () => ({
  openDatabaseAsync: async () => {
    const { DatabaseSync: Db } = jest.requireActual<{ DatabaseSync: typeof DatabaseSync }>("node:sqlite");
    const db = new Db(":memory:");
    return {
      execAsync: async (sql: string) => db.exec(sql),
      runAsync: async (sql: string, ...a: never[]) => {
        const r = db.prepare(sql).run(...a);
        return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
      },
      getFirstAsync: async (sql: string, ...a: never[]) => db.prepare(sql).get(...a) ?? null,
      getAllAsync: async (sql: string, ...a: never[]) => db.prepare(sql).all(...a),
      withTransactionAsync: async (task: () => Promise<void>) => {
        db.exec("BEGIN");
        try {
          await task();
          db.exec("COMMIT");
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      },
    };
  },
}));

import { addDocument, continueImport, pauseImport, runImports, readableError } from "../importer";
import { getCourseChunks, getDatabase, getDocuments } from "../../storage/database";
import { topKByWords } from "../similarity";

const file = (name: string, md5: string) => {
  mockFiles.set(`file:///cache/${name}`, md5);
  return { uri: `file:///cache/${name}`, name, mimeType: "application/pdf", size: 10 };
};
const doc = async (id: string) => (await getDocuments()).find((d) => d.id === id)!;

beforeEach(() => {
  mockOnPage = () => {};
  mockModel = null;
  mockPages = ["Stacks\nLast in, first out.", "Queues\nFirst in, first out.", "Trees\nA root with children."];
});

it("reads a file without a search model, keeps page numbers and finds topics", async () => {
  const { id } = await addDocument(file("a.pdf", "A"), "c1");
  await runImports();
  expect(await doc(id)).toMatchObject({ state: "ready", pagesDone: 3, pagesTotal: 3, chunkCount: 3, topics: ["Stacks", "Queues", "Trees"], embedModel: null });
  const chunks = await getCourseChunks("c1");
  expect(chunks.map((c) => c.page)).toEqual([1, 2, 3]);
  // Word search works before any search model exists.
  expect(topKByWords("what is a queues structure", chunks, 1)[0].chunk.page).toBe(2);
  expect(topKByWords("photosynthesis", chunks, 1)).toEqual([]);

  // The same file in the same course is not added twice; another course may have it.
  expect(await addDocument(file("copy.pdf", "A"), "c1")).toEqual({ id, duplicate: true });
  expect((await addDocument(file("copy.pdf", "A"), "c2")).duplicate).toBe(false);
  await runImports();

  // Installing a search model later indexes what is there.
  mockModel = "minilm.gguf";
  await runImports();
  expect((await doc(id)).embedModel).toBe("minilm.gguf");
  expect((await getCourseChunks("c1")).every((c) => c.embedding.length === 2)).toBe(true);
});

it("pauses between pages and continues without repeating any", async () => {
  let id = "";
  mockOnPage = async (i) => {
    if (i === 1) await pauseImport(id);
  };
  const seen: number[] = [];
  ({ id } = await addDocument(file("b.pdf", "B"), "c3"));
  await runImports();
  expect(await doc(id)).toMatchObject({ state: "paused", pagesDone: 1 });
  mockOnPage = (i) => void seen.push(i);
  await continueImport(id);
  await runImports();
  expect(seen).toEqual([1, 2]);
  expect((await getCourseChunks("c3")).map((c) => c.page)).toEqual([1, 2, 3]);
});

it("explains a scanned file, a password and a file that keeps closing the app", async () => {
  mockPages = ["", " "];
  const scanned = await addDocument(file("scan.pdf", "S"), null);
  await runImports();
  expect((await doc(scanned.id)).error).toMatch(/scanned/);

  expect(readableError(Object.assign(new Error("x"), { code: "PASSWORD_REQUIRED" }))).toMatch(/password/);

  mockPages = ["Stacks\nbody"];
  const bad = await addDocument(file("bad.pdf", "X"), null);
  await runImports();
  const d = await getDatabase();
  await d.runAsync("UPDATE documents SET state = 'reading', tries = 3, pages_done = 0 WHERE id = ?", bad.id);
  await runImports();
  expect(await doc(bad.id)).toMatchObject({ state: "failed" });
});
