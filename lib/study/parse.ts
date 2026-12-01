// Reads a timetable, a course list or a course outline from words: spoken,
// typed, or text taken from a PDF or a photo. Rules first; when they find
// nothing, the model rewrites the text into the "CODE | type | days | times |
// place" lines below and these same rules read them. Every result goes to a
// review screen before it is saved.

import { DEFAULT_ALERTS, type BlockKind, type Category, type DayTypeBlock, type Rule } from "./types";
import { pad } from "./recurrence";

export interface DraftEvent {
  code: string | null;
  title: string;
  category: Category;
  rules: Rule[];
  location: string | null;
  mode: "in_person" | "online";
  alerts: number[];
}

export interface DraftCourse {
  code: string;
  title: string;
  credits: number | null;
}

const CODE = /\b([A-Z]{2,4})\s?-?(\d{3}[A-Z]?)\b/;
const CODE_G = new RegExp(CODE.source, "g");
const DAY = /\b(mon(?:day)?s?|tue(?:s(?:day)?)?s?|wed(?:nesday)?s?|thu(?:r(?:s(?:day)?)?)?s?|fri(?:day)?s?|sat(?:urday)?s?|sun(?:day)?s?)\b/gi;
const DAY_INDEX: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const AMPM = "(a\\.?\\s?m\\.?|p\\.?\\s?m\\.?)";
const RANGE = new RegExp(`\\b(\\d{1,2})(?:[:.](\\d{2}))?\\s*${AMPM}?\\s*(?:-|–|to|till|until)\\s*(\\d{1,2})(?:[:.](\\d{2}))?\\s*${AMPM}?`, "i");
const SINGLE = new RegExp(`\\b(?:at|by|from)\\s+(\\d{1,2})(?:[:.](\\d{2}))?\\s*${AMPM}?|\\b(\\d{1,2})(?:[:.](\\d{2}))?\\s*${AMPM}(?=\\W|$)`, "i");

export function normaliseCode(raw: string): string | null {
  const m = raw.toUpperCase().match(CODE);
  return m ? `${m[1]}${m[2]}` : null;
}

function days(text: string): number[] {
  if (/\b(daily|every\s*day)\b/i.test(text)) return [0, 1, 2, 3, 4, 5, 6];
  const set = new Set<number>();
  if (/\bweekdays?\b/i.test(text)) [1, 2, 3, 4, 5].forEach((d) => set.add(d));
  if (/\bweekends?\b/i.test(text)) [0, 6].forEach((d) => set.add(d));
  for (const m of text.matchAll(DAY)) set.add(DAY_INDEX[m[1].slice(0, 3).toLowerCase()]);
  return [...set].sort();
}

const isPm = (ap?: string) => (ap ? /p/i.test(ap) : undefined);

// 24-hour hour from "2", "2pm", "12am". Without am/pm, 1 to 6 is afternoon:
// classes rarely start at 3 in the morning.
function hour24(h: number, pm: boolean | undefined): number {
  if (pm === true) return h % 12 + 12;
  if (pm === false) return h % 12;
  return h >= 1 && h <= 6 ? h + 12 : h;
}

const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;

// "8:30 to 11", "2-4pm", "14:00-16:00", "at 10 for 2 hours".
export function timeRange(text: string): { start: string; end: string } | null {
  const r = text.match(RANGE);
  if (r) {
    const endPm = isPm(r[6]);
    // "2-4pm" is 2pm; "11-1pm" is 11am to 1pm.
    let startPm = isPm(r[3]);
    if (startPm === undefined && endPm !== undefined) {
      startPm = hour24(Number(r[1]), endPm) < hour24(Number(r[4]), endPm) ? endPm : !endPm;
    }
    const s = hour24(Number(r[1]), startPm) * 60 + Number(r[2] ?? 0);
    let e = hour24(Number(r[4]), endPm) * 60 + Number(r[5] ?? 0);
    if (e <= s && endPm === undefined && e + 720 > s) e += 720;
    if (s >= 24 * 60 || e > 24 * 60 + 59) return null;
    return { start: hhmm(s), end: hhmm(e) };
  }
  const one = text.match(SINGLE);
  if (!one) return null;
  const h = Number(one[1] ?? one[4]);
  const mins = Number(one[2] ?? one[5] ?? 0);
  if (h > 23 || mins > 59) return null;
  const s = hour24(h, isPm(one[3] ?? one[6])) * 60 + mins;
  const dur = text.match(/\bfor\s+(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?)\b/i);
  const len = dur ? Math.round(Number(dur[1]) * (/^m/i.test(dur[2]) ? 1 : 60)) : 60;
  return { start: hhmm(s), end: hhmm(Math.min(s + len, 23 * 60 + 59)) };
}

