// Course materials: lecture files (PDF, Word, PowerPoint, text) tied to a
// course, the student's notes indexed beside them, and search over one course.
// Files and notes share the documents/chunks tables with the main chat's
// document search, so the main chat can answer from course files too.

import { create } from "zustand";
import { getDatabase, getCourseChunks, getDocuments, type DocumentRecord, type StoredChunk } from "../storage/database";
import { indexText, removeDocument, NOTE_MIME } from "../documents/document-manager";
import { isReady, useImports } from "../documents/importer";
import { embed, embedModelName, embedPrefixes, minScoreFor } from "../llm/embed-engine";
import { usableChunks } from "../orchestrator/document-retriever";
import { topKByCosine, topKByWords } from "../documents/similarity";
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

// Files that chat, cards, quizzes and summaries can use now.
export const getReadyMaterials = async (courseId: string) => (await getMaterials(courseId)).filter(isReady);

export async function removeMaterial(doc: DocumentRecord): Promise<void> {
  await removeDocument(doc.id);
  const d = await getDatabase();
  await d.runAsync("DELETE FROM doc_summaries WHERE document_id = ?", doc.id);
  if (doc.courseId) forget(doc.courseId);
}

const noteDocId = (noteId: string) => `note:${noteId}`;

// Indexes a note for course search. Called when the student leaves the editor,
// not on every keystroke.
export async function indexNote(note: StudyNote): Promise<void> {
  const text = [note.title, note.body, ...note.images.map((i) => i.reading ?? "")].filter((t) => t.trim()).join("\n\n");
  if (!text.trim()) return;
  try {
    await indexText(text, { id: noteDocId(note.id), filename: note.title || "Untitled note", mime: NOTE_MIME, courseId: note.courseId });
    forget(note.courseId);
  } catch (e) {
    // The note itself is saved; it is only missing from search.
    console.warn("Note not indexed:", e);
  }
}

export async function unindexNote(noteId: string, courseId: string): Promise<void> {
  await removeDocument(noteDocId(noteId)).catch(() => {});
  forget(courseId);
}

// Each course's chunk vectors stay in memory after the first search.
const cache = new Map<string, StoredChunk[]>();
const forget = (courseId: string) => cache.delete(courseId);
// Files finish reading and indexing in the background.
useImports.subscribe((s, was) => s.version !== was.version && cache.clear());

export interface Hit {
  text: string;
  cite: Cite;
  score: number;
}

// The course's passages closest to the query, from its files and notes only: by
// meaning when a search model has indexed them, by words otherwise.
export async function searchCourse(courseId: string, query: string, k = 4): Promise<Hit[]> {
  if (!cache.has(courseId)) cache.set(courseId, await getCourseChunks(courseId));
  const chunks = cache.get(courseId)!;
  if (!chunks.length) return [];
  const found = (await searchByMeaning(query, chunks, k)) ?? topKByWords(query, chunks, k);
  const names = new Map((await getDocuments()).map((d) => [d.id, d.filename]));
  return found.map((r) => ({
    text: r.chunk.text,
    score: r.score,
    cite: { documentId: r.chunk.documentId, filename: names.get(r.chunk.documentId) ?? "?", page: r.chunk.page },
  }));
}

// Null when no search model is installed, or it has not indexed every passage.
async function searchByMeaning(query: string, chunks: StoredChunk[], k: number) {
  try {
    const model = await embedModelName();
    const [q] = await embed([embedPrefixes(model).query + query]);
    const usable = usableChunks(chunks, model, q.length);
    return usable.length < chunks.length ? null : topKByCosine(q, usable, k).filter((r) => r.score >= minScoreFor(model));
  } catch {
    return null;
  }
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
