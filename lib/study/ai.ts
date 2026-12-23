// Study mode's model work, local first (phone model, then online): practice
// questions from notes, a suggested mark, reading diagrams, and tidying a
// timetable the rules could not read. Every answer is checked before use.

import { crisisReply } from "../ai/decomposer";
import { answers } from "../planner/weekly-ai";
import { isLoaded, stopGeneration } from "../llm/llm-engine";
import { OnlineError, onlineSettings } from "../llm/remote-engine";
import { prefs } from "../store/prefs";
import { readImage } from "../llm/vision-engine";
import { readText } from "../llm/read-text";
import { parseTimetable, timetableMessages, type DraftEvent } from "./parse";
import type { Mark } from "./types";
import { tx } from "../ui/tr";

export const NO_MODEL =
  "There is no chat model on this phone yet. Choose one in Settings > Assistant. The picture model only reads pictures.";

// True when a phone model is loaded or an online model is set up and allowed.
export async function aiReady(): Promise<boolean> {
  if (isLoaded()) return true;
  if (prefs.onlineMode === "off") return false;
  const s = await onlineSettings().catch(() => null);
  return Boolean(s?.url && s?.model);
}

// The phone model may still be loading, or have been closed: wait for it.
async function wakePhoneModel(): Promise<void> {
  if (isLoaded() || prefs.onlineMode === "always") return;
  await import("../store/chat-store").then((m) => m.useChatStore.getState().ensureModel()).catch(() => false);
}

async function needModel(): Promise<void> {
  await wakePhoneModel();
  if (await aiReady()) return;
  const chosen = await import("../models/model-registry").then((m) => m.getActiveModel()).catch(() => null);
  throw new Error(tx(chosen ? "The chat model could not start. Close other apps and try again, or choose a smaller model in Settings > Assistant." : NO_MODEL));
}

// Study answers are format-checked, so small phone models (LFM2.5 1.2B, Qwen3
// 0.6B) are allowed. If no answer is usable, try once more, cooler, which
// helps small models keep the required shape.
async function* studyAnswers(messages: Parameters<typeof answers>[0], options: { maxTokens: number; temperature: number }) {
  const started = stops;
  let failed: unknown;
  const how = { allowTiny: true, onlineFirst: prefs.onlineMode === "always", onError: (e: unknown) => void (failed = e) };
  await wakePhoneModel();
  running++;
  try {
    for (let tries = 0; ; tries++) {
      failed = undefined;
      yield* answers(messages, options, how);
      // Free plans allow a few questions a minute: wait, then go on.
      if (!(failed instanceof OnlineError && failed.busy) || tries === 2) break;
      for (let s = 0; s < 20 && stops === started; s++) await new Promise((r) => setTimeout(r, 1000));
      if (stops !== started) break;
    }
    if (options.temperature > 0.2 && stops === started) yield* answers(messages, { ...options, temperature: 0.2 }, how);
    // Say what the online service said, not only "no usable answer".
    if (failed) throw failed;
  } finally {
    running--;
  }
}

// Ends the answer being written, for work the student stopped or left. Without
// this the phone keeps working on it, and everything else waits its turn.
let running = 0;
let stops = 0;
export function stopStudyAi(): void {
  stops++;
  if (running) void stopGeneration().catch(() => {});
}

// Formulas on every study screen are drawn from LaTeX.
export const MATH_RULE =
  "Write every formula and symbol in LaTeX between single $ signs, like $\\lambda_g = \\frac{\\lambda_0}{\\sqrt{1-(f_c/f)^2}}$. If copying from the file broke a formula, write its standard form only when you are sure of it.";

const strip = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/g, "").trim();

// Free text from the model for Study (summaries, chat). Throws tx(NO_MODEL) when no
// model is ready, or an error when no answer was long enough to use.
export async function studyWrite(
  system: string,
  user: string,
  options: { maxTokens: number; temperature: number },
  minChars = 20,
): Promise<{ text: string; source: "phone" | "online" }> {
  await needModel();
  for await (const a of studyAnswers([{ role: "system", content: system }, { role: "user", content: user }], options)) {
    const text = strip(a.text);
    if (text.length >= minChars) return { text, source: a.source };
  }
  throw new Error(tx("The model gave no usable answer. Try again, or try a larger model."));
}