function category(text: string, hasCode: boolean): Category {
  if (/\b(lab|labs|practical)\b/i.test(text)) return "lab";
  if (/\b(tutorial|tut|seminar)\b/i.test(text)) return "tutorial";
  if (/\b(exam|test|quiz|midterm|mid-semester)\b/i.test(text)) return "exam";
  if (/\b(lecture|class|lectures|classes)\b/i.test(text)) return "lecture";
  if (/\b(study|revise|revision|read)\b/i.test(text)) return "study";
  return hasCode ? "lecture" : "other";
}

// "remind me 30 and 10 minutes before", "an hour before".
export function alertsIn(text: string): number[] | null {
  const m = text.match(/((?:\d+|an?)\s*(?:min(?:ute)?s?|hours?|hrs?)?(?:\s*(?:,|and|&)\s*(?:\d+|an?)\s*(?:min(?:ute)?s?|hours?|hrs?)?)*)\s*(?:before|early|ahead)\b/i);
  if (!m) return null;
  const parts = [...m[1].matchAll(/\b(\d+|an?)\b\s*(min|hour|hr)?/gi)];
  const out: number[] = [];
  let unit = "min";
  for (let i = parts.length - 1; i >= 0; i--) {
    if (parts[i][2]) unit = parts[i][2].toLowerCase();
    const n = /^an?$/i.test(parts[i][1]) ? 1 : Number(parts[i][1]);
    out.unshift(unit === "min" ? n : n * 60);
  }
  return out.filter((n) => n > 0 && n <= 7 * 1440);
}

const NOT_PLACE = /^(the|a|my|morning|afternoon|evening|night|noon|home|least|most)\b/i;

function place(text: string): string | null {
  const m = text.match(/\b(?:in|at|venue:?|room|hall)\s+([A-Za-z][\w-]*(?:\s+[A-Z0-9][\w-]*)?)/);
  if (!m || NOT_PLACE.test(m[1])) return null;
  return m[1].trim();
}

// "CSC201 | lecture | Mon,Thu | 08:30-11:00 | LT2": the form the model writes.
function fromPipes(line: string): DraftEvent | null {
  const f = line.split("|").map((s) => s.trim());
  if (f.length < 4) return null;
  const code = normaliseCode(f[0]);
  const t = timeRange(f[3].replace(/^(\d)/, "at $1"));
  const d = days(f[2]);
  if (!t || !d.length) return null;
  const cat = category(f[1], !!code);
  return {
    code,
    title: code ? `${code} ${f[1].toLowerCase()}`.trim() : f[0],
    category: cat,
    rules: [{ days: d, ...t }],
    location: f[4] || null,
    mode: /online|zoom|meet|teams/i.test(f[4] ?? "") ? "online" : "in_person",
    alerts: DEFAULT_ALERTS[cat],
  };
}

