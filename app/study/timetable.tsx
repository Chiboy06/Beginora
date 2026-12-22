// The lecture timetable: one day as a list, or the week as a grid, with the
// phone calendar's own events in grey.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Button, Card, Row, Segment, WeekStrip, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { getCourses, getEvents } from "../../lib/study/db";
import { addDaysKey, expand, minutesOf, toDateKey } from "../../lib/study/recurrence";
import { phoneEvents, type PhoneEvent } from "../../lib/study/calendar-sync";
import { startOfWeek } from "../../lib/planner/schedule";
import type { Block, Course, StudyEvent } from "../../lib/study/types";
import { locale, tr, tx } from "../../lib/ui/tr";
import { colors, spacing, typography } from "../../lib/theme";

const HOUR_PX = 48;
const FIRST_HOUR = 7;
const LAST_HOUR = 23;

export default function TimetableScreen() {
  const router = useRouter();
  const [mode, setMode] = useState<"day" | "week">("week");
  const [day, setDay] = useState(new Date());
  const [courses, setCourses] = useState<Course[]>([]);
  const [events, setEvents] = useState<StudyEvent[]>([]);
  const [busy, setBusy] = useState<PhoneEvent[]>([]);
  useFocusEffect(useCallback(() => {
    void Promise.all([getCourses(), getEvents()]).then(([c, e]) => { setCourses(c); setEvents(e); }).catch(() => {});
  }, []));

  const byCourse = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const byEvent = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const weekStart = toDateKey(startOfWeek(day));
  const dayKey = toDateKey(day);
  const week = useMemo(() => expand(events, weekStart, addDaysKey(weekStart, 6)), [events, weekStart]);
  // Only read if calendar access was already given (no prompt from here).
  useEffect(() => {
    let live = true;
    void phoneEvents(new Date(`${weekStart}T00:00:00`), new Date(`${addDaysKey(weekStart, 6)}T23:59:59`))
      .then((e) => live && setBusy(e.filter((x) => !x.allDay)))
      .catch(() => {});
    return () => void (live = false);
  }, [weekStart]);
  const colourOf = (b: Block) => byCourse.get(byEvent.get(b.eventId)?.courseId ?? "")?.colour ?? colors.accent;
  const open = (b: Block) => router.push(`/study/event?id=${b.eventId}&date=${b.date}`);
  const today = week.filter((b) => b.date === dayKey);

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]}>
        <Segment value={mode} onChange={setMode} options={[{ key: "day", label: tr("Day", "Giorno") }, { key: "week", label: tr("Week", "Settimana") }]} />
        <WeekStrip selected={day} onSelect={setDay} marks={(d) => week.some((b) => b.date === toDateKey(d))} />
        <View style={styles.nav}>
          <Button label={tr("Previous week", "Settimana prima")} kind="quiet" onPress={() => setDay(new Date(day.getFullYear(), day.getMonth(), day.getDate() - 7))} />
          <Button label={tr("Next week", "Settimana dopo")} kind="quiet" onPress={() => setDay(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 7))} />
        </View>
        {mode === "day" ? (
          <>
            {today.length === 0 && <Text style={kit.muted}>{tr("Nothing on this day.", "Niente in questo giorno.")}</Text>}
            {today.map((b) => {
              const e = byEvent.get(b.eventId)!;
              return <Row key={`${b.eventId}${b.startMs}`} left={<View style={[styles.mark, { backgroundColor: colourOf(b) }]} />} title={e.title} sub={[`${b.start}–${b.end}`, e.location].filter(Boolean).join(" · ")} onPress={() => open(b)} />;
            })}
          </>
        ) : (
          <WeekGrid weekStart={weekStart} busy={busy} blocks={week} colourOf={colourOf} titleOf={(b) => byEvent.get(b.eventId)?.title ?? ""} onOpen={open} />
        )}
        <Button label={tr("Add from a photo or PDF", "Aggiungi da foto o PDF")} onPress={() => router.push("/study/import")} />
        <Button label={tr("Add one class", "Aggiungi una lezione")} kind="secondary" icon="add" onPress={() => router.push(`/study/event?date=${dayKey}`)} />
      </ScrollView>
    </GlassScreen>
  );
}

