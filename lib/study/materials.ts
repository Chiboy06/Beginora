// Course materials: lecture files (PDF, Word, PowerPoint, text) tied to a
// course, the student's notes indexed beside them, and search over one course.
// Files and notes share the documents/chunks tables with the main chat's
// document search, so the main chat can answer from course files too.

import { create } from "zustand";
import { getDatabase, getCourseChunks, getDocuments, type DocumentRecord, type StoredChunk } from "../storage/database";
import { importAndIndexDocument, indexPages, removeDocument, NOTE_MIME, type IndexProgress } from "../documents/document-manager";
import { embed, embedModelName, embedPrefixes, minScoreFor } from "../llm/embed-engine";
import { usableChunks } from "../orchestrator/document-retriever";
import { topKByCosine } from "../documents/similarity";
import type { Cite, StudyNote } from "./types";

// A long AI job (summaries) running for Study. Other AI buttons show it rather
// than queueing behind it unseen; the phone model runs one job at a time.
export const useStudyJob = create<{ label: string | null; set: (label: string | null) => void }>((set) => ({
  label: null,
  set: (label) => set({ label }),
}));

// Course files, newest first; notes are not listed.
export async function getMaterials(courseId: string): Promise<DocumentRecord[]> {
  return (await getDocuments()).filter((d) => d.courseId === courseId && d.mime !== NOTE_MIME);
}

export async function addMaterial(
  courseId: string,
  file: { uri: string; name: string; mimeType: string | null; size: number },
  onProgress?: (p: IndexProgress) => void,
): Promise<DocumentRecord> {
  const doc = await importAndIndexDocument(file.uri, file.name, file.mimeType, file.size, onProgress, { courseId, keepFile: true });
  forget(courseId);
  return doc;
}

export async function removeMaterial(doc: DocumentRecord): Promise<void> {
  await removeDocument(doc.id);
  const d = await getDatabase();
  await d.runAsync("DELETE FROM doc_summaries WHERE document_id = ?", doc.id);
  if (doc.courseId) forget(doc.courseId);
}

const noteDocId = (noteId: string) => `note:${noteId}`;

// Indexes a note for course search. Called when the student leaves the editor,
// not on every keystroke. Without an embedding model it does nothing.
export async function indexNote(note: StudyNote): Promise<void> {
  const text = [note.title, note.body, ...note.images.map((i) => i.reading ?? "")].filter((t) => t.trim()).join("\n\n");
  if (!text.trim()) return;
  try {
    await indexPages([text], {
      id: noteDocId(note.id),
      filename: note.title || "Untitled note",
      mime: NOTE_MIME,
      sizeBytes: text.length,
      courseId: note.courseId,
      fileUri: null,
    });
    forget(note.courseId);
  } catch {
    // No embedding model yet: the note is still saved, just not searchable.
  }
}

export async function unindexNote(noteId: string, courseId: string): Promise<void> {
  await removeDocument(noteDocId(noteId)).catch(() => {});
  forget(courseId);
}

// Each course's chunk vectors stay in memory after the first search.
const cache = new Map<string, StoredChunk[]>();
const forget = (courseId: string) => cache.delete(courseId);

export interface Hit {
  text: string;
  cite: Cite;
  score: number;
}

// The course's passages closest to the query, from its files and notes only.
// Null when no embedding model is installed.
export async function searchCourse(courseId: string, query: string, k = 4): Promise<Hit[] | null> {
  let model: string;
  try {
    model = await embedModelName();
  } catch {
    return null;
  }
  if (!cache.has(courseId)) cache.set(courseId, await getCourseChunks(courseId));
  const chunks = cache.get(courseId)!;
  if (!chunks.length) return [];
  const [q] = await embed([embedPrefixes(model).query + query]);
  const names = new Map((await getDocuments()).map((d) => [d.id, d.filename]));
  return topKByCosine(q, usableChunks(chunks, model, q.length), k)
    .filter((r) => r.score >= minScoreFor(model))
    .map((r) => ({
      text: r.chunk.text,
      score: r.score,
      cite: { documentId: r.chunk.documentId, filename: names.get(r.chunk.documentId) ?? "?", page: r.chunk.page },
    }));
}

// "Lecture 3.pptx, slide 12" / "Week 2.pdf, p. 4" / "My note".
export function citeLabel(c: Cite): string {
  if (!c.page) return c.filename;
  return `${c.filename}, ${/\.pptx$/i.test(c.filename) ? "slide" : "p."} ${c.page}`;
}

// Deleting a course removes its files, notes' index, summaries and chats.
export async function deleteCourseMaterials(courseId: string): Promise<void> {
  const docs = (await getDocuments()).filter((d) => d.courseId === courseId);
  for (const doc of docs) await removeDocument(doc.id);
  const d = await getDatabase();
  await d.withTransactionAsync(async () => {
    for (const doc of docs) await d.runAsync("DELETE FROM doc_summaries WHERE document_id = ?", doc.id);
    await d.runAsync("DELETE FROM course_summaries WHERE course_id = ?", courseId);
    await d.runAsync("DELETE FROM study_chats WHERE course_id = ?", courseId);
    await d.runAsync("DELETE FROM practice_items WHERE quiz_id IN (SELECT id FROM quizzes WHERE course_id = ?)", courseId);
    await d.runAsync("DELETE FROM quizzes WHERE course_id = ?", courseId);
  });
  forget(courseId);
}
