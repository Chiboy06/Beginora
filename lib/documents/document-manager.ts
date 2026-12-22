// Text to searchable passages: chunk, embed (when a search model is installed)
// and store; re-indexing after the search model changes. Files are read by
// importer.ts, which saves the text first.

import * as FileSystem from "expo-file-system/legacy";
import { v4 as uuid } from "uuid";
import { chunkText, estimateTokens } from "./chunker";
import { embed, embedModelName, embedPrefixes } from "../llm/embed-engine";
import {
  saveDocumentWithChunks,
  getDocuments,
  getDocumentChunkTexts,
  getUnembeddedDocuments,
  replaceEmbeddings,
  deleteDocument as dbDeleteDocument,
  type DocumentRecord,
} from "../storage/database";

// Embed this many chunks per llama.rn round-trip.
const EMBED_BATCH = 8;

// Stores text as a document's chunks and embeds them when a search model is
// installed. Re-indexing an existing id replaces its chunks (Study notes, which
// change). Files go through importer.ts instead.
export async function indexText(
  text: string,
  doc: { id: string; filename: string; mime: string; courseId: string },
): Promise<void> {
  const chunks = chunkText(text);
  if (!chunks.length) return;
  const model = await embedModelName().catch(() => null);
  const vectors = model ? await embedTexts(chunks.map((c) => embedPrefixes(model).doc + c.text)) : null;
  await saveDocumentWithChunks(
    { id: doc.id, filename: doc.filename, mime: doc.mime, sizeBytes: text.length, chunkCount: chunks.length, createdAt: Date.now(), embedModel: model, courseId: doc.courseId, fileUri: null },
    chunks.map((c, i) => ({
      id: uuid(), documentId: doc.id, ordinal: c.ordinal, page: null, text: c.text, tokenCount: estimateTokens(c.text), embedding: vectors?.[i] ?? null,
    })),
  );
}

async function embedTexts(texts: string[], onProgress?: (done: number) => void): Promise<Float32Array[]> {
  const out: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    out.push(...(await embed(texts.slice(i, i + EMBED_BATCH))));
    onProgress?.(out.length);
  }
  return out;
}

async function embedDocument(id: string, model: string, onProgress?: (done: number, total: number) => void): Promise<void> {
  const chunks = await getDocumentChunkTexts(id);
  const prefix = embedPrefixes(model).doc;
  const vectors = await embedTexts(chunks.map((c) => prefix + c.text), (done) => onProgress?.(done, chunks.length));
  await replaceEmbeddings(id, model, chunks.map((c, i) => ({ id: c.id, embedding: vectors[i] })));
}

// Indexes files and notes that were added before a search model was installed.
export async function embedMissing(onProgress: (id: string, done: number, total: number) => void): Promise<void> {
  const model = await embedModelName().catch(() => null);
  if (!model) return; // word search still works
  for (const id of await getUnembeddedDocuments()) {
    try {
      await embedDocument(id, model, (done, total) => onProgress(id, done, total));
    } catch (e) {
      console.warn("Indexing skipped:", e);
    }
  }
}

// Documents whose vectors came from a different embedding model than the one
// installed now. Legacy rows (null) are included: their model is unknown.
export async function staleDocuments(): Promise<DocumentRecord[]> {
  const model = await embedModelName();
  return (await getDocuments()).filter((d) => d.embedModel !== model && d.state === "ready");
}

// Re-embeds the stored chunk text with the current model; the original file is
// not needed. One document at a time so a failure keeps earlier ones done.
export async function reindexDocuments(onProgress?: (done: number, total: number) => void): Promise<number> {
  const model = await embedModelName();
  const stale = await staleDocuments();
  for (let i = 0; i < stale.length; i++) {
    onProgress?.(i, stale.length);
    await embedDocument(stale[i].id, model);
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
