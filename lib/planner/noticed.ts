// "What I noticed": a few plain observations from what is already on the phone,
// each with one thing to do about it. Rules only, no model, so nothing is made up.

import type { Finished, JournalEntry, Task, TaskOutcomeRecord } from "../storage/database";
import { locale, tr } from "../ui/tr";

export interface Note {
  key: string;
  icon: "sunny-outline" | "pause-circle-outline" | "phone-portrait-outline" | "moon-outline" | "happy-outline";
  title: string;
  body: string;
  action: string;
  route: string;
  // Asks for the named task's step to be made smaller before opening it.
  smaller?: string;
}

const DAY = 86_400_000;

export interface NoticeInput {
  now: number;
  finished: Finished[];
  tasks: Task[];
  outcomes: TaskOutcomeRecord[];
  journal: JournalEntry[];
  // Minutes in feed and video apps; null when phone-use signals are off.
  feeds: { yesterday: number; usual: number } | null;
}

export function noticed({ now, finished, tasks, outcomes, journal, feeds }: NoticeInput): Note[] {
  const notes: Note[] = [];
  const recent = finished.filter((f) => f.at > now - 28 * DAY);

  // The part of the day where most things get finished.
  const parts = [
    { from: 5, to: 12, en: "Mornings", it: "La mattina", enIn: "in the morning", itIn: "di mattina" },
    { from: 12, to: 17, en: "Afternoons", it: "Il pomeriggio", enIn: "in the afternoon", itIn: "di pomeriggio" },
    { from: 17, to: 23, en: "Evenings", it: "La sera", enIn: "in the evening", itIn: "di sera" },
  ].map((p) => ({ ...p, n: recent.filter((f) => { const h = new Date(f.at).getHours(); return h >= p.from && h < p.to; }).length }));
  const best = [...parts].sort((a, b) => b.n - a.n)[0];
  if (recent.length >= 5 && best.n / recent.length >= 0.6) {
    notes.push({
      key: "time",
      icon: "sunny-outline",
      title: tr(`${best.en} work for you`, `${best.it} funziona per te`),
      body: tr(`You finished ${best.n} of ${recent.length} things ${best.enIn}.`, `Hai finito ${best.n} cose su ${recent.length} ${best.itIn}.`),
      action: tr("Plan around that", "Pianifica così"),
      route: "/weekly-plan",
    });
  }

  // The open task put down or restarted most often in two weeks.
  const tries = new Map<string, number>();
  for (const o of outcomes) {
    if (o.createdAt > now - 14 * DAY && ["started", "stopped", "wrong_moment", "snoozed"].includes(o.outcome)) tries.set(o.taskId, (tries.get(o.taskId) ?? 0) + 1);
  }
  const stuck = tasks
    .filter((t) => t.status !== "done" && (tries.get(t.id) ?? 0) >= 2)
    .sort((a, b) => (tries.get(b.id) ?? 0) - (tries.get(a.id) ?? 0))[0]
    ?? tasks.filter((t) => t.status === "pending" && (t.repeat ?? "never") === "never" && t.completedAt === null && now - t.updatedAt > 4 * DAY && (t.dueAt === null || t.dueAt < now)).sort((a, b) => a.updatedAt - b.updatedAt)[0];
  if (stuck) {
    const n = tries.get(stuck.id) ?? 0;
    const days = Math.floor((now - stuck.updatedAt) / DAY);
    notes.push({
      key: "stuck",
      icon: "pause-circle-outline",
      title: tr(`"${stuck.title}" keeps waiting`, `"${stuck.title}" aspetta ancora`),
      body: n >= 2
        ? tr(`You came back to it ${n} times. The step may be too big.`, `Ci sei tornato ${n} volte. Il passo potrebbe essere troppo grande.`)
        : tr(`Not touched for ${days} days. The step may be too big.`, `Fermo da ${days} giorni. Il passo potrebbe essere troppo grande.`),
      action: tr("Make it smaller", "Rendilo più piccolo"),
      route: `/task/${stuck.id}`,
      smaller: stuck.id,
    });
  }

  if (feeds && feeds.yesterday >= 60 && feeds.yesterday >= feeds.usual * 1.5) {
    const time = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
    notes.push({
      key: "feeds",
      icon: "phone-portrait-outline",
      title: tr("More scrolling than usual", "Più scorrimento del solito"),
      body: tr(`${time(feeds.yesterday)} in feeds and video yesterday. Your usual is about ${time(feeds.usual)}.`, `${time(feeds.yesterday)} tra feed e video ieri. Di solito circa ${time(feeds.usual)}.`),
      action: tr("Take a short rest instead", "Fai una breve pausa"),
      route: "/rest",
    });
  }

  const late = recent.filter((f) => f.at > now - 7 * DAY && (new Date(f.at).getHours() >= 23 || new Date(f.at).getHours() < 4)).length;
  if (late >= 3) {
    notes.push({
      key: "late",
      icon: "moon-outline",
      title: tr("Late nights this week", "Notti lunghe questa settimana"),
      body: tr(`You finished ${late} things after 23:00.`, `Hai finito ${late} cose dopo le 23:00.`),
      action: tr("Set up a wind-down", "Prepara una routine serale"),
      route: "/routines",
    });
  }

  // A weekday that is often hard, from at least three marked days.
  const hard = new Map<number, number>();
  for (const e of journal) if (e.createdAt > now - 60 * DAY && ["tired", "stressed", "sad", "frustrated"].includes(e.mood ?? "")) hard.set(new Date(e.createdAt).getDay(), (hard.get(new Date(e.createdAt).getDay()) ?? 0) + 1);
  const [day, times] = [...hard].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  if (times >= 3) {
    // 4 January 2026 is a Sunday, day 0.
    const name = new Date(2026, 0, 4 + day).toLocaleDateString(locale(), { weekday: "long" });
    notes.push({
      key: "day",
      icon: "happy-outline",
      title: tr(`${name}s are often harder`, `Spesso è più dura: ${name}`),
      body: tr(`You marked ${times} of them as tired, stressed or low.`, `Hai segnato ${times} volte stanco, stressato o giù.`),
      action: tr("Plan a lighter week", "Pianifica una settimana più leggera"),
      route: "/weekly-plan",
    });
  }
  return notes;
}
