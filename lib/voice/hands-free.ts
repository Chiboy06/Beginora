// Pure helpers for hands-free conversation: what a spoken phrase means, the
// spoken greeting, and reply text cleaned up for text-to-speech.

import { normaliseCode, parseTimetable } from "../study/parse";

export type VoiceIntent =
  | { kind: "confirm"; approved: boolean }
  | { kind: "stop" }
  | { kind: "open"; route: string; label: string }
  | { kind: "message"; text: string };

// Spoken screen names, matched without the model so navigation is reliable.
const SCREENS: { words: RegExp; route: string; label: string }[] = [
  { words: /^(today|home|my day)$/, route: "/", label: "Today" },
  { words: /^(tasks?|my tasks|task list|plan|planner|my plan)$/, route: "/tasks", label: "your plan" },
  { words: /^(talk|chat)$/, route: "/talk", label: "Talk" },
  { words: /^(rest|take a (break|rest)|pausa)$/, route: "/rest", label: "a short rest" },
  { words: /^(pond|my pond|you|stagno)$/, route: "/you", label: "your pond" },
  { words: /^(what i noticed|insights)$/, route: "/noticed", label: "what I noticed" },
  { words: /^(journal|my journal|diary|moods?|mood tracker|my mood)$/, route: "/journal", label: "your journal" },
  { words: /^((a )?new journal entry|journal entry)$/, route: "/journal/new", label: "a new journal entry" },
  { words: /^(routines?|my routines|routine library)$/, route: "/routines", label: "your routines" },
  { words: /^(goals?|my goals)$/, route: "/goals", label: "your goals" },
  { words: /^(weekly plan|week plan|plan my week|my week)$/, route: "/weekly-plan", label: "Plan my week" },
  { words: /^(focus|focus timer|timer)$/, route: "/task/focus", label: "Focus" },
  { words: /^(reset|reset my day)$/, route: "/reset", label: "Reset my day" },
  { words: /^(capture|quick capture)$/, route: "/capture", label: "Capture" },
  { words: /^(memory|memories)$/, route: "/memory", label: "your memories" },
  { words: /^(online model|api key)$/, route: "/online-ai", label: "Online model" },
  { words: /^(telegram)$/, route: "/telegram", label: "Telegram" },
  { words: /^(settings?|impostazioni)$/, route: "/settings", label: "Settings" },
  { words: /^(permissions?|connections?)$/, route: "/connectors", label: "Permissions" },
  { words: /^(models?)$/, route: "/models", label: "Models" },
  { words: /^(calendar|my calendar)$/, route: "/calendar", label: "your calendar" },
  { words: /^(history|conversations?|old chats?)$/, route: "/history", label: "your conversations" },
  { words: /^(documents?|files?)$/, route: "/documents", label: "Documents" },
  { words: /^(new task|add (a )?task)$/, route: "/task/new", label: "a new task" },
  { words: /^(study|study mode|classes|studio)$/, route: "/study", label: "Study" },
  { words: /^(timetable|my timetable|lectures?|lecture calendar)$/, route: "/study/timetable", label: "your timetable" },
  { words: /^(courses?|my courses|semesters?)$/, route: "/study/courses", label: "your courses" },
  { words: /^(add (my )?timetable|import (my )?timetable)$/, route: "/study/import", label: "Add timetable" },
  { words: /^(exam plan|exam prep|plan my exams?|plan my exam prep|study plan)$/, route: "/study/plan", label: "the exam plan" },
  { words: /^(day types?)$/, route: "/study/day-types", label: "Day types" },
  { words: /^(error log|errors|my errors|plan tomorrow)$/, route: "/study/review", label: "the error log" },
  { words: /^(weekly review|weakest course|my weakest course)$/, route: "/study/review?weekly=1", label: "the weekly review, with your weakest course" },
  { words: /^(study settings)$/, route: "/study/settings", label: "Study settings" },
];
const OPEN = /^(open|show( me)?|go to|take me to|bring up)\s+(the\s+|my\s+)?(.+)$/i;
// Page actions said without "open": "plan my week", "reset my day".
const DIRECT = /^(?:let'?s\s+)?(plan my week|reset my day|start (?:a )?focus(?: session)?|plan my exams?(?: prep)?|what'?s my weakest course|which is my weakest course)$/i;
// "open my CSC201 notes", "log a practice session for MTH101".
const COURSE = /^(?:open|show(?: me)?|go to|log an? practice(?: session)? for|practi[sc]e)\s+(?:my\s+)?([a-z]{2,4}\s?-?\d{3}[a-z]?)\b/i;
// "add my lecture CSC201 Mondays 8 to 10": straight to the timetable review.
const ADD_CLASS = /^(?:add|put|set|save)\b.*\b(?:lectures?|class(?:es)?|labs?|practicals?|tutorials?|timetable)\b/i;

