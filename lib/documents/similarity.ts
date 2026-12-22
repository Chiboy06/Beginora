// Pure vector-similarity helpers for document retrieval — no native/DB imports
// at runtime (the StoredChunk import is a type, erased at compile time), so these
// are unit-testable in isolation.

import type { StoredChunk } from "../storage/database";

// Dot product. With L2-normalized embeddings this equals cosine similarity.
export function dot(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += a[i] * b[i];
  return sum;
}

export interface RankedChunk {
  chunk: StoredChunk;
  score: number;
}

// Rank chunks by cosine similarity to the query vector, highest first, top k.
// Non-finite scores (from a corrupted embedding BLOB) are dropped rather than
// left to scramble the sort comparator and bury genuine matches.
export function topKByCosine(
  queryVec: Float32Array,
  chunks: StoredChunk[],
  k: number,
): RankedChunk[] {
  const scored = chunks
    .map((chunk) => ({ chunk, score: dot(queryVec, chunk.embedding) }))
    .filter((s) => Number.isFinite(s.score));
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, k);
}

// Words that carry no subject, in English and Italian.
const FILLER = new Set(
  ("the and for are was what which who how why when where does did can could would should about with from this that these those have has you your into than then them they explain tell give please mean means " +
    "che cosa come perché quando dove quale quali sono della delle degli nella con per una uno gli spiega dimmi questo questa").split(" "),
);
// A final "s" is dropped so "queue" finds "queues".
const words = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !FILLER.has(w)).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));

// Search by words, used until a search model has indexed the text. Rarer query
// words count for more, and a word counts once however often a chunk repeats it.
export function topKByWords(query: string, chunks: StoredChunk[], k: number): RankedChunk[] {
  const terms = [...new Set(words(query))];
  if (!terms.length) return [];
  const sets = chunks.map((c) => new Set(words(c.text)));
  const weight = terms.map((t) => Math.log(1 + chunks.length / (1 + sets.filter((s) => s.has(t)).length)));
  const total = weight.reduce((a, b) => a + b, 0);
  return chunks
    .map((chunk, i) => ({ chunk, score: terms.reduce((n, t, j) => n + (sets[i].has(t) ? weight[j] : 0), 0) / total }))
    .filter((r) => r.score > 0.25)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
