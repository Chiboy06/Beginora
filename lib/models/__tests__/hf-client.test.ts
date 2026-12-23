import fs from "fs";
import path from "path";
import { CHAT_ARCHS, parseModelSearch, suggestions, searchUrl, treeUrl, resolveUrl, parseGgufTree } from "../hf-client";

describe("treeUrl", () => {
  it("builds the recursive tree endpoint", () => {
    expect(treeUrl("Qwen/Qwen3-4B-GGUF")).toBe(
      "https://huggingface.co/api/models/Qwen/Qwen3-4B-GGUF/tree/main?recursive=1",
    );
  });
});

describe("resolveUrl", () => {
  it("builds a resolve URL with download flag", () => {
    expect(resolveUrl("Qwen/Qwen3-4B-GGUF", "Qwen3-4B-Q4_K_M.gguf")).toBe(
      "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf?download=true",
    );
  });
  it("encodes segments but preserves directory separators", () => {
    expect(resolveUrl("org/repo", "sub dir/file name.gguf")).toBe(
      "https://huggingface.co/org/repo/resolve/main/sub%20dir/file%20name.gguf?download=true",
    );
  });
});

describe("parseGgufTree", () => {
  it("keeps only .gguf files and reads size + sha", () => {
    const tree = [
      { type: "directory", path: "subdir" },
      { type: "file", path: "README.md", size: 100 },
      {
        type: "file",
        path: "model-Q4_K_M.gguf",
        size: 2500,
        lfs: { oid: "abc123", size: 2500, pointerSize: 130 },
      },
      { type: "file", path: "model-Q8_0.gguf", lfs: { oid: "def456", size: 9000 } },
    ];
    const files = parseGgufTree(tree);
    expect(files.map((f) => f.path)).toEqual([
      "model-Q4_K_M.gguf",
      "model-Q8_0.gguf",
    ]);
    expect(files[0]).toEqual({ path: "model-Q4_K_M.gguf", sizeBytes: 2500, sha256: "abc123" });
    // size falls back to lfs.size when top-level size absent
    expect(files[1]).toEqual({ path: "model-Q8_0.gguf", sizeBytes: 9000, sha256: "def456" });
  });
  it("returns [] for non-array / malformed input", () => {
    expect(parseGgufTree(null)).toEqual([]);
    expect(parseGgufTree({} as unknown)).toEqual([]);
    expect(parseGgufTree([{ path: 123 }, "nope", null])).toEqual([]);
  });
  it("is case-insensitive on the extension", () => {
    expect(parseGgufTree([{ type: "file", path: "M.GGUF", size: 1 }])).toHaveLength(1);
  });
});

describe("model search", () => {
  const m = (id: string, architecture: string, total: number, license = "apache-2.0", gated: unknown = false) => ({ id, gated, tags: ["gguf", `license:${license}`], gguf: { architecture, total } });
  it("asks only for sizes the phone can hold", () => {
    expect(searchUrl(" qwen 3 ", 5e9)).toContain("num_parameters=min:100000000,max:5000000000");
    expect(searchUrl(" qwen 3 ", 5e9)).toContain("&search=qwen%203");
    expect(searchUrl("", 5e9)).not.toContain("search=");
  });
  it("keeps chat models the engine can open", () => {
    const found = parseModelSearch([
      m("Qwen/Qwen3-1.7B-GGUF", "qwen3", 1.7e9), m("x/gemma-4-GGUF", "gemma4", 4e9), m("Qwen/Qwen3-Embedding-0.6B-GGUF", "qwen3", 6e8),
      m("x/vision-part", "clip", 4e8), m("x/locked", "llama", 1e9, "mit", "auto"), { id: "x/no-details" }, null,
    ]);
    expect(found).toEqual([{ repo: "Qwen/Qwen3-1.7B-GGUF", params: 1.7e9, license: "apache-2.0" }]);
    expect(parseModelSearch({ error: "busy" })).toEqual([]);
  });
  it("suggests one open model per name from known publishers", () => {
    const list = ["unsloth/Qwen3.5-2B-GGUF", "bartowski/Qwen_Qwen3.5-2B-GGUF", "someone/Qwen3.8-4B-GGUF", "bartowski/Qwen3-4B-abliterated-GGUF"].map((repo) => ({ repo, params: 2e9, license: "apache-2.0" }));
    expect(suggestions([...list, { repo: "bartowski/LFM2.5-GGUF", params: 2e9, license: "other" }], 5e9).map((x) => x.repo)).toEqual(["unsloth/Qwen3.5-2B-GGUF"]);
    const big = { repo: "Qwen/Qwen3-4B-GGUF", params: 4e9, license: "mit" };
    expect(suggestions([big, list[0]], 3e9)[0].repo).toBe("unsloth/Qwen3.5-2B-GGUF");
  });
  it("lists only types the bundled engine knows", () => {
    const source = fs.readFileSync(path.join(__dirname, "../../../node_modules/llama.rn/cpp/llama-arch.cpp"), "utf8");
    expect(CHAT_ARCHS.filter((a) => !new RegExp(`LLM_ARCH_\\w+,\\s+"${a}"`).test(source))).toEqual([]);
  });
});
