// Summaries of course files and of a whole course, built to run on a phone.
//
// Per file: the file's text is cut into ~3,000-character sections; each section
// becomes a few bullet points (one short model call each, saved as it arrives
// so a cancel or an app kill resumes where it stopped). The bullets are then
// merged into one summary with a topic list.
//
// Whole course: merges the saved per-file summaries and the notes, never the raw
// text, so the last step stays one model call however big the course is. When
// the inputs are too long for one call they are merged in groups first.
//
// shortcut: runs only while the app is open; move to expo-background-task when
// students ask for overnight summaries.

import { getDatabase, getDocumentChunks } from "../storage/database";
import { getNotes, getPractice } from "./db";
import { getReadyMaterials, useStudyJob } from "./materials";
import { MATH_RULE, studyWrite } from "./ai";
import { tx } from "../ui/tr";

export const SECTION_CHARS = 3000;
// One model call's input. ~2,000 tokens plus the answer fits a 4,096 context.
export const MERGE_CHARS = 8000;

export interface CancelToken {
  cancelled: boolean;
}

export class CancelledError extends Error {
  constructor() {
    super("Stopped. The work done so far is saved.");
    this.name = "CancelledError";
  }
}

// Consecutive texts packed into sections of at most `max` characters. A single
// text longer than max is its own section.
export function sections(texts: string[], max = SECTION_CHARS): string[] {
  const out: string[] = [];
  let cur = "";
  for (const t of texts) {
    if (cur && cur.length + t.length + 2 > max) {
      out.push(cur);
      cur = "";
    }
    cur = cur ? `${cur}\n\n${t}` : t;
  }
  if (cur) out.push(cur);
  return out;
}

