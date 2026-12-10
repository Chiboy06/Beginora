// Embedding GGUFs must not be treated as chat models, and vectors from
// different embedding models must never be compared.
jest.mock("llama.rn", () => ({ initLlama: jest.fn() }));
jest.mock("../../storage/database", () => ({}));
jest.mock("uuid", () => ({ v4: () => "id" }));
jest.mock("expo-file-system/legacy", () => ({}));

import { guessRole } from "../model-registry";
import { embedPrefixes, minScoreFor } from "../../llm/embed-engine";
import { usableChunks } from "../../orchestrator/document-retriever";
import type { StoredChunk } from "../../storage/database";

describe("guessRole", () => {
  it("spots embedding models by name", () => {
    expect(guessRole("all-MiniLM-L6-v2-Q8_0.gguf")).toBe("embedding");
    expect(guessRole("nomic-embed-text-v1.5.Q4_K_M.gguf")).toBe("embedding");
    expect(guessRole("bge-small-en-v1.5-q8_0.gguf")).toBe("embedding");
    expect(guessRole("LFM2.5-1.2B-Instruct-Q4_K_M.gguf")).toBe("primary");
    expect(guessRole("Qwen3-1.7B-Q4_K_M.gguf")).toBe("primary");
  });

  it("trusts GGUF architecture over the name", () => {
    expect(guessRole("model.gguf", "bert")).toBe("embedding");
    expect(guessRole("model.gguf", "nomic-bert")).toBe("embedding");
    expect(guessRole("my-embed-chat.gguf", "lfm2")).toBe("primary");
  });
});

describe("embedding model settings", () => {
  it("uses task prefixes only for nomic", () => {
    expect(embedPrefixes("nomic-embed-text-v1.5.Q4_K_M.gguf").query).toBe("search_query: ");
    expect(embedPrefixes("all-MiniLM-L6-v2-Q8_0.gguf")).toEqual({ doc: "", query: "" });
  });

  it("uses a lower relevance floor for non-nomic models", () => {
    expect(minScoreFor("nomic-embed-text-v1.5.Q4_K_M.gguf")).toBe(0.28);
    expect(minScoreFor("all-MiniLM-L6-v2-Q8_0.gguf")).toBe(0.2);
  });
});

describe("usableChunks", () => {
  const chunk = (id: string, model: string | null, dims: number): StoredChunk => ({
    id,
    documentId: "d",
    ordinal: 0,
    text: id,
    embedding: new Float32Array(dims),
    embedModel: model,
    page: null,
  });

  it("keeps only chunks made by the current model", () => {
    const out = usableChunks(
      [chunk("same", "mini.gguf", 384), chunk("other", "nomic.gguf", 768), chunk("legacy-match", null, 384), chunk("legacy-miss", null, 768)],
      "mini.gguf",
      384,
    );
    expect(out.map((c) => c.id)).toEqual(["same", "legacy-match"]);
  });
});
