// Study and the phone calendar, both ways, offline-first.
//
// Write: classes go into a calendar the student picks — by default their
// Google calendar on the phone. Android keeps the change offline and its own
// Google sync sends it to Google when the network is back; no sign-in needed.
// A calendar Beginora creates itself is local and never reaches Google, so it
// is only the fallback for phones without a Google account.
//
// Each class day is one weekly repeating event to the end of the semester
// (expo-calendar's daysOfTheWeek is iOS-only, so Mon+Wed is two events). Exams
// are single events. Every event Beginora writes carries a marker in its notes,
// so it is found again after a reinstall or restore and never duplicated, and
// nothing without the marker is ever changed.
//
// Read: the student's other events show as busy time in Study, and can be
// turned into classes, exams or study blocks.

import * as Calendar from "expo-calendar/legacy";
import { getDatabase } from "../storage/database";
import { prefs } from "../store/prefs";
import { getCourses, getEvents, getSemesters } from "./db";
import { addDaysKey, weekdayOf, zonedMs } from "./recurrence";
import { CATEGORY_LABELS, type Course, type StudyEvent } from "./types";

export const MARKER = "beginora:";
const EXAM_HOURS = 2;
const DAY_MS = 86_400_000;

export interface Wanted {
  key: string;
  title: string;
  startMs: number;
  endMs: number;
  location: string | null;
  tz: string;
  weeklyUntil: string | null; // "YYYY-MM-DD" for repeating classes
  alarms: number[]; // minutes before
}

// First date on or after `from` that falls on weekday `wd` (0 = Sunday).
export function firstOnWeekday(from: string, wd: number): string {
  return addDaysKey(from, (wd - weekdayOf(from) + 7) % 7);
}

// Everything that should be in the phone calendar, keyed for linking.
export function wantedEvents(
  events: StudyEvent[],
  courses: Pick<Course, "id" | "code" | "title" | "examAt" | "location">[],
  semesterEnd: string | null,
  withAlarms: boolean,
): Wanted[] {
  const codes = new Map(courses.map((c) => [c.id, c.code]));
  const out: Wanted[] = [];
  for (const ev of events) {
    const code = ev.courseId ? codes.get(ev.courseId) : null;
    const title = code && !ev.title.includes(code) ? `${code} ${ev.title}` : ev.title || CATEGORY_LABELS[ev.category];
    const until = ev.endDate ?? semesterEnd ?? addDaysKey(ev.startDate, 183);
    ev.rules.forEach((r, ri) => {
      for (const day of r.days) {
        const date = firstOnWeekday(ev.startDate, day);
        if (date > until) continue;
        const startMs = zonedMs(date, r.start, ev.tz);
        let endMs = zonedMs(date, r.end, ev.tz);
        if (endMs <= startMs) endMs += DAY_MS;
        out.push({ key: `ev:${ev.id}:${ri}:${day}`, title, startMs, endMs, location: ev.location, tz: ev.tz, weeklyUntil: until, alarms: withAlarms ? ev.alerts : [] });
      }
    });
  }
  for (const c of courses) {
    if (!c.examAt) continue;
    out.push({
      key: `exam:${c.id}`, title: `${c.code} exam`, startMs: c.examAt, endMs: c.examAt + EXAM_HOURS * 3_600_000, location: c.location,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone, weeklyUntil: null, alarms: withAlarms ? [60 * 24, 60] : [],
    });
  }
  return out;
}

// Changes when anything shown in the calendar changes.
export const hashOf = (w: Wanted) => JSON.stringify([w.title, w.startMs, w.endMs, w.location, w.tz, w.weeklyUntil, w.alarms]);