// Splits "summary … Topics: a, b" or a "Topics:" line followed by one topic per
// line. The topic list ends at the next heading line such as "Likely in the exam:".
export function splitTopics(text: string): { summary: string; topics: string[] } {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => /^\s*(?:#+\s*)?(?:\*\*)?topics(?:\*\*)?\s*:?\s*(?:\*\*)?/i.test(l) && /topics/i.test(l.slice(0, 20)));
  if (at < 0) return { summary: text.trim(), topics: [] };
  const inline = lines[at].replace(/^\s*(?:#+\s*)?(?:\*\*)?topics(?:\*\*)?\s*:?\s*(?:\*\*)?/i, "");
  const items = inline.trim() ? inline.split(/[,;]/) : [];
  for (const l of lines.slice(at + 1)) {
    if (/^\s*(?:#+\s*)?(?:\*\*)?[A-Za-z][^:\n]{2,40}:\s*(?:\*\*)?\s*$/.test(l)) break;
    if (l.trim()) items.push(l);
  }
  const topics = items
    .map((t) => t.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/\*\*/g, "").trim())
    .filter((t) => t.length > 1 && t.length < 120);
  return { summary: lines.slice(0, at).join("\n").trim(), topics: [...new Set(topics)].slice(0, 40) };
}

// Merges texts until the result fits one model call: groups that fit are each
// merged into one shorter text, and that repeats. `merge` is the model call.
export async function reduceToFit(
  texts: string[],
  merge: (group: string[]) => Promise<string>,
  token: CancelToken,
  max = MERGE_CHARS,
): Promise<string[]> {
  let cur = texts;
  while (cur.join("\n\n").length > max && cur.length > 1) {
    const groups: string[][] = [];
    for (const t of cur) {
      const last = groups[groups.length - 1];
      if (last && last.join("\n\n").length + t.length + 2 <= max) last.push(t);
      else groups.push([t]);
    }
    // No two texts fit together: cut each, or nothing would ever shrink.
    if (groups.length === cur.length) return cur.map((t) => t.slice(0, Math.floor(max / cur.length)));
    const next: string[] = [];
    for (const g of groups) {
      if (token.cancelled) throw new CancelledError();
      next.push(g.length === 1 ? g[0] : await merge(g));
    }
    cur = next;
  }
  return cur.length === 1 && cur[0].length > max ? [cur[0].slice(0, max)] : cur;
}

const BULLETS =
  "You summarise one section of a university lecture file for a student. Write 5 to 8 short bullet points of what this section teaches: definitions, key facts, formulas and steps. State the facts themselves; never write about 'the section' or 'the document'. No introduction. " + MATH_RULE;
const MERGE =
  "Merge these notes about one university course into one shorter set of bullet points. Keep every distinct idea and every formula, drop repeats. No introduction. " + MATH_RULE;

// --- Per file ---

export interface DocSummary {
  documentId: string;
  parts: string[];
  summary: string | null;
  topics: string[];
  state: "none" | "running" | "done" | "failed";
}

export async function getDocSummary(documentId: string): Promise<DocSummary> {
  const d = await getDatabase();
  const r = await d.getFirstAsync<any>("SELECT * FROM doc_summaries WHERE document_id = ?", documentId);
  if (!r) return { documentId, parts: [], summary: null, topics: [], state: "none" };
  return { documentId, parts: JSON.parse(r.parts), summary: r.summary, topics: JSON.parse(r.topics), state: r.state };
}

async function saveDocSummary(s: DocSummary): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "INSERT OR REPLACE INTO doc_summaries (document_id, parts, summary, topics, state, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    s.documentId, JSON.stringify(s.parts), s.summary, JSON.stringify(s.topics), s.state, Date.now(),
  );
}

export async function summariseDocument(
  doc: { id: string; filename: string },
  course: string,
  onProgress: (label: string) => void,
  token: CancelToken,
  redo = false, // write the summary again from the saved section notes
): Promise<DocSummary> {
  const saved = await getDocSummary(doc.id);
  if (saved.state === "done" && !redo) return saved;
  const chunks = await getDocumentChunks(doc.id);
  // Chunks overlap by a few hundred characters; that repetition is harmless here.
  const secs = sections(chunks.map((c) => (c.page ? `[${c.page}] ${c.text}` : c.text)));
  const s: DocSummary = { ...saved, state: "running" };
  try {
    for (let i = s.parts.length; i < secs.length; i++) {
      if (token.cancelled) throw new CancelledError();
      onProgress(`${doc.filename}: section ${i + 1} of ${secs.length}`);
      const r = await studyWrite(`${BULLETS}\nCourse: ${course}.`, secs[i], { maxTokens: 400, temperature: 0.3 }, 1); // 1: a near-empty page must not stop the file
      if (token.cancelled) throw new CancelledError(); // cut short: not a whole section
      s.parts.push(r.text);
      await saveDocSummary(s);
    }
    onProgress(`${doc.filename}: putting it together`);
    const merged = await reduceToFit(s.parts, async (g) => (await studyWrite(MERGE, g.join("\n\n"), { maxTokens: 500, temperature: 0.3 })).text, token);
    if (token.cancelled) throw new CancelledError();
    const r = await studyWrite(
      `These are notes from the ${course} lecture file "${doc.filename}". Write a study summary that teaches the subject itself: at most 500 words, under a short heading for each main idea, explaining what it means and giving its key formulas with their symbols named. Never write 'this document' or describe the file. ${MATH_RULE} ` +
        "Then a line 'Topics:' followed by the topics it covers, one per line, in teaching order.",
      merged.join("\n\n"),
      { maxTokens: 900, temperature: 0.3 },
      60,
    );
    if (token.cancelled) throw new CancelledError();
    const { summary, topics } = splitTopics(r.text);
    Object.assign(s, { summary, topics, state: "done" as const });
  } catch (e) {
    const err = token.cancelled ? new CancelledError() : e;
    s.state = err instanceof CancelledError ? "running" : "failed";
    await saveDocSummary(s);
    throw err;
  }
  await saveDocSummary(s);
  return s;
}

// --- Whole course ---

export interface CourseSummary {
  summary: string;
  topics: string[];
  sources: string[];
  updatedAt: number;
}

export async function getCourseSummary(courseId: string): Promise<CourseSummary | null> {
  const d = await getDatabase();
  const r = await d.getFirstAsync<any>("SELECT * FROM course_summaries WHERE course_id = ?", courseId);
  return r ? { summary: r.summary, topics: JSON.parse(r.topics), sources: JSON.parse(r.sources), updatedAt: r.updated_at } : null;
}

// What a course summary is built from: each file's id and each note's id with
// its last edit, so editing a note also makes the summary out of date.
export async function courseSources(courseId: string): Promise<string[]> {
  const files = (await getReadyMaterials(courseId)).map((m) => m.id);
  const notes = (await getNotes(courseId)).map((n) => `${n.id}@${n.updatedAt}`);
  return [...files, ...notes].sort();
}

export const isStale = (saved: string[], now: string[]) => saved.length !== now.length || saved.some((s, i) => s !== now[i]);

export async function summariseCourse(
  course: { id: string; code: string; title: string; examAt: number | null },
  onProgress: (label: string) => void,
  token: CancelToken,
  redo = false,
): Promise<CourseSummary> {
  const setJob = useStudyJob.getState().set;
  try {
    const files = await getReadyMaterials(course.id);
    const inputs: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const label = (l: string) => {
        const text = `File ${i + 1} of ${files.length} · ${l}`;
        setJob(`Summarising ${course.code}: ${text}`);
        onProgress(text);
      };
      const s = await summariseDocument(files[i], course.code, label, token, redo);
      if (s.summary) inputs.push(`${files[i].filename}:\n${s.summary}${s.topics.length ? `\nTopics: ${s.topics.join(", ")}` : ""}`);
    }
    for (const n of await getNotes(course.id)) {
      const body = [n.title, n.body, ...n.images.map((im) => im.reading ?? "")].join("\n").trim();
      if (body) inputs.push(`Note "${n.title || "Untitled"}":\n${body.slice(0, SECTION_CHARS)}`);
    }
    if (!inputs.length) throw new Error(tx("Add a file or a note to this course first."));

    onProgress("Putting the course together");
    setJob(`Summarising ${course.code}: putting it together`);
    const merged = await reduceToFit(inputs, async (g) => (await studyWrite(MERGE, g.join("\n\n"), { maxTokens: 600, temperature: 0.3 })).text, token);
    if (token.cancelled) throw new CancelledError();

    const past = (await getPractice(course.id)).filter((p) => p.source === "past").slice(0, 10).map((p) => `- ${p.question.slice(0, 200)}`);
    const exam = course.examAt ? `The exam is on ${new Date(course.examAt).toDateString()}.` : "";
    const r = await studyWrite(
      `You write the study summary of the university course ${course.code} ${course.title}. ${exam}\n` +
        "Write: a summary of 300 to 600 words that teaches the subject itself, under a short heading for each main idea, with its key formulas and their symbols named; never write 'this document' or describe the files. " + MATH_RULE + " Then a line 'Topics:' with the topics one per line in teaching order; " +
        "then a line 'Likely in the exam:' with the 5 to 10 ideas most likely to be examined, one per line." +
        (past.length ? `\nPast exam questions for this course:\n${past.join("\n")}` : ""),
      merged.join("\n\n"),
      { maxTokens: 1100, temperature: 0.3 },
      100,
    );
    if (token.cancelled) throw new CancelledError();
    const { topics } = splitTopics(r.text);
    const out: CourseSummary = { summary: r.text.trim(), topics, sources: await courseSources(course.id), updatedAt: Date.now() };
    const d = await getDatabase();
    await d.runAsync(
      "INSERT OR REPLACE INTO course_summaries (course_id, summary, topics, sources, updated_at) VALUES (?, ?, ?, ?, ?)",
      course.id, out.summary, JSON.stringify(out.topics), JSON.stringify(out.sources), out.updatedAt,
    );
    return out;
  } catch (e) {
    throw token.cancelled ? new CancelledError() : e;
  } finally {
    setJob(null);
  }
}
