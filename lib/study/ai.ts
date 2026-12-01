// Study mode's model work, local first (phone model, then online): practice
// questions from notes, a suggested mark, reading diagrams, and tidying a
// timetable the rules could not read. Every answer is checked before use.

import { answers } from "../planner/weekly-ai";
import { readImage } from "../llm/vision-engine";
import { parseTimetable, timetableMessages, type DraftEvent } from "./parse";
import type { Mark } from "./types";

const strip = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/g, "").trim();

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
  const n = input.count ?? 5;
  const messages = [
    {
      role: "system" as const,
      content: `You write exam practice questions for a university student. Use only the notes given. Write ${n} questions, each with a short worked answer, in this exact form:\nQ: question\nA: worked answer\nKeep maths in LaTeX between $ signs.`,
    },
    {
      role: "user" as const,
      content: `Course: ${input.course}${input.topic ? `\nTopic: ${input.topic}` : ""}\nNotes:\n${input.notes.slice(0, 5000)}`,
    },
  ];
  for await (const a of answers(messages, { maxTokens: 1500, temperature: 0.4 })) {
    const qs = parseQuestions(a.text);
    if (qs.length) return qs.slice(0, n);
  }
  throw new Error("No model gave usable questions. Load a phone model of 1.7B or more, or turn on an online model.");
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
  for await (const a of answers(messages, { maxTokens: 120, temperature: 0.1 })) {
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
  return readImage(uri, prompt);
}

// Text from a timetable photo, written as one line per class.
export async function readTimetablePhoto(uri: string): Promise<string> {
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
  for await (const a of answers(timetableMessages(text), { maxTokens: 1200, temperature: 0.1 })) {
    const events = parseTimetable(strip(a.text));
    if (events.length) return { events, source: a.source };
  }
  return { events: [], source: "rules" };
}

export interface TutorTurn {
  role: "tutor" | "student";
  text: string;
}

// The spoken walk-through of a note: one idea at a time, then a check
// question; the student can interrupt with their own question by voice.
export async function tutorReply(input: { course: string; title: string; note: string; turns: TutorTurn[] }): Promise<{ text: string; source: "phone" | "online" }> {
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
  for await (const a of answers(messages, { maxTokens: 400, temperature: 0.5 })) {
    const text = strip(a.text).replace(/[*#`_]/g, "");
    if (text.length > 10) return { text, source: a.source };
  }
  throw new Error("The walk-through needs a phone model of 1.7B or more, or an online model. You can still listen to the note read aloud.");
}

// Flashcards from a note, in the same Q/A form as practice questions.
export async function generateCards(input: { course: string; notes: string; count?: number }): Promise<{ front: string; back: string }[]> {
  const n = input.count ?? 8;
  const messages = [
    {
      role: "system" as const,
      content: `You make flashcards for a university student from their notes. Write ${n} cards. Each front is a short cue or question; each back is the fact in one or two lines. Use this exact form:\nQ: front\nA: back`,
    },
    { role: "user" as const, content: `Course: ${input.course}\nNotes:\n${input.notes.slice(0, 5000)}` },
  ];
  for await (const a of answers(messages, { maxTokens: 1200, temperature: 0.4 })) {
    const cards = parseQuestions(a.text).filter((q) => q.solution).map((q) => ({ front: q.question.slice(0, 300), back: q.solution!.slice(0, 600) }));
    if (cards.length) return cards.slice(0, n);
  }
  throw new Error("No model gave usable cards. Load a phone model of 1.7B or more, or turn on an online model.");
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
  for await (const a of answers(messages, { maxTokens: 80, temperature: 0.9 })) {
    const t = strip(a.text).split("\n")[0].trim();
    if (t.length > 10) return t.slice(0, 300);
  }
  return null;
}