// "Q: ... A: ..." pairs; small models keep this shape better than JSON.
export function parseQuestions(text: string): { question: string; solution: string | null }[] {
  const out: { question: string; solution: string | null }[] = [];
  const re = /(?:^|\n)\s*(?:\d+[.)]\s*)?(?:\*\*)?Q(?:uestion)?\s*\d*\s*[:.](?:\*\*)?\s*([\s\S]*?)(?:\n\s*(?:\*\*)?A(?:nswer)?\s*\d*\s*[:.](?:\*\*)?\s*([\s\S]*?))?(?=\n\s*(?:\d+[.)]\s*)?(?:\*\*)?Q(?:uestion)?\s*\d*\s*[:.]|$)/gi;
  for (const m of strip(text).matchAll(re)) {
    const question = m[1].trim();
    if (question.length < 8) continue;
    out.push({ question: question.slice(0, 1500), solution: m[2]?.trim().slice(0, 3000) || null });
  }
  return out;
}

export async function generateQuestions(input: { course: string; topic: string | null; notes: string; count?: number }): Promise<{ question: string; solution: string | null }[]> {
  await needModel();
  const n = input.count ?? 5;
  const messages = [
    {
      role: "system" as const,
      content: `You write exam practice questions for a university student. Use only the notes given. Write ${n} questions, each with a short worked answer, in this exact form:\nQ: question\nA: worked answer\n${MATH_RULE}`,
    },
    {
      role: "user" as const,
      content: `Course: ${input.course}${input.topic ? `\nTopic: ${input.topic}` : ""}\nNotes:\n${input.notes.slice(0, 5000)}`,
    },
  ];
  for await (const a of studyAnswers(messages, { maxTokens: 1500, temperature: 0.4 })) {
    const qs = parseQuestions(a.text);
    if (qs.length) return qs.slice(0, n);
  }
  throw new Error(tx("The model's answer could not be read as questions. Try again, or try a larger model."));
}

// A suggested mark; the student has the final say.
export async function suggestMark(input: { question: string; solution: string | null; answer: string }): Promise<{ mark: Mark; why: string } | null> {
  const messages = [
    {
      role: "system" as const,
      content: "You mark a student's answer. Reply with one word, GOT, PARTLY or MISSED, then one short sentence saying why.",
    },
    {
      role: "user" as const,
      content: `Question: ${input.question}\n${input.solution ? `Worked answer: ${input.solution}\n` : ""}Student's answer: ${input.answer}`,
    },
  ];
  for await (const a of studyAnswers(messages, { maxTokens: 120, temperature: 0.1 })) {
    const t = strip(a.text);
    const m = t.match(/\b(GOT|PARTLY|MISSED)\b/i);
    if (m) return { mark: m[1].toLowerCase() as Mark, why: t.replace(m[0], "").replace(/^[\s:.,-]+/, "").slice(0, 300) };
  }
  return null;
}

// What a diagram shows, then feedback against the student's note.
export async function readDiagram(uri: string, context: { course: string; topic: string | null; note: string }) {
  const prompt =
    `This is a diagram from a student's ${context.course} notes${context.topic ? ` on ${context.topic}` : ""}. ` +
    "Describe what it shows: its parts, labels and how they connect. Then say if anything looks wrong or missing" +
    (context.note.trim() ? `, compared with this note: ${context.note.slice(0, 1200)}` : ".");
  try {
    return await readImage(uri, prompt);
  } catch (e) {
    // No model can describe it; its words are still worth having.
    const text = await readText(uri).catch(() => "");
    if (text) return { text, source: "phone" as const };
    throw e;
  }
}

// Text from a timetable photo, written as one line per class.
export async function readTimetablePhoto(uri: string): Promise<string> {
  const printed = await readText(uri).catch(() => "");
  if (parseTimetable(printed).length) return printed;
  const r = await readImage(
    uri,
    "This is a university timetable. Write one line per class in this form: CODE | type | days | start-end | place. Days are three-letter names joined by commas; times are 24-hour HH:MM.",
  );
  return r.text;
}

// Rules first; the model rewrites text the rules could not read.
export async function readTimetable(text: string): Promise<{ events: DraftEvent[]; source: "rules" | "phone" | "online" }> {
  const byRules = parseTimetable(text);
  if (byRules.length) return { events: byRules, source: "rules" };
  for await (const a of studyAnswers(timetableMessages(text), { maxTokens: 1200, temperature: 0.1 })) {
    const events = parseTimetable(strip(a.text));
    if (events.length) return { events, source: a.source };
  }
  return { events: [], source: "rules" };
}

