// Optional online model through any OpenAI-compatible chat API (OpenAI,
// OpenRouter, Groq, Together, Google Gemini's OpenAI endpoint, or LM Studio /
// Ollama on the home network). Off unless the user turns it on in Settings.
// The key lives in SecureStore and is never logged or put in a URL.

import * as SecureStore from "expo-secure-store";
import { prefs } from "../store/prefs";
import type { CompletionMessage, CompletionResult } from "./llm-engine";
import { tx } from "../ui/tr";

const KEY_NAME = "online_api_key";
const TIMEOUT_MS = 60_000; // thinking models are slow to start
// Thinking counts against max_tokens, and Gemini 3 and 4 cannot turn it off:
// without room for it they stop before the answer and send no text.
const THINKING_ROOM = 2048;
const MORE_ROOM = 8192;

export async function getOnlineKey(): Promise<string> {
  return (await SecureStore.getItemAsync(KEY_NAME)) ?? "";
}

export async function setOnlineKey(key: string): Promise<void> {
  const k = key.trim();
  if (k) await SecureStore.setItemAsync(KEY_NAME, k);
  else await SecureStore.deleteItemAsync(KEY_NAME);
}

// Plain http is allowed only on this phone or the home network (LM Studio,
// Ollama); anything on the internet must use https so the key is encrypted.
function isLocalHost(host: string): boolean {
  return /^(localhost|(127|10)(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})$/.test(host) || host.endsWith(".local");
}

// The full chat-completions URL for a base URL, or null when it is unsafe or invalid.
export function chatCompletionsUrl(base: string): string | null {
  let url: URL;
  try {
    url = new URL(base.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocalHost(url.hostname))) return null;
  const path = url.pathname.replace(/\/+$/, "");
  url.pathname = path.endsWith("/chat/completions") ? path : `${path}/chat/completions`;
  return url.toString();
}

export interface OnlineSettings {
  url: string | null;
  model: string;
  key: string;
}

export async function onlineSettings(): Promise<OnlineSettings> {
  return { url: chatCompletionsUrl(prefs.onlineBaseUrl), model: prefs.onlineModel, key: await getOnlineKey() };
}

// Whether this question goes online. Actions never do: they run on the phone.
export function wantsOnline(mode: "off" | "fallback" | "always", modelReady: boolean): boolean {
  if (mode === "always") return true;
  // Local first: "when needed" means only when no phone model is loaded.
  if (mode === "fallback") return !modelReady;
  return false;
}

export class OnlineError extends Error {
  // Too many questions for now, or the service is overloaded: worth waiting.
  constructor(message: string, readonly busy = false) {
    super(message);
  }
}

// The answer without its thinking; some services send it inside the text.
const answerOnly = (s: string) => s.replace(/<(think|thought)>[\s\S]*?(?:<\/\1>|$)/g, "").trim();

// Text, or text plus pictures for models that accept images.
export type RemoteMessage =
  | CompletionMessage
  | { role: "user"; content: ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[] };

export async function remoteGenerate(
  messages: RemoteMessage[],
  opts: { maxTokens?: number; temperature?: number; topP?: number } = {},
  settings?: OnlineSettings,
  room = THINKING_ROOM,
): Promise<CompletionResult> {
  const s = settings ?? (await onlineSettings());
  if (!s.url) throw new OnlineError(tx("The online model address is missing or not https."));
  if (!s.model) throw new OnlineError(tx("No online model name is set."));
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(s.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(s.key ? { Authorization: `Bearer ${s.key}` } : {}),
      },
      body: JSON.stringify({
        model: s.model,
        messages,
        max_tokens: (opts.maxTokens ?? 512) + room,
        temperature: opts.temperature ?? 0.7,
        top_p: opts.topP ?? 0.9,
        stream: false,
      }),
      signal: controller.signal,
    });
  } catch {
    throw new OnlineError(controller.signal.aborted ? tx("The online model took too long to answer.") : tx("No internet connection to the online model."));
  } finally {
    clearTimeout(timer);
  }
  const raw = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(raw);
    if (Array.isArray(data)) data = data[0]; // Gemini wraps errors in a list
  } catch {}
  if (!res.ok) {
    const reason = typeof data?.error?.message === "string" ? data.error.message : `HTTP ${res.status}`;
    if ([429, 502, 503, 504, 529].includes(res.status)) {
      throw new OnlineError(tx("The online model is busy, or its free limit is used up. Wait a minute, or choose another model. It said: {0}", reason.slice(0, 160)), true);
    }
    throw new OnlineError(res.status === 401 || res.status === 403 ? tx("The API key was refused.") : tx("The online model said: {0}", reason.slice(0, 160)));
  }
  const choice = data?.choices?.[0];
  if (!choice) throw new OnlineError(tx("The online model sent an answer Beginora could not read."));
  const text = answerOnly(typeof choice.message?.content === "string" ? choice.message.content : "");
  if (!text) {
    if (room < MORE_ROOM) return remoteGenerate(messages, opts, s, MORE_ROOM);
    throw new OnlineError(tx("The online model spent its whole answer thinking and wrote nothing. Try again, or choose another model."));
  }
  return {
    text,
    reasoningContent: "",
    tokensPredicted: Number(data?.usage?.completion_tokens) || 0,
    tokensEvaluated: Number(data?.usage?.prompt_tokens) || 0,
    timings: { promptMs: 0, predictedMs: Date.now() - started, predictedPerSecond: 0 },
    stoppedByLimit: choice.finish_reason === "length",
    stoppedByUser: false,
  };
}

// Settings > Online model > Test connection.
export async function testOnline(settings: OnlineSettings): Promise<{ ok: boolean; message: string }> {
  try {
    const r = await remoteGenerate([{ role: "user", content: "Reply with the single word OK." }], { maxTokens: 10, temperature: 0 }, settings);
    return { ok: true, message: `Connected. The model replied: "${r.text.trim().slice(0, 40)}"` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}
