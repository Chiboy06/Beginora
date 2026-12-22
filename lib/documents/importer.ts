// Adding a file, in steps that survive leaving the screen, locking the phone
// or the app being closed:
//   1. copy the file into the app and save its row (it shows in the list at once)
//   2. read it page by page; each page's text is saved with the page number
//   3. find its topics; from here chat, cards and quizzes can use it
//   4. index it for search by meaning, when a search model is installed
// One file at a time. Whatever was saved is kept, so a stop continues there.

import * as FileSystem from "expo-file-system/legacy";
import { v4 as uuid } from "uuid";
import { create } from "zustand";
import { getDatabase, getDocuments, type DocumentRecord } from "../storage/database";
import { classifyDocument, openPages, UnsupportedDocumentError } from "./parsers";
import { chunkText, estimateTokens } from "./chunker";
import { embedMissing } from "./document-manager";
import { findTopics } from "./topics";
import { tx } from "../ui/tr";

// Where kept files live. Backups include this folder.
export const STUDY_FILES_DIR = `${FileSystem.documentDirectory}study-files/`;

// Reading that died this many times without finishing a page is not retried
// by itself: the file may be what closes the app.
const MAX_TRIES = 3;

interface ImportState {
  active: { id: string; phase: "reading" | "indexing"; done: number; total: number } | null;
  // Goes up when a document's saved state changes, so lists reload.
  version: number;
}
export const useImports = create<ImportState>(() => ({ active: null, version: 0 }));
export const documentsChanged = () => useImports.setState((s) => ({ version: s.version + 1 }));

// Chat, cards, quizzes and summaries can use a file from this state on.
export const isReady = (d: Pick<DocumentRecord, "state">) => (d.state ?? "ready") === "ready";

export async function addDocument(
  file: { uri: string; name: string; mimeType: string | null; size: number },
  courseId: string | null,
): Promise<{ id: string; duplicate: boolean }> {
  if (!classifyDocument(file.name, file.mimeType)) throw new UnsupportedDocumentError(file.name.split(".").pop() ?? "");
  const info = await FileSystem.getInfoAsync(file.uri, { md5: true });
  if (!info.exists) throw new Error(tx("The file could not be opened. Try choosing it again."));
  const hash = info.md5 ?? null;
  const same = hash ? (await getDocuments()).find((d) => d.hash === hash && d.courseId === courseId) : undefined;
  if (same) return { id: same.id, duplicate: true };

  const id = uuid();
  await FileSystem.makeDirectoryAsync(STUDY_FILES_DIR, { intermediates: true }).catch(() => {});
  const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")).toLowerCase().replace(/[^.a-z0-9]/g, "") : "";
  const fileUri = `${STUDY_FILES_DIR}${id}${ext}`;
  await FileSystem.copyAsync({ from: file.uri, to: fileUri });
  try {
    const d = await getDatabase();
    await d.runAsync(
      `INSERT INTO documents (id, filename, mime, size_bytes, chunk_count, created_at, course_id, file_uri, state, hash)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, 'waiting', ?)`,
      id, file.name, file.mimeType, file.size || info.size, Date.now(), courseId, fileUri, hash,
    );
  } catch (e) {
    await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => {});
    throw e;
  }
  documentsChanged();
  void runImports();
  return { id, duplicate: false };
}

export async function pauseImport(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("UPDATE documents SET state = 'paused' WHERE id = ? AND state IN ('waiting', 'reading')", id);
  documentsChanged();
}

export async function continueImport(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("UPDATE documents SET state = 'waiting', tries = 0, error = NULL WHERE id = ? AND state IN ('paused', 'failed')", id);
  documentsChanged();
  void runImports();
}

let running: Promise<void> | null = null;
let again = false;

// Works through every unfinished file. Called after an add, at startup, when
// the app comes back to the front, and when a search model is installed.
export function runImports(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        for (;;) {
          const d = await getDatabase();
          const next = await d.getFirstAsync<{ id: string }>("SELECT id FROM documents WHERE state IN ('waiting', 'reading') ORDER BY created_at LIMIT 1");
          if (!next) break;
          await readDocument(next.id);
          documentsChanged();
        }
        await embedMissing((id, done, total) => useImports.setState({ active: { id, phase: "indexing", done, total } }));
      } while (again);
    } catch (e) {
      console.warn("Import stopped:", e);
    } finally {
      running = null;
      useImports.setState({ active: null });
      documentsChanged();
    }
  })();
  return running;
}

