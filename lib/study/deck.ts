// Flashcards made from a course's files and notes, a few passages at a time so
// a small phone model can cope. Each batch is saved as it arrives, so stopping
// keeps the cards made so far.

import { getCourseChunks, getDocuments, type StoredChunk } from "../storage/database";
import { generateCards } from "./ai";
import { getCards, makeCard, saveCard } from "./db";
import { citeLabel, searchCourse } from "./materials";
import { spread } from "./quiz";
import type { CancelToken } from "./summarise";
import type { Course } from "./types";
import { tx } from "../ui/tr";

const PER_BATCH = 5;

// `documentId` limits it to one file, `topics` to passages about them; with
// neither, the cards cover the whole course from start to end.
export async function buildDeck(
  course: Course,
  setup: { count: number; documentId?: string | null; topics?: string[] },
  onProgress: (made: number, of: number) => void,
  token: CancelToken,
): Promise<number> {
  const names = new Map((await getDocuments()).map((d) => [d.id, d.filename]));
  const all = await getCourseChunks(course.id);
  const pool = setup.documentId ? all.filter((c) => c.documentId === setup.documentId) : all;
  if (!pool.length) throw new Error(tx("There is nothing to make cards from yet. Add a file or write a note first. If you just added a file, wait until it says Ready."));
  const label = (c: StoredChunk) => citeLabel({ documentId: c.documentId, filename: names.get(c.documentId) ?? "?", page: c.page });

  const batches = Math.ceil(setup.count / PER_BATCH);
  const had = new Set((await getCards(course.id)).map((c) => c.front.toLowerCase()));
  const parts = spread(pool, Math.min(pool.length, batches * 2));
  const topics = setup.topics ?? [];
  let made = 0;
  let lastError: unknown = null;
  onProgress(0, setup.count);
  for (let b = 0; b < batches && made < setup.count && !token.cancelled; b++) {
    const topic = topics.length ? topics[b % topics.length] : null;
    let text: string;
    let source: string;
    if (topic) {
      const hits = await searchCourse(course.id, topic, 2);
      if (!hits.length) continue;
      text = hits.map((h) => h.text).join("\n\n");
      source = citeLabel(hits[0].cite);
    } else {
      const two = [parts[(b * 2) % parts.length], parts[(b * 2 + 1) % parts.length]];
      text = [...new Set(two.map((c) => c.text))].join("\n\n");
      source = label(two[0]);
    }
    try {
      const cards = await generateCards({ course: `${course.code} ${course.title}`, notes: text, count: Math.min(PER_BATCH, setup.count - made) });
      for (const c of cards) {
        if (had.has(c.front.toLowerCase())) continue;
        had.add(c.front.toLowerCase());
        await saveCard(makeCard({ courseId: course.id, front: c.front, back: c.back, topic: topic ?? source }));
        made++;
      }
    } catch (e) {
      if (token.cancelled) break;
      lastError = e; // one unreadable answer should not lose the rest
    }
    onProgress(made, setup.count);
  }
  if (!made && lastError) throw lastError;
  return made;
}