function WeekGrid({ weekStart, busy, blocks, colourOf, titleOf, onOpen }: { weekStart: string; busy: PhoneEvent[]; blocks: Block[]; colourOf: (b: Block) => string; titleOf: (b: Block) => string; onOpen: (b: Block) => void }) {
  const all = Array.from({ length: 7 }, (_, i) => addDaysKey(weekStart, i));
  // The weekend only takes room when something is on it.
  const days = all.filter((d, i) => i < 5 || blocks.some((b) => b.date === d) || busy.some((e) => toDateKey(new Date(e.startMs)) === d));
  const today = toDateKey(new Date());
  return (
    <Card style={{ padding: spacing.sm }}>
      <View style={{ flexDirection: "row" }}>
        <View style={{ width: 30 }} />
        {days.map((d) => (
          <Text key={d} style={[styles.gridHead, d === today && { color: colors.accent }]}>
            {new Date(`${d}T12:00:00`).toLocaleDateString(locale(), { weekday: "short" })}
            {"\n"}
            {Number(d.slice(8))}
          </Text>
        ))}
      </View>
      <View style={{ flexDirection: "row", height: (LAST_HOUR - FIRST_HOUR) * HOUR_PX }}>
        <View style={{ width: 30 }}>
          {Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, i) => (
            <Text key={i} style={[styles.hour, { top: i * HOUR_PX }]}>{FIRST_HOUR + i}</Text>
          ))}
        </View>
        {days.map((d) => (
          <View key={d} style={styles.gridCol}>
            {busy
              .filter((e) => toDateKey(new Date(e.startMs)) === d)
              .map((e) => {
                const s = new Date(e.startMs);
                const top = Math.max(0, (s.getHours() + s.getMinutes() / 60 - FIRST_HOUR) * HOUR_PX);
                const len = Math.max(12, ((e.endMs - e.startMs) / 3_600_000) * HOUR_PX - 2);
                return (
                  <View key={e.id} style={[styles.gridBlock, styles.busyBlock, { top, height: Math.min(len, Math.max(0, (LAST_HOUR - FIRST_HOUR) * HOUR_PX - top)) }]} accessible accessibilityLabel={tr(`Busy in your calendar: ${e.title}`, `Occupato nel calendario: ${e.title}`)}>
                    <Text style={[styles.gridText, { color: colors.textSecondary }]} numberOfLines={2}>{e.title}</Text>
                  </View>
                );
              })}
            {blocks
              .filter((b) => b.date === d)
              .map((b) => {
                const top = Math.max(0, (minutesOf(b.start) / 60 - FIRST_HOUR) * HOUR_PX);
                const len = Math.max(24, ((b.endMs - b.startMs) / 3_600_000) * HOUR_PX - 2);
                return (
                  <TouchableOpacity
                    key={`${b.eventId}${b.startMs}`}
                    onPress={() => onOpen(b)}
                    accessibilityRole="button"
                    accessibilityLabel={tx("{0}, {1} to {2}", titleOf(b), b.start, b.end)}
                    style={[styles.gridBlock, { top, height: Math.min(len, (LAST_HOUR - FIRST_HOUR) * HOUR_PX - top), backgroundColor: `${colourOf(b)}38`, borderLeftWidth: 3, borderLeftColor: colourOf(b) }]}
                  >
                    <Text style={styles.gridText} numberOfLines={3}>{titleOf(b)}</Text>
                  </TouchableOpacity>
                );
              })}
          </View>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: "row", justifyContent: "space-between" },
  mark: { width: 8, height: 40, borderRadius: 4 },
  gridHead: { flex: 1, textAlign: "center", ...typography.caption, color: colors.textMuted, fontWeight: "600", marginBottom: 4 },
  hour: { position: "absolute", ...typography.caption, color: colors.textMuted },
  gridCol: { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: colors.borderLight },
  gridBlock: { position: "absolute", left: 1, right: 1, borderRadius: 6, padding: 3, overflow: "hidden" },
  busyBlock: { backgroundColor: colors.borderLight },
  gridText: { fontSize: 11, lineHeight: 13, color: colors.textPrimary, fontWeight: "600" },
});
