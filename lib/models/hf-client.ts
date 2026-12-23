// Minimal HuggingFace Hub client — the ONLY network egress in Vesta, and only
// ever called on an explicit user action (browsing a repo or starting a
// download). No telemetry, no prefetch, no background calls.
//
// URL builders and the tree parser are pure (unit-tested); the two functions
// that actually hit the network are thin wrappers around fetch().

const HF = "https://huggingface.co";

export interface HfFile {
  path: string;
  sizeBytes: number;
  sha256: string | null; // LFS oid, when present
}

export function treeUrl(repo: string): string {
  return `${HF}/api/models/${repo}/tree/main?recursive=1`;
}

export function resolveUrl(repo: string, file: string): string {
  // Encode each path segment but preserve directory separators.
  const encoded = file.split("/").map(encodeURIComponent).join("/");
  return `${HF}/${repo}/resolve/main/${encoded}?download=true`;
}

// Pure: turn a raw HF tree response into the list of downloadable GGUF files.
// The tree API returns objects like:
//   { type, path, size, oid, lfs?: { oid, size, pointerSize } }
// For LFS-backed GGUFs the real byte size lives in `size` (or `lfs.size`) and
// the sha256 is `lfs.oid`.
export function parseGgufTree(entries: unknown): HfFile[] {
  if (!Array.isArray(entries)) return [];
  const files: HfFile[] = [];
  for (const e of entries) {
    if (!e || typeof e !== "object") continue;
    const obj = e as Record<string, unknown>;
    if (obj.type === "directory") continue;
    const path = typeof obj.path === "string" ? obj.path : null;
    if (!path || !path.toLowerCase().endsWith(".gguf")) continue;
    const lfs = (obj.lfs as Record<string, unknown> | undefined) ?? undefined;
    const sizeBytes =
      typeof obj.size === "number"
        ? obj.size
        : typeof lfs?.size === "number"
          ? (lfs.size as number)
          : 0;
    const sha256 = typeof lfs?.oid === "string" ? (lfs.oid as string) : null;
    files.push({ path, sizeBytes, sha256 });
  }
  // Largest first is a poor default for quants; sort by path for stability.
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

// Network: list the .gguf files in a public repo. Throws on network/HTTP error
// so callers can show a precise message (gated repos surface as 401/403).
export async function listGgufFiles(repo: string): Promise<HfFile[]> {
  const res = await fetch(treeUrl(repo), {
    headers: { Accept: "application/json" },
  });
  if (res.status === 401 || res.status === 403) {
    const err = new Error("GATED") as Error & { code?: string };
    err.code = "GATED";
    throw err;
  }
  if (!res.ok) {
    throw new Error(`HuggingFace returned HTTP ${res.status} for ${repo}`);
  }
  const json = (await res.json()) as unknown;
  return parseGgufTree(json);
}

export interface AccessResult {
  ok: boolean;
  status: number;
  gated: boolean;
}

// Network: HEAD probe to decide anonymous-vs-gated before downloading.
export async function checkAccess(url: string): Promise<AccessResult> {
  const res = await fetch(url, { method: "HEAD" });
  return {
    ok: res.ok,
    status: res.status,
    gated: res.status === 401 || res.status === 403,
  };
}

export interface HfModel {
  repo: string;
  params: number; // how many parameters, e.g. 1.9e9
  license: string | null;
}

// Chat model types the bundled llama.rn can load (checked against its source
// in the tests). Others download fine, then fail to start.
export const CHAT_ARCHS = [
  "llama", "qwen2", "qwen2moe", "qwen2vl", "qwen3", "qwen3moe", "qwen3vl", "qwen35", "gemma", "gemma2", "gemma3", "gemma3n",
  "phi2", "phi3", "lfm2", "lfm2moe", "smollm3", "granite", "granitemoe", "granitehybrid", "minicpm", "minicpm3", "internlm2",
  "stablelm", "falcon", "falcon-h1", "exaone", "exaone4", "olmo2", "olmoe", "hunyuan-dense", "ernie4_5", "mistral3",
];
const NOT_CHAT = /embed|rerank|\basr\b|\btts\b|whisper|voxtral|\bocr\b|omni|controlvector|steering/i;

// Sizes are plain numbers: the site misreads "3188M".
export function searchUrl(query: string, maxParams: number): string {
  const fields = ["gguf", "gated", "tags"].map((f) => `&expand[]=${f}`).join("");
  const words = query.trim() ? `&search=${encodeURIComponent(query.trim())}` : "";
  return `${HF}/api/models?filter=gguf&sort=downloads&direction=-1&limit=60&num_parameters=min:100000000,max:${Math.floor(maxParams)}${fields}${words}`;
}

// Pure: the chat models in a search reply that this app can open, most downloaded first.
export function parseModelSearch(json: unknown): HfModel[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((m: { id?: unknown; gated?: unknown; tags?: unknown; gguf?: { total?: unknown; architecture?: unknown } } | null) => {
    const params = m?.gguf?.total;
    if (!m || typeof m.id !== "string" || typeof params !== "number" || params < 1e8 || m.gated) return [];
    if (!CHAT_ARCHS.includes(String(m.gguf?.architecture)) || NOT_CHAT.test(m.id)) return [];
    const tag = Array.isArray(m.tags) ? m.tags.find((t) => typeof t === "string" && t.startsWith("license:")) : null;
    return [{ repo: m.id, params, license: tag ? String(tag).slice(8) : null }];
  });
}

// What to suggest for a student's phone: known publishers, open licences, big
// enough for facts, one entry per model. Those up to `easy` parameters run with
// memory to spare and come first.
const PUBLISHERS = /^(Qwen|unsloth|ggml-org|lmstudio-community|bartowski)\//;
export function suggestions(found: HfModel[], easy: number): HfModel[] {
  const seen = new Set<string>();
  return found
    .filter((m) => PUBLISHERS.test(m.repo) && /^(apache-2\.0|mit)$/.test(m.license ?? "") && m.params > 1.4e9 && !/coder|math|uncensored|abliterat|heretic|dolphin|think|reason|distill|base/i.test(m.repo))
    .filter((m) => {
      const name = m.repo.split("/")[1].replace(/^[a-z]+_/i, "").replace(/-GGUF$/i, "").toLowerCase();
      return !seen.has(name) && seen.add(name);
    })
    .sort((a, b) => Number(b.params <= easy) - Number(a.params <= easy))
    .slice(0, 5);
}

// Network: only on a tap.
export async function searchModels(query: string, maxParams: number): Promise<HfModel[]> {
  const res = await fetch(searchUrl(query, maxParams), { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Hugging Face returned HTTP ${res.status}`);
  return parseModelSearch(await res.json()).filter((m) => m.params <= maxParams);
}