function details(w: Wanted): Partial<Calendar.Event> {
  return {
    title: w.title,
    startDate: new Date(w.startMs),
    endDate: new Date(w.endMs),
    location: w.location ?? "",
    timeZone: w.tz,
    notes: `Added by Beginora · ${MARKER}${w.key}`,
    alarms: w.alarms.map((m) => ({ relativeOffset: -m })),
    recurrenceRule: w.weeklyUntil ? { frequency: Calendar.Frequency.WEEKLY, endDate: new Date(`${w.weeklyUntil}T23:59:59`) } : null,
  };
}

const markerKey = (notes: string | null | undefined) => notes?.match(/beginora:(\S+)/)?.[1] ?? null;

async function granted(ask: boolean): Promise<boolean> {
  const p = await Calendar.getCalendarPermissionsAsync();
  if (p.granted) return true;
  if (!ask || p.canAskAgain === false) return false;
  return (await Calendar.requestCalendarPermissionsAsync()).granted;
}

// --- Choosing the calendar ---

export interface CalendarChoice {
  id: string;
  title: string;
  account: string;
  google: boolean;
}

// Calendars Beginora may write to, Google ones first, primary first.
export async function writableCalendars(): Promise<CalendarChoice[] | null> {
  if (!(await granted(true))) return null;
  const all = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
  return all
    .filter((c) => c.allowsModifications)
    .map((c) => ({ id: c.id, title: c.title, account: c.source?.name ?? c.ownerAccount ?? "", google: c.source?.type === "com.google", primary: !!c.isPrimary }))
    .sort((a, b) => Number(b.google) - Number(a.google) || Number(b.primary) - Number(a.primary))
    .map(({ primary: _primary, ...c }) => c);
}

// A local calendar for phones with no Google account. It stays on the phone.
export async function createLocalCalendar(): Promise<string> {
  return Calendar.createCalendarAsync({
    title: "Beginora Study",
    name: "beginora-study",
    color: "#5B7F6B",
    entityType: Calendar.EntityTypes.EVENT,
    source: { isLocalAccount: true, name: "Beginora", type: "LOCAL" },
    ownerAccount: "Beginora",
    accessLevel: Calendar.CalendarAccessLevel.OWNER,
  });
}

// --- Sync ---

interface Link {
  key: string;
  calendar_id: string;
  event_id: string;
  hash: string;
  removed_by_user: number;
}

let running: Promise<number> | null = null;

// Brings the chosen calendar in line with the timetable and exams. Returns how
// many events were created or updated. Safe to call often: unchanged events
// are skipped.
export function syncCalendar(): Promise<number> {
  running ??= (async () => {
    try {
      const calendarId = prefs.studyCalendarId;
      if (!calendarId || !(await granted(false))) return 0;
      const d = await getDatabase();
      const semesters = (await getSemesters()).filter((s) => !s.archived);
      const wanted = wantedEvents(await getEvents(), await getCourses(), semesters[0]?.endsOn ?? null, prefs.studyCalendarAlarms);
      const byKey = new Map(wanted.map((w) => [w.key, w]));
      const links = new Map((await d.getAllAsync<Link>("SELECT * FROM calendar_links")).map((l) => [l.key, l]));

      // Gone from Study, or written to a calendar no longer chosen: remove.
      for (const l of links.values()) {
        if (byKey.has(l.key) && l.calendar_id === calendarId) continue;
        if (!l.removed_by_user) await Calendar.deleteEventAsync(l.event_id, { futureEvents: true }).catch(() => {});
        await d.runAsync("DELETE FROM calendar_links WHERE key = ?", l.key);
        links.delete(l.key);
      }

      // Events this calendar already has from Beginora (after a reinstall).
      const found = new Map<string, string>();
      if (wanted.some((w) => !links.has(w.key))) {
        const now = Date.now();
        const existing = await Calendar.getEventsAsync([calendarId], new Date(now - 366 * DAY_MS), new Date(now + 366 * DAY_MS)).catch(() => []);
        for (const e of existing) {
          const key = markerKey(e.notes);
          if (key && !found.has(key)) found.set(key, e.id);
        }
      }

      let changed = 0;
      for (const w of wanted) {
        if (prefs.studyCalendarId !== calendarId) break; // changed or stopped meanwhile
        const link = links.get(w.key);
        const hash = hashOf(w);
        if (link?.removed_by_user) continue;
        if (link) {
          let deleted = false;
          try {
            deleted = !(await Calendar.getEventAsync(link.event_id));
          } catch (e) {
            // Only "not found" means the student deleted it; try again later on
            // any other error.
            if ((e as { code?: string }).code !== "E_EVENT_NOT_FOUND") continue;
            deleted = true;
          }
          if (deleted) {
            // Deleted by the student in their calendar: respect that.
            await d.runAsync("UPDATE calendar_links SET removed_by_user = 1 WHERE key = ?", w.key);
            continue;
          }
          if (link.hash === hash) continue;
          await Calendar.updateEventAsync(link.event_id, details(w), { futureEvents: true });
          await d.runAsync("UPDATE calendar_links SET hash = ? WHERE key = ?", hash, w.key);
          changed++;
          continue;
        }
        const adopt = found.get(w.key);
        let eventId: string;
        if (adopt) {
          await Calendar.updateEventAsync(adopt, details(w), { futureEvents: true });
          eventId = adopt;
        } else {
          eventId = await Calendar.createEventAsync(calendarId, details(w));
        }
        await d.runAsync(
          "INSERT OR REPLACE INTO calendar_links (key, calendar_id, event_id, hash, removed_by_user) VALUES (?, ?, ?, ?, 0)",
          w.key, calendarId, eventId, hash,
        );
        changed++;
      }
      return changed;
    } finally {
      running = null;
    }
  })();
  return running;
}

