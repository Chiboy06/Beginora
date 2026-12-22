// A spoken journal entry, tidied: filler words out, a short title, the mood the
// words suggest and what seemed to help. The mood comes from words, never from
// the sound of the voice, and the user always confirms it.

import { crisisReply } from "../ai/decomposer";
import { answers } from "./weekly-ai";
import { HELPED_TAGS, moodFor } from "./moods";

const FILLERS = /(^|[\s,])(?:u+m+|u+h+|e+r+m*|ehm+|mmm+)(?=[\s,.!?]|$),?/gi;

export function tidy(said: string): string {
  const clean = said.replace(FILLERS, "$1").replace(/\s+([,.!?])/g, "$1").replace(/\s{2,}/g, " ").replace(/^[\s,]+/, "").trim();
  if (!clean) return "";
  const text = clean.charAt(0).toUpperCase() + clean.slice(1);
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}

const WORDS: Record<string, RegExp> = {
  great: /\b(amazing|wonderful|fantastic|brilliant|excellent|so happy|best day|thrilled|loved|fantastic[oa]|bellissim[oa]|meraviglios[oa]|felicissim[oa]|benissimo)\b/gi,
  good: /\b(good|happy|nice|glad|proud|fun|enjoyed|better|finished|finally|not (?:as|so|that) bad|went well|felice|bello|bella|content[oa]|orgoglios[oa]|bene|finalmente|meglio)\b/gi,
  calm: /\b(calm|peaceful|relaxed|quiet|rested|calm[oa]|tranquill[oa]|rilassat[oa]|seren[oa])\b/gi,
  tired: /\b(tired|exhausted|sleepy|drained|worn out|no energy|long day|stanc[oa]|stanchissim[oa]|esaust[oa]|sfinit[oa]|assonnat[oa])\b/gi,
  stressed: /\b(stress(?:ed|ful)?|anxious|worried|overwhelmed|panic\w*|pressure|nervous|too much|stressat[oa]|ansios[oa]|preoccupat[oa]|sopraffatt[oa]|nervos[oa]|ansia)\b/gi,
  sad: /\b(sad|cried|crying|lonely|miss(?:ed)? (?:him|her|them|home)|down|upset|hurt|triste|pianto|sol[oa]|giù)\b/gi,
  frustrated: /\b(frustrat\w+|angry|annoyed|fed up|furious|irritat\w+|stuck|lost|arrabbiat[oa]|bloccat[oa]|pers[oa])\b/gi,
};
const NOT = /\b(?:not|isn't|wasn't|didn't|don't|never|no longer|non|mai)\s+(?:\w+\s+)?$/i;

// The mood its words point to most; "okay" when they point nowhere.
export function moodFromWords(text: string): string {
  let best = "okay";
  let top = 0;
  for (const [mood, re] of Object.entries(WORDS)) {
    let n = 0;
    for (const m of text.matchAll(re)) if (/^not\b/i.test(m[0]) || !NOT.test(text.slice(0, m.index))) n += 1;
    // On a tie the later, harder feeling is not hidden behind a cheerful word.
    if (n > 0 && n >= top) {
      best = mood;
      top = n;
    }
  }
  return best;
}

const HELPED: Record<string, RegExp> = {
  Sleep: /\b(slept well|nap|dormit[oa] bene|sonnellino)\b/i,
  Exercise: /\b(gym|run|ran|walk(ed)?|exercise|football|swim|palestra|cors[oa]|camminat[oa]|allenament\w*)\b/i,
  Music: /\b(music|song|playlist|musica|canzone)\b/i,
  Friends: /\b(friends?|amic[oiahe]+)\b/i,
  Family: /\b(family|mum|mom|dad|sister|brother|famiglia|mamma|papà|sorella|fratello)\b/i,
  Outside: /\b(outside|park|sun(shine)?|fresh air|fuori|parco|aria aperta)\b/i,
  Food: /\b(cook(ed)?|dinner|lunch|breakfast|cucinat[oa]|cena|pranzo|colazione)\b/i,
  "Quiet time": /\b(quiet|read a book|alone time|silenzio)\b/i,
  "Got started": /\b(started|began|got going|iniziat[oa]|cominciat[oa])\b/i,
  "Finished something": /\b(finished|completed|handed in|submitted|finit[oa]|completat[oa]|consegnat[oa])\b/i,
};

export const helpedFromWords = (text: string): string[] => HELPED_TAGS.filter((t) => HELPED[t]?.test(text)).slice(0, 4);

export function titleFromWords(text: string): string {
  const first = text.split(/[.!?,;]/)[0].trim();
  const words = first.split(/\s+/);
  return words.length > 7 ? `${words.slice(0, 6).join(" ")}…` : first;
}

export interface Reading {
  title: string;
  mood: string;
  helped: string[];
  // A fixed, human-reviewed message, shown instead of any suggestion.
  support: string | null;
}

export const readWithRules = (text: string): Reading => ({
  title: titleFromWords(text),
  mood: moodFromWords(text),
  helped: helpedFromWords(text),
  support: crisisReply(text),
});

// A model may offer a better title and mood. The words themselves are never
// rewritten, and crisis wording never reaches a model.
export async function readEntry(text: string): Promise<Reading> {
  const rules = readWithRules(text);
  if (rules.support || text.length < 40) return rules;
  const messages = [
    { role: "system" as const, content: "Read a private journal entry. Reply with exactly two lines, in the language of the entry:\nTITLE: 2 to 6 words from the entry\nMOOD: one of great, good, calm, okay, tired, stressed, sad, frustrated" },
    { role: "user" as const, content: text.slice(0, 1500) },
  ];
  for await (const a of answers(messages, { maxTokens: 60, temperature: 0.1 }, { allowTiny: true })) {
    const title = /TITLE:\s*(.+)/i.exec(a.text)?.[1]?.replace(/["*]/g, "").trim();
    const mood = /MOOD:\s*\**\s*([a-z]+)/i.exec(a.text)?.[1]?.toLowerCase();
    if (title && title.length <= 60 && mood && moodFor(mood)) return { ...rules, title, mood };
  }
  return rules;
}
