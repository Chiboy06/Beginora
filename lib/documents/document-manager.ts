// Document ingestion pipeline: parse → chunk → embed (batched, with progress) →
// store. Chunks + embeddings are self-sufficient for retrieval; Study course
// files also keep the original so it can be opened. Requires an embedding model
// (Nomic, MiniLM or similar) to be installed.

import * as FileSystem from "expo-file-system/legacy";
import { v4 as uuid } from "uuid";
import { parsePages } from "./parsers";
import { chunkText, estimateTokens } from "./chunker";
import { embed, embedModelName, embedPrefixes } from "../llm/embed-engine";
import {
  saveDocumentWithChunks,
  type NewChunk,
  getDocuments,
  getDocumentChunkTexts,
  replaceEmbeddings,
  deleteDocument as dbDeleteDocument,
  type DocumentRecord,
} from "../storage/database";

export interface IndexProgress {
  phase: "parsing" | "embedding" | "saving";
  done: number;
  total: number;
}

// Embed this many chunks per llama.rn round-trip.
const EMBED_BATCH = 8;

export class EmptyDocumentError extends Error {
  constructor() {
    super("No readable text was found in this document.");
    this.name = "EmptyDocumentError";
  }
}

export interface IndexOptions {
  // Ties the document to a Study course; null keeps it a general document.
  courseId?: string | null;
  // Keep a copy of the original file so it can be opened later (Study reader).
  keepFile?: boolean;
}

// Where kept course files live. Backups include this folder.
export const STUDY_FILES_DIR = `${FileSystem.documentDirectory}study-files/`;

export async function importAndIndexDocument(
  sourceUri: string,
  filename: string,
  mime: string | null,
  sizeBytes: number,
  onProgress?: (p: IndexProgress) => void,
  options: IndexOptions = {},
): Promise<DocumentRecord> {
  onProgress?.({ phase: "parsing", done: 0, total: 1 });
  const pages = await parsePages(sourceUri, filename, mime);
  const docId = uuid();
  let fileUri: string | null = null;
  if (options.keepFile) {
    await FileSystem.makeDirectoryAsync(STUDY_FILES_DIR, { intermediates: true }).catch(() => {});
    const ext = filename.includes(".") ? filename.slice(filename.lastIndexOf(".")).toLowerCase() : "";
    fileUri = `${STUDY_FILES_DIR}${docId}${ext}`;
    await FileSystem.copyAsync({ from: sourceUri, to: fileUri });
  }
  try {
    return await indexPages(pages, { id: docId, filename, mime, sizeBytes, courseId: options.courseId ?? null, fileUri }, onProgress);
  } catch (err) {
    if (fileUri) await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => {});
    throw err;
  }
}

// Chunks each page on its own so every chunk knows its page (PDF page or
// slide), embeds them and stores the document. Re-indexing an existing id
// replaces its chunks (used for Study notes, which change).
export async function indexPages(
  pages: string[],
  doc: { id: string; filename: string; mime: string | null; sizeBytes: number; courseId: string | null; fileUri: string | null },
  onProgress?: (p: IndexProgress) => void,
): Promise<DocumentRecord> {
  const paged = pages.length > 1;
  const chunks: { ordinal: number; page: number | null; text: string }[] = [];
  pages.forEach((text, i) => {
    for (const c of chunkText(text)) chunks.push({ ordinal: chunks.length, page: paged ? i + 1 : null, text: c.text });
  });
  if (chunks.length === 0) throw new EmptyDocumentError();

  const model = await embedModelName();
  const prefix = embedPrefixes(model).doc;
  const stored: NewChunk[] = [];

  for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
    const batch = chunks.slice(i, i + EMBED_BATCH);
    const vecs = await embed(batch.map((c) => prefix + c.text));
    batch.forEach((c, j) => {
      stored.push({
        id: uuid(),
        documentId: doc.id,
        ordinal: c.ordinal,
        page: c.page,
        text: c.text,
        tokenCount: estimateTokens(c.text),
        embedding: vecs[j],
      });
    });
    onProgress?.({
      phase: "embedding",
      done: Math.min(i + EMBED_BATCH, chunks.length),
      total: chunks.length,
    });
  }

  onProgress?.({ phase: "saving", done: 0, total: 1 });
  const record: DocumentRecord = {
    id: doc.id,
    filename: doc.filename,
    mime: doc.mime,
    sizeBytes: doc.sizeBytes,
    chunkCount: stored.length,
    createdAt: Date.now(),
    embedModel: model,
    courseId: doc.courseId,
    fileUri: doc.fileUri,
  };
  await saveDocumentWithChunks(record, stored);
  return record;
}

// Documents whose vectors came from a different embedding model than the one
// installed now. Legacy rows (null) are included: their model is unknown.
export async function staleDocuments(): Promise<DocumentRecord[]> {
  const model = await embedModelName();
  return (await getDocuments()).filter((d) => d.embedModel !== model);
}

// Re-embeds the stored chunk text with the current model; the original file is
// not needed. One document at a time so a failure keeps earlier ones done.
export async function reindexDocuments(onProgress?: (done: number, total: number) => void): Promise<number> {
  const model = await embedModelName();
  const prefix = embedPrefixes(model).doc;
  const stale = await staleDocuments();
  for (let i = 0; i < stale.length; i++) {
    onProgress?.(i, stale.length);
    const chunks = await getDocumentChunkTexts(stale[i].id);
    const vectors: { id: string; embedding: Float32Array }[] = [];
    for (let j = 0; j < chunks.length; j += EMBED_BATCH) {
      const batch = chunks.slice(j, j + EMBED_BATCH);
      const vecs = await embed(batch.map((c) => prefix + c.text));
      batch.forEach((c, k) => vectors.push({ id: c.id, embedding: vecs[k] }));
    }
    await replaceEmbeddings(stale[i].id, model, vectors);
  }
  onProgress?.(stale.length, stale.length);
  return stale.length;
}

// Study notes are indexed as hidden documents so course search covers them;
// they are not shown on the Documents screen.
export const NOTE_MIME = "study/note";

export async function listDocuments(): Promise<DocumentRecord[]> {
  return (await getDocuments()).filter((d) => d.mime !== NOTE_MIME);
}

export async function removeDocument(id: string): Promise<void> {
  const doc = (await getDocuments()).find((d) => d.id === id);
  await dbDeleteDocument(id);
  if (doc?.fileUri) await FileSystem.deleteAsync(doc.fileUri, { idempotent: true }).catch(() => {});
}
