// Study alerts on a rolling 14-day window. Android caps how many alarms an
// app may have waiting, so Beginora schedules only the next two weeks and
// tops them up whenever the app opens or the timetable changes.

import * as Notifications from "expo-notifications";
import { ALERT_CHANNEL_ID, ensureConfigured } from "../native/reminders";
import { prefs } from "../store/prefs";
import { getCourses, getEvents } from "./db";
import { addDaysKey, expand, toDateKey } from "./recurrence";
import { CATEGORY_LABELS, type Block, type StudyEvent } from "./types";

const WINDOW_DAYS = 14;
// Leaves room under Android's limit for the user's other reminders.
const MAX_ALERTS = 120;

export interface PlannedAlert {
  at: number;
  title: string;
  body: string;
  eventId: string;
}

// Pure: which alerts the next 14 days need.
export function plannedAlerts(events: StudyEvent[], blocks: Block[], courseCode: (id: string | null) => string, now: number): PlannedAlert[] {
  const byId = new Map(events.map((e) => [e.id, e]));
  const out: PlannedAlert[] = [];
  for (const b of blocks) {
    const e = byId.get(b.eventId);
    if (!e) continue;
    for (const m of e.alerts) {
      const at = b.startMs - m * 60_000;
      if (at <= now + 5_000) continue;
      const when = m >= 1440 ? `in ${Math.round(m / 1440)} day${m >= 2880 ? "s" : ""}` : m >= 60 ? `in ${Math.round(m / 60)} h` : `in ${m} min`;
      const code = courseCode(e.courseId);
      out.push({
        at,
        eventId: e.id,
        title: `${e.title} ${when}`,
        body: [code && !e.title.includes(code) ? code : "", CATEGORY_LABELS[e.category], `${b.start}–${b.end}`, e.location ?? ""].filter(Boolean).join(" · "),
      });
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX_ALERTS);
}

let running: Promise<number> | null = null;

// Cancels the old study alerts and schedules the next 14 days. Returns how many.
export function refreshStudyAlerts(): Promise<number> {
  running ??= (async () => {
    try {
      const old = prefs.studyAlertIds;
      await Promise.all(old.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));
      prefs.studyAlertIds = [];
      const events = await getEvents();
      if (!events.some((e) => e.alerts.length)) return 0;
      const perm = await Notifications.getPermissionsAsync();
      if (!perm.granted) return 0;
      await ensureConfigured();
      const codes = new Map((await getCourses()).map((c) => [c.id, c.code]));
      const today = toDateKey(new Date());
      const blocks = expand(events, today, addDaysKey(today, WINDOW_DAYS));
      const alerts = plannedAlerts(events, blocks, (id) => (id ? codes.get(id) ?? "" : ""), Date.now());
      const ids: string[] = [];
      for (const a of alerts) {
        ids.push(
          await Notifications.scheduleNotificationAsync({
            content: { title: prefs.hideReminderText ? "Beginora: study" : a.title, body: prefs.hideReminderText ? "You have a study block coming up." : a.body, sound: "default", data: { kind: "study", eventId: a.eventId } },
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(a.at), channelId: ALERT_CHANNEL_ID },
          }),
        );
      }
      prefs.studyAlertIds = ids;
      return ids.length;
    } finally {
      running = null;
      // The phone calendar follows the same timetable changes. Loaded lazily so
      // the pure alert planning stays free of expo-calendar.
      void import("./calendar-sync").then((m) => m.syncCalendar()).catch(() => {});
    }
  })();
  return running;
}

// Asked once, when the student first saves something with an alert.
export async function askForStudyAlerts(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}