// Waits for a sync already running, so stop and change never race it.
const settle = () => (running ?? Promise.resolve(0)).catch(() => 0);

// Links Beginora to a calendar and fills it. Old links are dropped first: after
// a restore they point at another phone's events. Events already in this
// calendar are found again by their marker, so nothing is duplicated.
export async function startCalendarSync(id: string): Promise<number> {
  await settle();
  await (await getDatabase()).runAsync("DELETE FROM calendar_links");
  prefs.studyCalendarId = id;
  return syncCalendar();
}

// Remembers phone events already turned into Study events.
export function markImported(ids: string[]): void {
  prefs.studyImportedEventIds = ids;
}

// Turning sync off removes every event Beginora wrote, and only those.
export async function stopCalendarSync(): Promise<void> {
  prefs.studyCalendarId = null;
  await settle();
  const d = await getDatabase();
  for (const l of await d.getAllAsync<Link>("SELECT * FROM calendar_links")) {
    if (!l.removed_by_user) await Calendar.deleteEventAsync(l.event_id, { futureEvents: true }).catch(() => {});
  }
  await d.runAsync("DELETE FROM calendar_links");
}

// --- Read ---

export interface PhoneEvent {
  id: string;
  title: string;
  startMs: number;
  endMs: number;
  location: string | null;
  allDay: boolean;
}

// The student's own calendar events (not Beginora's), if calendar access was
// already given. `ask` shows the permission prompt.
export async function phoneEvents(from: Date, to: Date, ask = false): Promise<PhoneEvent[]> {
  if (!(await granted(ask))) return [];
  const ids = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).map((c) => c.id);
  if (!ids.length) return [];
  const events = await Calendar.getEventsAsync(ids, from, to);
  return events
    .filter((e) => !markerKey(e.notes))
    .map((e) => ({
      id: `${e.id}@${new Date(e.startDate).getTime()}`,
      title: e.title?.trim() || "Busy",
      startMs: new Date(e.startDate).getTime(),
      endMs: new Date(e.endDate).getTime(),
      location: e.location?.trim() || null,
      allDay: !!e.allDay,
    }))
    .filter((e) => Number.isFinite(e.startMs) && Number.isFinite(e.endMs))
    .sort((a, b) => a.startMs - b.startMs);
}
