// Reads pictures: diagrams in study notes and photos of timetables. Local
// first: a small vision model on the phone (an optional download), then the
// user's online model, which must accept images. The vision model loads only
// while it reads a picture, so it never sits in memory beside the chat model.

import * as FileSystem from "expo-file-system/legacy";
import { initLlama } from "llama.rn";
import { downloadModel, MODELS_DIR } from "../models/download-manager";
import { resolveUrl } from "../models/hf-client";
import { prefs } from "../store/prefs";
import { onlineSettings, remoteGenerate } from "./remote-engine";
import { tx } from "../ui/tr";

// SmolVLM 500M (Apache-2.0): about 437 MB plus a 109 MB image projector.
export const VISION_MODEL = {
  name: "SmolVLM 500M",
  repo: "ggml-org/SmolVLM-500M-Instruct-GGUF",
  model: { file: "SmolVLM-500M-Instruct-Q8_0.gguf", bytes: 436_806_912 },
  mmproj: { file: "mmproj-SmolVLM-500M-Instruct-Q8_0.gguf", bytes: 108_783_360 },
};

const DIR = `${MODELS_DIR}vision/`;
const modelPath = DIR + VISION_MODEL.model.file;
const mmprojPath = DIR + VISION_MODEL.mmproj.file;

export async function hasVisionModel(): Promise<boolean> {
  const [a, b] = await Promise.all([FileSystem.getInfoAsync(modelPath), FileSystem.getInfoAsync(mmprojPath)]);
  return a.exists && b.exists;
}

// Downloads both files; progress is 0 to 1 over the two.
export async function downloadVisionModel(onProgress?: (p: number) => void): Promise<{ ok: boolean; error?: string }> {
  const info = await FileSystem.getInfoAsync(DIR);
  if (!info.exists) await FileSystem.makeDirectoryAsync(DIR, { intermediates: true });
  const total = VISION_MODEL.model.bytes + VISION_MODEL.mmproj.bytes;
  let done = 0;
  for (const part of [VISION_MODEL.mmproj, VISION_MODEL.model]) {
    const path = DIR + part.file;
    if ((await FileSystem.getInfoAsync(path)).exists) {
      done += part.bytes;
      continue;
    }
    const r = await downloadModel({
      modelId: `vision:${part.file}`,
      url: resolveUrl(VISION_MODEL.repo, part.file),
      fileName: part.file,
      filePath: path,
      expectedBytes: part.bytes,
      onProgress: (p) => onProgress?.((done + p.bytesWritten) / total),
    });
    if (!r.ok) return { ok: false, error: r.error ?? (r.paused ? "Paused." : "Download stopped.") };
    done += part.bytes;
  }
  onProgress?.(1);
  return { ok: true };
}

export async function deleteVisionModel(): Promise<void> {
  await FileSystem.deleteAsync(DIR, { idempotent: true });
}

let busy: Promise<unknown> = Promise.resolve();

async function readOnPhone(uri: string, prompt: string): Promise<string> {
  const ctx = await initLlama({ model: modelPath, n_ctx: 4096, n_gpu_layers: 0, ctx_shift: false });
  try {
    if (!(await ctx.initMultimodal({ path: mmprojPath, use_gpu: false, image_max_tokens: 512 }))) throw new Error("The vision model could not start.");
    const r = await ctx.completion({
      messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: uri } }, { type: "text", text: prompt }] }],
      n_predict: 500,
      temperature: 0.2,
      penalty_repeat: 1.15,
    });
    return r.text.trim();
  } finally {
    await ctx.release().catch(() => {});
  }
}

async function readOnline(uri: string, prompt: string): Promise<string> {
  const settings = await onlineSettings();
  if (!settings.url || !settings.model) throw new Error("No online model is set up.");
  const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  const mime = /\.png$/i.test(uri) ? "image/png" : /\.webp$/i.test(uri) ? "image/webp" : "image/jpeg";
  const r = await remoteGenerate(
    [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: `data:${mime};base64,${b64}` } }] }],
    { maxTokens: 900, temperature: 0.2 },
    settings,
  );
  return r.text.trim();
}

// What the picture shows, in words. Throws a message the student can read
// when neither reader is available.
export function readImage(uri: string, prompt: string): Promise<{ text: string; source: "phone" | "online" }> {
  const run = async () => {
    const errors: string[] = [];
    if (prefs.onlineMode !== "always" && (await hasVisionModel())) {
      try {
        const text = await readOnPhone(uri, prompt);
        if (text) return { text, source: "phone" as const };
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
    if (prefs.onlineMode !== "off") {
      try {
        const text = await readOnline(uri, prompt);
        if (text) return { text, source: "online" as const };
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
    throw new Error(
      errors[0] ??
        tx("To read pictures, download the picture model in Settings > Assistant, or turn on an online model that accepts images."),
    );
  };
  // One picture at a time: two vision contexts would not fit in memory.
  const next = busy.then(run, run);
  busy = next.catch(() => {});
  return next;
}
