// Document retrieval for the query_document tool: embed the query, brute-force
// cosine-rank the stored chunk vectors in TypeScript, and return the top-k text
// (with source citations) for the orchestrator query-loop to ground an answer.
// No sqlite-vec — Expo's SQLite can't load extensions; at personal-document
// scale (a few thousand chunks) a plain in-memory scan is more than fast enough.

import { embed, embedModelName, embedPrefixes, minScoreFor, EmbeddingModelMissingError } from "../llm/embed-engine";
import { getAllChunks, getDocuments, type StoredChunk } from "../storage/database";
import type { ToolCallResult, Language } from "./types";
import { topKByCosine } from "../documents/similarity";

const TOP_K = 5;

// Vectors are only comparable when the same model made them: `dot()` reads
// min(a, b) entries, so mixed models give silent nonsense. Legacy chunks (no
// recorded model) are kept only when their length matches the query vector.
export function usableChunks(chunks: StoredChunk[], model: string, dims: number): StoredChunk[] {
  return chunks.filter((c) => (c.embedModel ? c.embedModel === model : c.embedding.length === dims));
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

  let queryVec: Float32Array;
  let model: string;
  try {
    model = await embedModelName();
    const [vec] = await embed([embedPrefixes(model).query + query]);
    queryVec = vec;
  } catch (err) {
    if (err instanceof EmbeddingModelMissingError) {
      return {
        success: false,
        message:
          lang === "it"
            ? "Nessun modello di embedding installato. Aggiungine uno (es. Nomic Embed) dal gestore modelli per cercare nei documenti."
            : "No embedding model is installed. Add one (e.g. Nomic Embed) from the model manager to search documents.",
        error: "embedding model missing",
      };
    }
    return {
      success: false,
      message:
        lang === "it"
          ? "Errore durante la ricerca nei documenti."
          : "Failed to search your documents.",
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const usable = usableChunks(chunks, model, queryVec.length);
  if (usable.length === 0) {
    return {
      success: false,
      message:
        lang === "it"
          ? "I tuoi documenti sono stati indicizzati con un altro modello. Aprili e tocca Reindicizza."
          : "Your documents were indexed with a different search model. Open Documents and tap Re-index.",
    };
  }
  const top = topKByCosine(queryVec, usable, TOP_K);

  // Relevance floor: if even the best match is weak, don't feed unrelated
  // passages to the model (which is told to answer "using ONLY this data" and
  // would otherwise confabulate) — say we found nothing instead.
  if (top.length === 0 || top[0].score < minScoreFor(model)) {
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