// The fixed crisis reply when the student's last words call for it. Only their
// own words are checked: course files may discuss these subjects.
const lastSaid = (turns: { role: string; text: string }[]) => {
  const last = turns[turns.length - 1];
  return last?.role === "student" ? crisisReply(last.text) : null;
};

export interface TutorTurn {
  role: "tutor" | "student";
  text: string;
}

// The spoken walk-through of a note: one idea at a time, then a check
// question; the student can interrupt with their own question by voice.
export async function tutorReply(input: { course: string; title: string; note: string; turns: TutorTurn[] }): Promise<{ text: string; source: "phone" | "online" }> {
  const crisis = lastSaid(input.turns);
  if (crisis) return { text: crisis, source: "phone" };
  await needModel();
  const messages = [
    {
      role: "system" as const,
      content:
        `You are a friendly tutor talking a student through their ${input.course} note "${input.title}". You speak, so use short plain sentences with no Markdown, lists or symbols; say equations in words. ` +
        "Explain one idea at a time in at most five sentences, then ask one short question to check understanding. If the student asks something, answer it first. Use only the note and common knowledge of the subject.\n\nThe note:\n" +
        input.note.slice(0, 5000),
    },
    ...(input.turns.length === 0
      ? [{ role: "user" as const, content: "Please walk me through this note from the start." }]
      : input.turns.slice(-10).map((t) => ({ role: t.role === "tutor" ? ("assistant" as const) : ("user" as const), content: t.text }))),
  ];
  for await (const a of studyAnswers(messages, { maxTokens: 400, temperature: 0.5 })) {
    const text = strip(a.text).replace(/[*#`_]/g, "");
    if (text.length > 10) return { text, source: a.source };
  }
  throw new Error(tx("The model gave no usable reply. Try again, or listen to the note read aloud instead."));
}

// Help with an assignment: the student does the work, one step at a time.
export async function assignmentReply(input: { question: string; turns: TutorTurn[] }): Promise<{ text: string; source: "phone" | "online" }> {
  const crisis = lastSaid(input.turns) ?? crisisReply(input.question);
  if (crisis) return { text: crisis, source: "phone" };
  await needModel();
  const messages = [
    {
      role: "system" as const,
      content:
        "You are a friendly tutor helping a student work through an assignment question. Guide them; do not hand over the whole answer. " +
        "In each reply give only the next small step in at most four short sentences, then ask the student to do that step and tell you the result. " +
        "When they reply, say whether it is right and why, then give the next step. If they are stuck, give a hint first; if still stuck, show that one step worked out. " +
        `When all steps are done, say so and sum up the method in one line. No lists or headings. ${MATH_RULE}\n\nThe question:\n${input.question.slice(0, 4000)}`,
    },
    { role: "user" as const, content: "Help me with this question. What is the first small step?" },
    ...input.turns.slice(input.turns.length > 9 ? -9 : 0).map((t) => ({ role: t.role === "tutor" ? ("assistant" as const) : ("user" as const), content: t.text })),
  ];
  for await (const a of studyAnswers(messages, { maxTokens: 400, temperature: 0.3 })) {
    const text = strip(a.text);
    if (text.length > 10) return { text, source: a.source };
  }
  throw new Error(tx("The model gave no usable answer. Try again, or try a larger model."));
}

// A question from a photo: printed text first, then a picture model.
export async function readQuestionPhoto(uri: string): Promise<string> {
  const printed = await readText(uri).catch(() => "");
  if (printed.trim().length > 15) return printed;
  return (await readImage(uri, `Copy the assignment question in this picture exactly, word for word. Do not solve it. ${MATH_RULE}`)).text;
}

// Flashcards from a note, in the same Q/A form as practice questions.
export async function generateCards(input: { course: string; notes: string; count?: number }): Promise<{ front: string; back: string }[]> {
  await needModel();
  const n = input.count ?? 8;
  const messages = [
    {
      role: "system" as const,
      content: `You make flashcards for a university student from their notes. Write ${n} cards. Each front is a short cue or question; each back is the fact in one or two lines. Use this exact form:\nQ: front\nA: back\n${MATH_RULE}`,
    },
    { role: "user" as const, content: `Course: ${input.course}\nNotes:\n${input.notes.slice(0, 5000)}` },
  ];
  for await (const a of studyAnswers(messages, { maxTokens: 1200, temperature: 0.4 })) {
    const cards = parseQuestions(a.text).filter((q) => q.solution).map((q) => ({ front: q.question.slice(0, 300), back: q.solution!.slice(0, 600) }));
    if (cards.length) return cards.slice(0, n);
  }
  throw new Error(tx("The model's answer could not be read as cards. Try again, or try a larger model."));
}

// A vivid, odd picture that ties the front of a card to its back, for the
// memory palace. Null when no model is available.
export async function suggestPicture(front: string, back: string, place: string | null): Promise<string | null> {
  const messages = [
    {
      role: "system" as const,
      content: "You help students remember with the memory palace method. Reply with one vivid, funny or strange picture, in one sentence, that links the cue to the answer" + (place ? " and happens at the given place." : "."),
    },
    { role: "user" as const, content: `Cue: ${front}\nAnswer: ${back}${place ? `\nPlace: ${place}` : ""}` },
  ];
  for await (const a of studyAnswers(messages, { maxTokens: 80, temperature: 0.9 })) {
    const t = strip(a.text).split("\n")[0].trim();
    if (t.length > 10) return t.slice(0, 300);
  }
  return null;
}

// --- Course chat ---

export interface ChatSource {
  text: string;
  label: string; // "Lecture 3.pptx, slide 12"
}

// Fits a 4,096-token context: ~1,500 characters of course summary, up to four
// passages of at most 1,800 characters, and the last six turns, leaving room
// for a 500-token answer. Passages are trimmed before turns are dropped.
export const CHAT_BUDGET_CHARS = 11000;

export function courseChatMessages(input: {
  course: string;
  summary: string | null;
  sources: ChatSource[];
  turns: { role: "student" | "tutor"; text: string }[];
}): { role: "system" | "user" | "assistant"; content: string }[] {
  const sources = input.sources.slice(0, 4).map((s, i) => `[${i + 1}] ${s.label}\n${s.text.slice(0, 1800)}`);
  const system = () =>
    `You are a patient tutor for the university course ${input.course}. Answer the student's question in plain, short paragraphs. ${MATH_RULE}\n` +
    (sources.length
      ? "Use the numbered sources from the student's own course files and notes. After each fact you take from a source, write its number in brackets, like [2]. " +
        "If the sources do not cover the question, say so in one sentence, then answer from general knowledge of the subject and say that you did.\n"
      : "No course file matched this question. Answer from general knowledge of the subject and say so.\n") +
    (input.summary ? `\nCourse summary:\n${input.summary.slice(0, 1500)}\n` : "") +
    (sources.length ? `\nSources:\n${sources.join("\n\n")}` : "");
  let turns = input.turns.slice(-6).map((t) => ({ role: t.role === "tutor" ? ("assistant" as const) : ("user" as const), content: t.text.slice(0, 1200) }));
  const size = () => system().length + turns.reduce((n, t) => n + t.content.length, 0);
  while (size() > CHAT_BUDGET_CHARS && sources.length > 1) sources.pop();
  while (size() > CHAT_BUDGET_CHARS && turns.length > 1) turns = turns.slice(1);
  return [{ role: "system", content: system() }, ...turns];
}

// Source numbers the answer used, e.g. "[2]" and "[1, 3]", as indexes, in order.
export function citedIndexes(text: string, count: number): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)) {
    for (const n of m[1].split(",").map((x) => Number(x.trim()))) if (n >= 1 && n <= count) out.add(n - 1);
  }
  return [...out];
}