function fromWords(piece: string): DraftEvent | null {
  const code = normaliseCode(piece);
  // Course codes and alert phrases must not be read as times.
  const alerts = alertsIn(piece);
  const clean = piece.replace(CODE_G, " ").replace(/remind me[^.]*?(before|early|ahead)\b/i, " ");
  const t = timeRange(clean);
  const d = days(clean);
  if (!t || !d.length) return null;
  const cat = category(clean, !!code);
  const online = /\b(online|zoom|google meet|teams|virtual)\b/i.test(clean);
  let title = code ? `${code} ${cat === "lab" ? "lab" : cat === "tutorial" ? "tutorial" : cat}` : clean
    .replace(RANGE, " ").replace(SINGLE, " ").replace(DAY, " ")
    .replace(/\b(every|on|and|from|to|in|at|weekdays?|weekends?|daily|remind me)\b/gi, " ")
    .replace(/[^\w\s'-]/g, " ").replace(/\s+/g, " ").trim();
  if (!title) title = "Study block";
  return {
    code,
    title: title.slice(0, 80).replace(/^[a-z]/, (c) => c.toUpperCase()),
    category: cat,
    rules: [{ days: d, ...t }],
    location: online ? "Online" : place(clean),
    mode: online ? "online" : "in_person",
    alerts: alerts ?? DEFAULT_ALERTS[cat],
  };
}

// Pieces: lines, sentences, and a new piece wherever another course code starts.
function pieces(text: string): string[] {
  return text
    .split(/\n|;|\.\s+(?=[A-Z])/)
    .flatMap((p) => p.split(/,\s*(?=[A-Z]{2,4}\s?-?\d{3})/))
    .map((p) => p.trim())
    .filter((p) => p.length > 2);
}

export function parseTimetable(text: string): DraftEvent[] {
  const out: DraftEvent[] = [];
  for (const p of pieces(text)) {
    const ev = p.includes("|") ? fromPipes(p) : fromWords(p);
    if (!ev) continue;
    // The same course and type on other days becomes another rule of one event.
    const same = out.find((o) => o.code && o.code === ev.code && o.category === ev.category);
    if (same) {
      same.rules.push(...ev.rules);
      same.location ??= ev.location;
    } else out.push(ev);
  }
  return out;
}

// "CSC201 Data Structures 3 units", "MTH 101 - Calculus I (4 credits)".
export function parseCourses(text: string): DraftCourse[] {
  const seen = new Set<string>();
  const out: DraftCourse[] = [];
  for (const line of text.split(/\n|;|,\s*(?=[A-Z]{2,4}\s?-?\d{3})/)) {
    const m = line.match(CODE);
    if (!m) continue;
    const code = `${m[1].toUpperCase()}${m[2].toUpperCase()}`;
    if (seen.has(code)) continue;
    seen.add(code);
    const credits = line.match(/(\d+(?:\.\d)?)\s*(?:units?|credits?|cu|credit units?)\b/i);
    const title = line
      .slice((m.index ?? 0) + m[0].length)
      .replace(/\(?\s*\d+(?:\.\d)?\s*(?:units?|credits?|cu|credit units?)\s*\)?/i, " ")
      .replace(/^[\s:–-]+|[\s,.;:–-]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    out.push({ code, title: title.slice(0, 100), credits: credits ? Number(credits[1]) : null });
  }
  return out;
}

// A course outline into a topic list: one per line or bullet, or comma separated.
export function parseTopics(text: string): string[] {
  const lines = text.split(/\n|;/).map((l) => l.trim()).filter(Boolean);
  const raw = lines.length === 1 && lines[0].includes(",") ? lines[0].split(",") : lines;
  return [...new Set(
    raw
      .map((t) => t.replace(/^\s*(?:[-*•]|\d+[.)]|week\s*\d+\s*[:.-]|topic\s*\d*\s*[:.-])\s*/i, "").trim())
      .filter((t) => t.length > 1 && t.length <= 120),
  )].slice(0, 60);
}

// The model's job when the rules find nothing (a messy PDF grid or photo text).
export function timetableMessages(text: string) {
  return [
    {
      role: "system" as const,
      content:
        "You turn university timetables into lines. Write one line per class and nothing else, in this exact form:\nCODE | type | days | start-end | place\nType is lecture, lab or tutorial. Days are three-letter names joined by commas. Times are 24-hour HH:MM.\nExample:\nCSC201 | lecture | Mon,Thu | 08:30-11:00 | LT2",
    },
    { role: "user" as const, content: text.slice(0, 6000) },
  ];
}

// Day-type blocks as editable lines: "09:00-11:00 study Label".
const LINE = /^\s*(\d{1,2})[:.](\d{2})\s*[-–]\s*(\d{1,2})[:.](\d{2})\s+(study|review|mock|errors|weekly|free)\b\s*(.*)$/i;
const p2 = (s: string) => s.padStart(2, "0");

export const blocksToText = (b: DayTypeBlock[]) => b.map((x) => `${x.start}-${x.end} ${x.kind}${x.label ? ` ${x.label}` : ""}`).join("\n");

export function textToBlocks(t: string): DayTypeBlock[] | null {
  const out: DayTypeBlock[] = [];
  for (const line of t.split("\n").filter((l) => l.trim())) {
    const m = line.match(LINE);
    if (!m || Number(m[1]) > 23 || Number(m[3]) > 23) return null;
    out.push({ start: `${p2(m[1])}:${m[2]}`, end: `${p2(m[3])}:${m[4]}`, kind: m[5].toLowerCase() as BlockKind, ...(m[6].trim() ? { label: m[6].trim() } : {}) });
  }
  return out.sort((a, b) => (a.start < b.start ? -1 : 1));
}

