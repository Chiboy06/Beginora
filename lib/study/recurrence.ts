// Expands repeating study events into dated blocks. Dates are "YYYY-MM-DD"
// strings and times "HH:MM" in the event's own time zone, so a lecture at
// 08:30 in Lagos stays 08:30 Lagos time even if the phone travels.

import type { Block, StudyEvent } from "./types";

const DAY_MS = 86_400_000;

export const pad = (n: number) => String(n).padStart(2, "0");

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function utcOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDaysKey(date: string, n: number): string {
  const t = new Date(utcOf(date) + n * DAY_MS);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export const weekdayOf = (date: string) => new Date(utcOf(date)).getUTCDay();

export const daysApart = (a: string, b: string) => Math.round((utcOf(b) - utcOf(a)) / DAY_MS);

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();

// How far the zone's wall clock is ahead of UTC at this instant.
function zoneOffsetMs(utcMs: number, tz: string): number {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(tz, f);
  }
  const parts: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(utcMs))) parts[p.type] = Number(p.value);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second) - utcMs;
}

// The instant of a wall-clock time in a zone. Falls back to the phone's own
// zone when the zone name is unknown to this phone.
export function zonedMs(date: string, hhmm: string, tz: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, h, mi);
  try {
    const first = wall - zoneOffsetMs(wall, tz);
    // Second pass corrects days when the clocks change.
    const second = wall - zoneOffsetMs(first, tz);
    return second;
  } catch {
    return new Date(y, m - 1, d, h, mi).getTime();
  }
}

// Every block of these events between from and to (both included), in time order.
export function expand(events: StudyEvent[], from: string, to: string): Block[] {
  const out: Block[] = [];
  const total = daysApart(from, to);
  for (const ev of events) {
    for (let i = 0; i <= total; i++) {
      const date = addDaysKey(from, i);
      if (date < ev.startDate || (ev.endDate && date > ev.endDate)) continue;
      const wd = weekdayOf(date);
      for (const r of ev.rules) {
        if (!r.days.includes(wd)) continue;
        const startMs = zonedMs(date, r.start, ev.tz);
        // An end at or before the start runs past midnight.
        let endMs = zonedMs(date, r.end, ev.tz);
        if (endMs <= startMs) endMs += DAY_MS;
        out.push({ eventId: ev.id, date, start: r.start, end: r.end, startMs, endMs });
      }
    }
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}

export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

// The clock, for screens: event handlers read it here so render stays pure.
export const nowMs = () => Date.now();
