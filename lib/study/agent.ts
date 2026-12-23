// The Study agent: "make 5 cards from my electromagnetics file", "quiz me on
// waveguides", "explain this page", "what should I study now", "help me with
// this assignment". Read in code, not by a model, so it is instant and works
// with any model; the Study screens it opens then do the work.

import { NOTE_MIME } from "../documents/document-manager";
import { isReady } from "../documents/importer";
import { getDocumentChunks, getDocuments } from "../storage/database";
import { tr } from "../ui/tr";
import { getCards, getCourses, getErrors, getPractice } from "./db";
import { pickFocus } from "./score";
import type { Course } from "./types";

export type StudyAsk =
  | { kind: "cards" | "quiz"; count: number; topic: string | null; tail: string; file: boolean }
  | { kind: "explain"; topic: string; tail: string; file: boolean; named: boolean; page: number | "this" | null }
  | { kind: "now" }
  | { kind: "assignment"; text: string };

export interface StudyTurn {
  reply: string;
  open?: string;
}

const LEAD = "^(?:(?:please|ok(?:ay)?|now|hey|can you|could you|i want you to|let'?s|per favore|puoi)[,\\s]+)*";
const MAKE = "(?:make|create|write|generate|prepare|build|give)(?:\\s+me)?|fammi|crea(?:mi)?|prepara(?:mi)?|genera";
const CARDS = new RegExp(`${LEAD}(?:${MAKE})\\b.*\\b(?:flash\\s?cards?|cards|schede)\\b`, "i");
const QUIZ = new RegExp(`${LEAD}(?:(?:quiz|test)\\s+me\\b|interrogami\\b|(?:${MAKE}|start|take)\\b.*\\b(?:quiz|practice questions)\\b)`, "i");
const EXPLAIN = new RegExp(`${LEAD}(?:explain|spiega(?:mi)?)\\s+(?:to me\\s+|me\\s+)?(.+)$`, "i");
const NOW = /\b(?:what (?:should|do|can|must) i (?:study|revise|review|learn)|(?:cosa|che cosa) (?:devo|dovrei|posso) (?:studiare|ripassare))(?: (?:now|next|today|tonight|first|adesso|ora|oggi|stasera|per primo))?$/i;
// "help me start my assignment" is about starting: Talk already breaks that down.
const ASSIGNMENT = new RegExp(
  `${LEAD}(?:(?:help|guide|walk|aiutami|guidami)\\b(?!.*\\b(?:start|begin|finish|plan|iniziare|cominciare|finire)\\b.*\\b(?:assignment|homework|coursework|compit[oi]))[^:.?]*?\\b(?:assignment|homework|coursework|problem set|compit[oi])\\b|(?:help me )?solve (?:this|the) (?:question|problem)\\b)[\\s:.,-]*([\\s\\S]*)$`,
  "i",
);

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, cinque: 5, dieci: 10, quindici: 15, venti: 20 };
const COUNT = new RegExp(`\\b(\\d{1,3}|${Object.keys(NUMBERS).join("|")})\\s+(?:[a-z]+\\s+)?(?:flash\\s?cards?|cards|questions?|schede|domande)\\b`, "i");
function countIn(said: string, usual: number): number {
  const m = COUNT.exec(said);
  const n = m ? Number(m[1]) || NUMBERS[m[1].toLowerCase()] : 0;
  return n ? Math.min(20, n) : usual;
}

const FILE = /\b(files?|pdfs?|slides?|documents?|handouts?|notes?|dispens[ae]|document[oi])\b/i;
const SOURCE = /\s+(?:(?:from|using|dal|dai|dalle|da)\s+|(?:in|for|of|del|nel|di)\s+(?=my\b|the\b|mio\b|[a-z]{2,4}\s?-?\d{3}))/i;

export function parseStudy(text: string): StudyAsk | null {
  const said = text.trim().replace(/[.!?]+$/, "");
  if (NOW.test(said)) return { kind: "now" };
  const homework = ASSIGNMENT.exec(said);
  if (homework) return { kind: "assignment", text: homework[1].trim() };

  const kind = CARDS.test(said) ? "cards" : QUIZ.test(said) ? "quiz" : null;
  if (kind) {
    const start = /\b(on|about|su|sul|sulla|sulle|sui|from|using|for|in|of|dal|dai|dalle|da|del|di)\s+(.+)$/i.exec(said);
    const tail = start?.[2] ?? "";
    const topic = start && /^(on|about|su)/i.test(start[1]) ? tail.split(SOURCE)[0].trim() : null;
    return { kind, count: countIn(said, 5), topic, tail, file: FILE.test(tail) };
  }

  const what = EXPLAIN.exec(said)?.[1];
  if (!what) return null;
  const page = /\b(?:page|slide|pagina)\s+(\d+)\b/i.exec(what);
  const parts = what.split(SOURCE);
  return {
    kind: "explain",
    topic: parts[0].trim(),
    tail: what,
    file: FILE.test(what),
    named: parts.length > 1,
    page: page ? Number(page[1]) : /\b(?:this|questa)\s+(?:page|slide|pagina)\b/i.test(what) ? "this" : null,
  };
}