export async function courseChat(input: Parameters<typeof courseChatMessages>[0]): Promise<{ text: string; cited: number[]; source: "phone" | "online" }> {
  const crisis = lastSaid(input.turns);
  if (crisis) return { text: crisis, cited: [], source: "phone" };
  await needModel();
  for await (const a of studyAnswers(courseChatMessages(input), { maxTokens: 500, temperature: 0.4 })) {
    const text = strip(a.text);
    if (text.length > 5) return { text, cited: citedIndexes(text, Math.min(4, input.sources.length)), source: a.source };
  }
  throw new Error(tx("The model gave no usable reply. Try again, or try a larger model."));
}

// --- Quizzes ---

export interface QuizQuestion {
  question: string;
  choices: string[] | null; // multiple choice, A first; null for short answer
  answer: string; // the right letter for MCQ, or the model answer
  why: string | null;
  source: number | null; // index into the passages the quiz was made from
}

// Blocks like:
//   Q: … / A) … B) … C) … D) … / Answer: B / Why: … / Source: [2]
// A short-answer question has no lettered choices. Questions whose answer
// letter has no choice, or with repeated choices, are dropped.
export function parseQuiz(text: string, sourceCount = 0): QuizQuestion[] {
  const out: QuizQuestion[] = [];
  const blocks = strip(text).split(/\n(?=\s*(?:\d+[.)]\s*)?(?:\*\*)?Q(?:uestion)?\s*\d*\s*[:.])/i);
  for (const raw of blocks) {
    const b = raw.replace(/\*\*/g, "");
    const q = b.match(/^\s*(?:\d+[.)]\s*)?Q(?:uestion)?\s*\d*\s*[:.]\s*([\s\S]*?)(?=\n\s*(?:[A-F][).:]\s|Answer\s*:|Why\s*:|Source\s*:)|$)/i);
    if (!q || q[1].trim().length < 8) continue;
    const choices = [...b.matchAll(/^\s*([A-F])[).:]\s+(.+)$/gm)].map((m) => m[2].trim());
    const answer = b.match(/^\s*(?:Correct\s+)?Answer\s*:\s*(.+)$/im)?.[1].trim() ?? "";
    const why = b.match(/^\s*(?:Why|Explanation)\s*:\s*([\s\S]+?)(?=\n\s*Source\s*:|$)/im)?.[1].trim() || null;
    const src = Number(b.match(/^\s*Source\s*:\s*\[?(\d+)\]?/im)?.[1]);
    const source = src >= 1 && src <= sourceCount ? src - 1 : null;
    if (choices.length >= 2) {
      const letter = answer.match(/^\(?([A-F])\b/i)?.[1].toUpperCase();
      const index = letter ? letter.charCodeAt(0) - 65 : -1;
      if (index < 0 || index >= choices.length) continue;
      if (new Set(choices.map((c) => c.toLowerCase())).size !== choices.length) continue;
      out.push({ question: q[1].trim().slice(0, 1000), choices, answer: letter!, why, source });
    } else if (answer) {
      out.push({ question: q[1].trim().slice(0, 1000), choices: null, answer: answer.slice(0, 1500), why, source });
    }
  }
  return out;
}

