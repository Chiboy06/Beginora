// Document retrieval for the query_document tool: embed the query, brute-force
// cosine-rank the stored chunk vectors in TypeScript, and return the top-k text
// (with source citations) for the orchestrator query-loop to ground an answer.
// No sqlite-vec — Expo's SQLite can't load extensions; at personal-document
// scale (a few thousand chunks) a plain in-memory scan is more than fast enough.

import { embed, embedModelName, embedPrefixes, minScoreFor, EmbeddingModelMissingError } from "../llm/embed-engine";
import { getAllChunks, getDocuments, type StoredChunk } from "../storage/database";
import type { ToolCallResult, Language } from "./types";
import { topKByCosine, topKByWords, type RankedChunk } from "../documents/similarity";

const TOP_K = 5;

// Vectors are only comparable when the same model made them: `dot()` reads
// min(a, b) entries, so mixed models give silent nonsense. Legacy chunks (no
// recorded model) are kept only when their length matches the query vector.
export function usableChunks(chunks: StoredChunk[], model: string, dims: number): StoredChunk[] {
  return chunks.filter((c) => (c.embedModel ? c.embedModel === model : c.embedding.length === dims));
}

// Null when no search model is installed or none of the text was indexed by it;
// the caller then searches by words.
async function searchByMeaning(query: string, chunks: StoredChunk[]): Promise<RankedChunk[] | null> {
  try {
    const model = await embedModelName();
    const [queryVec] = await embed([embedPrefixes(model).query + query]);
    const usable = usableChunks(chunks, model, queryVec.length);
    if (!usable.length) return null;
    const top = topKByCosine(queryVec, usable, TOP_K);
    return top.length && top[0].score >= minScoreFor(model) ? top : [];
  } catch (err) {
    if (!(err instanceof EmbeddingModelMissingError)) console.warn("Search by meaning failed, using words:", err);
    return null;
  }
}

export async function queryDocuments(
  query: string,
  lang: Language,
): Promise<ToolCallResult> {
  let chunks: StoredChunk[];
  try {
    chunks = await getAllChunks();
  } catch (err) {
    return {
      success: false,
      message:
        lang === "it"
          ? "Errore nella lettura dei documenti."
          : "Failed to read your documents.",
      error: err instanceof Error ? err.message : String(err),
    };
  }

  if (chunks.length === 0) {
    return {
      success: false,
      message:
        lang === "it"
          ? "Non hai ancora importato nessun documento."
          : "You haven't imported any documents yet.",
    };
  }

  const top = (await searchByMeaning(query, chunks)) ?? topKByWords(query, chunks, TOP_K);

  // Relevance floor: if nothing matches well, don't feed unrelated passages to
  // the model (which is told to answer "using ONLY this data" and would
  // otherwise confabulate) — say we found nothing instead.
  if (top.length === 0) {
    return {
      success: false,
      message:
        lang === "it"
          ? "Non ho trovato nulla di pertinente nei tuoi documenti."
          : "I couldn't find anything relevant in your documents.",
    };
  }

  // Cite the source document + chunk so the model (and user) can see where each
  // passage came from. Language-neutral so the label never forces an English
  // token into a localized answer.
  const docs = await getDocuments();
  const nameById = new Map(docs.map((d) => [d.id, d.filename]));
  const data = top
    .map((r) => {
      const src = nameById.get(r.chunk.documentId) ?? "?";
      return `[${src} ${r.chunk.page ? `p.${r.chunk.page}` : `#${r.chunk.ordinal + 1}`}]\n${r.chunk.text}`;
    })
    .join("\n\n");

  return { success: true, message: "", data };
}