// Words that name nothing: "my lecture file" could be any course.
const PLAIN = new Set("this that with from about what course lecture lectures file files notes note page slide slides document documents chapter week introduction please corso lezione appunti pagina".split(" "));
const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3 && !PLAIN.has(w));
const same = (a: string, b: string) => a === b || (Math.min(a.length, b.length) > 4 && (a.startsWith(b) || b.startsWith(a)));
const matched = (said: string[], names: string[]) => said.filter((w) => names.some((n) => same(w, n)));
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const saysCode = (said: string, code: string) => !!code && squash(said).includes(squash(code));

export interface CourseFile {
  id: string;
  courseId: string | null;
  filename: string;
}

// The one course the words point at, or null when none or several fit.
export function matchCourse(said: string, courses: Course[], files: CourseFile[]): Course | null {
  const scored = courses
    .map((course) => {
      const names = words([course.title, ...course.topics, ...files.filter((f) => f.courseId === course.id).map((f) => f.filename)].join(" "));
      return { course, score: (saysCode(said, course.code) ? 100 : 0) + matched(words(said), names).length };
    })
    .sort((a, b) => b.score - a.score);
  return scored[0]?.score && scored[0].score > (scored[1]?.score ?? 0) ? scored[0].course : null;
}

function matchFile(said: string, course: Course, files: CourseFile[]): CourseFile | null {
  const own = files.filter((f) => f.courseId === course.id);
  if (own.length === 1) return own[0];
  const about = words(said).filter((w) => w !== squash(course.code));
  const scored = own.map((f) => ({ f, score: matched(about, words(f.filename)).length })).sort((a, b) => b.score - a.score);
  return scored[0]?.score && scored[0].score > (scored[1]?.score ?? 0) ? scored[0].f : null;
}

// The page on screen in the reader, for "explain this page".
let reading: { courseId: string; ask: string } | null = null;
export const setReading = (page: typeof reading) => void (reading = page);
export const explainPage = (page: string, filename: string, text: string) => `Explain ${page.toLowerCase()} of ${filename}: ${text.slice(0, 300)}`;

const link = (path: string, params: Record<string, string | number | null>) =>
  `${path}?${Object.entries(params).filter(([, v]) => v !== null && v !== "").map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join("&")}`;
const chat = (courseId: string, ask: string) => link("/study/chat", { courseId, ask });

// A request waiting for "which course?".
let waiting: Exclude<StudyAsk, { kind: "now" | "assignment" }> | null = null;