type Row = { filename: string; mime: string | null; file_uri: string | null; pages_done: number; pages_total: number; tries: number; course_id: string | null };

async function readDocument(id: string): Promise<void> {
  const d = await getDatabase();
  const row = await d.getFirstAsync<Row>("SELECT filename, mime, file_uri, pages_done, pages_total, tries, course_id FROM documents WHERE id = ?", id);
  if (!row) return;
  const fail = (message: string) => d.runAsync("UPDATE documents SET state = 'failed', error = ? WHERE id = ?", message, id);
  if (!row.file_uri) return void (await fail("The file is missing. Remove it and add it again."));
  if (row.tries >= MAX_TRIES) return void (await fail(`Reading stopped ${row.tries} times at page ${row.pages_done + 1}. The file may be too large for this phone.`));
  await d.runAsync("UPDATE documents SET state = 'reading', tries = tries + 1 WHERE id = ?", id);
  documentsChanged();
  useImports.setState({ active: { id, phase: "reading", done: row.pages_done, total: row.pages_total } });

  try {
    const file = await openPages(row.file_uri, row.filename, row.mime);
    try {
      await d.runAsync("UPDATE documents SET pages_total = ? WHERE id = ?", file.total, id);
      for (let i = row.pages_done; i < file.total; i++) {
        const text = await file.page(i);
        if (!(await savePage(id, i, file.total, text))) return; // paused or removed
        useImports.setState({ active: { id, phase: "reading", done: i + 1, total: file.total } });
        // Lets taps and drawing through between pages.
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      await file.close();
    }
    const chunks = await d.getAllAsync<{ page: number | null; text: string }>("SELECT page, text FROM chunks WHERE document_id = ? ORDER BY ordinal", id);
    if (!chunks.length) return void (await fail("No text was found. This file is probably scanned pictures of pages. Take a photo of a page in a note to read it instead."));
    const pages = new Map<number | null, string>();
    for (const c of chunks) if (!pages.has(c.page)) pages.set(c.page, c.text);
    const topics = findTopics([...pages.values()]);
    await d.runAsync("UPDATE documents SET state = 'ready', topics = ?, error = NULL WHERE id = ? AND state = 'reading'", JSON.stringify(topics), id);
  } catch (e) {
    await fail(readableError(e));
  }
}

// One page and the progress past it, together. False when the file was paused
// or removed meanwhile.
async function savePage(id: string, index: number, total: number, text: string): Promise<boolean> {
  const d = await getDatabase();
  let kept = false;
  await d.withTransactionAsync(async () => {
    const r = await d.runAsync("UPDATE documents SET pages_done = ?, tries = 0 WHERE id = ? AND state = 'reading'", index + 1, id);
    if (!r.changes) return;
    kept = true;
    const last = await d.getFirstAsync<{ n: number }>("SELECT COALESCE(MAX(ordinal) + 1, 0) AS n FROM chunks WHERE document_id = ?", id);
    let ordinal = last?.n ?? 0;
    const now = Date.now();
    for (const c of chunkText(text)) {
      await d.runAsync(
        "INSERT INTO chunks (id, document_id, ordinal, page, text, token_count, embedding, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)",
        uuid(), id, ordinal++, total > 1 ? index + 1 : null, c.text, estimateTokens(c.text), now,
      );
    }
    await d.runAsync("UPDATE documents SET chunk_count = ? WHERE id = ?", ordinal, id);
  });
  return kept;
}

export function readableError(e: unknown): string {
  const text = `${(e as { code?: string })?.code ?? ""} ${e instanceof Error ? e.message : String(e)}`;
  if (/PASSWORD|encrypted/i.test(text)) return "This file has a password. Save a copy without the password, then add that.";
  if (/ENOSPC|no space/i.test(text)) return "The phone is out of space. Free some space, then tap Try again.";
  return "This file could not be read. It may be damaged. Try saving it again from the app it came from.";
}