const YES = /^(yes|yeah|yep|yup|sure|ok|okay|confirm|do it|go ahead|please do|sounds good|sì|si|certo|va bene|procedi)(?![\p{L}])/iu;
const NO = /^(no|nope|cancel|don'?t|do not|never ?mind|not now|annulla|non ora|non farlo)\b/i;
const STOP = /^(stop|stop listening|goodbye|bye|exit|that'?s all|end|basta|fermati|ciao)\.?$/i;

// pendingConfirmation: an action (alarm, text, reminder) is waiting for approval.
export function interpretVoice(text: string, pendingConfirmation: boolean): VoiceIntent {
  const said = text.trim().replace(/[.!?]+$/, "");
  if (STOP.test(said)) return { kind: "stop" };
  if (/^(go )?back$/i.test(said)) return { kind: "open", route: "back", label: "back" };
  const course = COURSE.exec(said);
  if (course) {
    const code = normaliseCode(course[1]);
    if (code) return { kind: "open", route: `/study/course?code=${code}`, label: code };
  }
  if (ADD_CLASS.test(said) && parseTimetable(said).length) {
    return { kind: "open", route: `/study/import?text=${encodeURIComponent(said)}`, label: "your timetable to check" };
  }
  const direct = DIRECT.exec(said)?.[1]?.toLowerCase().replace(/^start (a )?focus.*/, "focus").replace(/^what'?s |^which is /, "").replace(/^plan my exams?.*/, "plan my exams");
  const target = (OPEN.exec(said)?.[4] ?? direct)?.toLowerCase().trim().replace(/ (page|screen|tab)$/, "");
  const screen = target ? SCREENS.find((s) => s.words.test(target)) : undefined;
  if (screen) return { kind: "open", route: screen.route, label: screen.label };
  if (pendingConfirmation) {
    if (YES.test(said)) return { kind: "confirm", approved: true };
    if (NO.test(said)) return { kind: "confirm", approved: false };
  }
  return { kind: "message", text: said };
}

// The recognizer opens its own screen, which React Native reports as the app
// going to the background; only a real leave should end hands-free mode.
export function shouldStopForAppState(state: string, recognizerOpen: boolean): boolean {
  return state !== "active" && !recognizerOpen;
}

export function greeting(name: string | undefined, hour: number): string {
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const who = name?.trim() ? `, ${name.trim()}` : "";
  return `${part}${who}. I'm Beginora. What would you like to start?`;
}

// Markdown symbols, links and long lists read badly aloud.
export function toSpeech(text: string, maxChars = 320): string {
  const plain = text
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_#>`~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= maxChars) return plain;
  const cut = plain.slice(0, maxChars);
  const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return lastStop > maxChars / 2 ? cut.slice(0, lastStop + 1) : cut;
}

// People pause mid-thought ("read by 5, and..."). An ending like this means
// keep listening instead of sending half a sentence.
export function soundsUnfinished(text: string): boolean {
  return /(,|\b(and|or|but|so|then|because|by|at|to|with|for|of|the|a|an|my|i|um|uh|er|like|also|plus))\s*$/i.test(text.trim());
}

// Whole sentences in `text` after the first `spoken` characters, ready to be
// read aloud while the rest of the reply is still being written.
export function nextSentences(text: string, spoken: number): { sentences: string[]; upTo: number } {
  const rest = text.slice(spoken);
  const sentences: string[] = [];
  let upTo = spoken;
  // A dot only ends a sentence before a space or the end ("2.5" stays whole).
  const re = /(?:[^.!?\n]|[.!?](?!\s|$))*[.!?\n]+(?=\s|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rest)) !== null) {
    // Only sentences followed by more text are complete; the last one may still grow.
    if (m.index + m[0].length >= rest.length) break;
    const s = m[0].trim();
    if (s) sentences.push(s);
    upTo = spoken + m.index + m[0].length;
  }
  return { sentences, upTo };
}