// The reply and the screen to open, or null when the words are not for Study.
export async function studyTurn(text: string): Promise<StudyTurn | null> {
  const asked = waiting;
  waiting = null;
  const ask = parseStudy(text) ?? asked;
  if (!ask) return null;
  const answering = ask === asked;

  if (ask.kind === "assignment") {
    return {
      reply: tr("Let's do it one step at a time. You do the work, I guide.", "Facciamolo un passo alla volta. Tu lavori, io ti guido."),
      open: link("/study/tutor", { task: 1, text: ask.text.slice(0, 4000) }),
    };
  }
  if (ask.kind === "explain" && ask.page === "this") {
    return reading
      ? { reply: tr("Opening an explanation of that page.", "Apro la spiegazione di quella pagina."), open: chat(reading.courseId, reading.ask) }
      : { reply: tr("Open a course file first, then ask me about the page you are on.", "Apri prima un file del corso, poi chiedimi della pagina che stai leggendo.") };
  }

  const [courses, docs] = await Promise.all([getCourses(), getDocuments()]);
  if (ask.kind === "now") return studyNow(courses);

  const files = docs.filter((d) => d.mime !== NOTE_MIME && isReady(d));
  const tail = answering ? text : ask.tail;
  const found = matchCourse(tail, courses, files);
  // A general question ("explain inflation") stays with the main chat.
  if (ask.kind === "explain" && !answering && !ask.named && !ask.page) {
    const names = found && words([found.title, found.code, ...found.topics, ...files.filter((f) => f.courseId === found.id).map((f) => f.filename)].join(" "));
    const about = words(ask.topic);
    if (!names || !about.length || matched(about, names).length < about.length) return null;
  }
  if (!courses.length) {
    if (ask.kind === "explain") return null;
    return { reply: tr("Add a course and a file first. Then I can make cards and quizzes from it.", "Aggiungi prima un corso e un file. Poi posso creare schede e quiz."), open: "/study/courses" };
  }
  const course = found ?? (courses.length === 1 ? courses[0] : null);
  if (!course) {
    if (answering) return null; // they moved on to something else
    waiting = ask;
    return { reply: tr(`Which course? ${courses.slice(0, 6).map((c) => c.code).join(", ")}.`, `Quale corso? ${courses.slice(0, 6).map((c) => c.code).join(", ")}.`) };
  }

  const file = ask.file || (ask.kind === "explain" && ask.page) ? matchFile(ask.tail, course, files) : null;
  if (ask.kind === "explain") {
    if (!ask.page) return { reply: tr(`Looking in your ${course.code} files.`, `Cerco nei file di ${course.code}.`), open: chat(course.id, `Explain ${ask.topic}`) };
    if (!file) return { reply: tr(`Which ${course.code} file is that page in? Say it again with the file's name.`, `In quale file di ${course.code} è la pagina? Ripeti con il nome del file.`) };
    const page = (await getDocumentChunks(file.id)).filter((c) => c.page === ask.page).map((c) => c.text).join(" ");
    return page
      ? { reply: tr(`Opening page ${ask.page} of ${file.filename}.`, `Apro la pagina ${ask.page} di ${file.filename}.`), open: chat(course.id, explainPage(`page ${ask.page}`, file.filename, page)) }
      : { reply: tr(`I found no text on page ${ask.page} of ${file.filename}.`, `Non ho trovato testo a pagina ${ask.page} di ${file.filename}.`) };
  }

  const own = docs.filter((d) => d.courseId === course.id);
  if (!own.some(isReady)) {
    return {
      reply: own.length
        ? tr(`Your ${course.code} files are not ready yet. Their progress is on the Files tab.`, `I file di ${course.code} non sono ancora pronti. L'avanzamento è nella scheda File.`)
        : tr(`${course.code} has no files or notes yet. Add one and ask me again.`, `${course.code} non ha ancora file o appunti. Aggiungine uno e chiedimelo di nuovo.`),
      open: link("/study/course", { id: course.id, tab: "materials" }),
    };
  }
  // "Quiz me on CSC201" names the course, not a topic in it.
  const names = words(`${course.title} ${course.code} ${file?.filename ?? ""}`);
  const about = ask.topic ? words(ask.topic) : [];
  const topic = ask.topic && !saysCode(ask.topic, course.code) && (!about.length || matched(about, names).length < about.length) ? ask.topic : null;
  const from = topic ? `${topic} (${course.code})` : file?.filename ?? course.code;
  const params = { courseId: course.id, go: 1, count: ask.count, topic, documentId: topic ? null : file?.id ?? null };
  return ask.kind === "cards"
    ? { reply: tr(`Making ${ask.count} cards from ${from}. Each one is saved as it is made.`, `Creo ${ask.count} schede da ${from}. Ognuna viene salvata appena pronta.`), open: link("/study/cards", params) }
    : { reply: tr(`Writing ${ask.count} questions from ${from}. Check them, then start.`, `Scrivo ${ask.count} domande da ${from}. Controllale, poi inizia.`), open: link("/study/quiz", params) };
}

async function studyNow(courses: Course[]): Promise<StudyTurn> {
  if (!courses.length) return { reply: tr("Add your first course, then I can tell you where to start.", "Aggiungi il primo corso, poi ti dico da dove iniziare."), open: "/study/courses" };
  const [cards, errors, practice] = await Promise.all([getCards(), getErrors({ open: true }), getPractice()]);
  const { course, why, due } = pickFocus(courses, practice, errors, cards, Date.now())!;
  const reason = why ? ` (${why})` : "";
  return due
    ? { reply: tr(`${course.code}${reason}. ${due} ${due === 1 ? "card is" : "cards are"} ready. Start with one.`, `${course.code}${reason}. ${due} ${due === 1 ? "scheda pronta" : "schede pronte"}. Inizia con una.`), open: link("/study/cards", { courseId: course.id }) }
    : { reply: tr(`${course.code}${reason}. Try a short quiz of 5 questions.`, `${course.code}${reason}. Prova un breve quiz di 5 domande.`), open: link("/study/quiz", { courseId: course.id, count: 5 }) };
}
