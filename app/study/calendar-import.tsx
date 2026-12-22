// Turn events already in the phone (or Google) calendar into Study events:
// a weekly class, a course's exam date, or a one-off study block. Each phone
// event can be imported once; imported ones are hidden from the list.

import { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { Button, Card, Chip, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { markImported, phoneEvents, type PhoneEvent } from "../../lib/study/calendar-sync";
import { getCourses, makeEvent, saveCourse, saveEvent } from "../../lib/study/db";
import { refreshStudyAlerts } from "../../lib/study/alerts";
import { pad, toDateKey } from "../../lib/study/recurrence";
import { prefs } from "../../lib/store/prefs";
import { DEFAULT_ALERTS, type Course } from "../../lib/study/types";
import { locale, tx } from "../../lib/ui/tr";
import { colors, spacing, typography } from "../../lib/theme";

const seriesId = (e: PhoneEvent) => `${e.id.split("@")[0]}@*`;

const hm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// The course whose code appears in the event title, if any.
const courseFor = (title: string, courses: Course[]) =>
  courses.find((c) => title.toUpperCase().replace(/\s+/g, "").includes(c.code.toUpperCase().replace(/\s+/g, ""))) ?? null;

export default function CalendarImportScreen() {
  const [events, setEvents] = useState<PhoneEvent[] | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [pick, setPick] = useState<Record<string, string | null>>({});
  const [done, setDone] = useState<string[]>(prefs.studyImportedEventIds);

  useEffect(() => {
    void (async () => {
      setCourses(await getCourses());
      const now = new Date();
      setEvents(await phoneEvents(now, new Date(now.getTime() + 60 * 86_400_000), true));
    })().catch(() => setEvents([]));
  }, []);

  // A weekly class covers every repeat of the event, so the whole series is done.
  const mark = (e: PhoneEvent, series = false) => {
    const next = [...done, series ? seriesId(e) : e.id];
    markImported(next);
    setDone(next);
  };

  const courseOf = (e: PhoneEvent) => {
    const id = pick[e.id] !== undefined ? pick[e.id] : courseFor(e.title, courses)?.id ?? null;
    return courses.find((c) => c.id === id) ?? null;
  };

  const asClass = async (e: PhoneEvent) => {
    const c = courseOf(e);
    const day = new Date(e.startMs).getDay();
    await saveEvent(
      makeEvent({
        title: e.title, category: "lecture", courseId: c?.id ?? null, location: e.location, alerts: DEFAULT_ALERTS.lecture,
        startDate: toDateKey(new Date(e.startMs)), rules: [{ days: [day], start: hm(e.startMs), end: hm(e.endMs) }],
      }),
    );
    mark(e, true);
    void refreshStudyAlerts().catch(() => 0);
  };

  const asExam = async (e: PhoneEvent) => {
    const c = courseOf(e);
    if (!c) return Alert.alert(tx("Exam"), tx("Pick the course this exam is for first."));
    await saveCourse({ ...c, examAt: e.startMs, location: c.location ?? e.location });
    setCourses(await getCourses());
    mark(e);
    void refreshStudyAlerts().catch(() => 0);
  };

  const asStudy = async (e: PhoneEvent) => {
    const c = courseOf(e);
    const date = toDateKey(new Date(e.startMs));
    await saveEvent(
      makeEvent({
        title: e.title, category: "study", courseId: c?.id ?? null, location: e.location, alerts: DEFAULT_ALERTS.study,
        startDate: date, endDate: date, rules: [{ days: [new Date(e.startMs).getDay()], start: hm(e.startMs), end: hm(e.endMs) }],
      }),
    );
    mark(e);
    void refreshStudyAlerts().catch(() => 0);
  };

  const shown = (events ?? []).filter((e) => !e.allDay && !done.includes(e.id) && !done.includes(seriesId(e)));

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]}>
        <Text style={kit.muted}>{tx("Events from your phone and Google calendars for the next 60 days. Turn one into a weekly class, an exam date or a study block.")}</Text>
        {events === null && <Text style={kit.muted}>{tx("Reading your calendar…")}</Text>}
        {events !== null && shown.length === 0 && <Text style={kit.muted}>{tx("Nothing to import. If you expected events, allow calendar access for Beginora in the phone's settings.")}</Text>}
        {shown.map((e) => {
          const c = courseOf(e);
          return (
            <Card key={e.id} style={{ gap: spacing.xs }}>
              <Text style={styles.title}>{e.title}</Text>
              <Text style={kit.muted}>
                {`${new Date(e.startMs).toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short" })}, ${hm(e.startMs)}–${hm(e.endMs)}${e.location ? ` · ${e.location}` : ""}`}
              </Text>
              {courses.length > 0 && (
                <View style={kit.chips}>
                  {courses.map((x) => (
                    <Chip key={x.id} label={x.code} selected={c?.id === x.id} onPress={() => setPick({ ...pick, [e.id]: c?.id === x.id ? null : x.id })} />
                  ))}
                </View>
              )}
              <View style={kit.chips}>
                <Button label={tx("Weekly class")} kind="secondary" onPress={() => void asClass(e)} />
                <Button label={tx("Exam")} kind="secondary" onPress={() => void asExam(e)} />
                <Button label={tx("Study block")} kind="secondary" onPress={() => void asStudy(e)} />
              </View>
            </Card>
          );
        })}
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.headline, color: colors.textPrimary },
});