export async function generateQuiz(input: {
  course: string;
  passages: ChatSource[];
  count: number;
  kinds: "mcq" | "short" | "mixed";
}): Promise<QuizQuestion[]> {
  await needModel();
  const form =
    input.kinds === "short"
      ? "Q: question\nAnswer: model answer\nWhy: one-line reason\nSource: [n]"
      : "Q: question\nA) choice\nB) choice\nC) choice\nD) choice\nAnswer: the right letter\nWhy: one-line reason\nSource: [n]";
  const mix = input.kinds === "mixed" ? " Make about two thirds multiple choice with four choices; for the rest leave out the choices and give a model answer." : "";
  const passages = input.passages.slice(0, 4).map((p, i) => `[${i + 1}] ${p.label}\n${p.text.slice(0, 1800)}`).join("\n\n");
  const messages = [
    {
      role: "system" as const,
      content:
        `You write exam practice questions for the university course ${input.course}, only from the numbered passages. ` +
        `Write ${input.count} questions. Exactly one choice is right; the wrong ones are believable.${mix} Use this exact form for each question, with a blank line between questions:\n${form}\n${MATH_RULE}`,
    },
    { role: "user" as const, content: passages },
  ];
  let best: QuizQuestion[] = [];
  try {
    for await (const a of studyAnswers(messages, { maxTokens: 1800, temperature: 0.5 })) {
      const qs = parseQuiz(a.text, Math.min(4, input.passages.length));
      if (qs.length > best.length) best = qs;
      if (best.length * 2 >= input.count) break;
    }
  } catch (e) {
    if (!best.length) throw e; // a few questions are better than none
  }
  if (!best.length) throw new Error(tx("The model's answer could not be read as quiz questions. Try again, or try a larger model."));
  return best.slice(0, input.count);
}
