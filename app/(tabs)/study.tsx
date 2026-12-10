// Study: the day's blocks or the week grid, coloured by course; the weakest
// course with its reasons; what is due for review; and the way to everything
// else in Study mode.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Card, Chip, SectionTitle, WeekStrip, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { getCourses, getErrors, getEvents, getPractice } from "../../lib/study/db";
import { addDaysKey, expand, minutesOf, toDateKey, nowMs } from "../../lib/study/recurrence";
import { accuracyOf, rankWeakness, type Weakness } from "../../lib/study/score";
import { refreshStudyAlerts } from "../../lib/study/alerts";
import { phoneEvents, type PhoneEvent } from "../../lib/study/calendar-sync";
import { startOfWeek } from "../../lib/planner/schedule";
import { CATEGORY_LABELS, type Block, type Course, type StudyEvent } from "../../lib/study/types";
import { colors, radii, spacing, typography } from "../../lib/theme";
import { useTabBarSpace } from "../../lib/ui/tab-bar";

const HOUR_PX = 44;
const FIRST_HOUR = 7;
const LAST_HOUR = 23;

const ACTIONS: { label: string; icon: React.ComponentProps<typeof Ionicons>["name"]; href: string }[] = [
  { label: "Courses", icon: "school-outline", href: "/study/courses" },
  { label: "Add timetable", icon: "add-circle-outline", href: "/study/import" },
  { label: "Exam plan", icon: "calendar-outline", href: "/study/plan" },
  { label: "Day types", icon: "layers-outline", href: "/study/day-types" },
  { label: "Error log", icon: "alert-circle-outline", href: "/study/review" },
  { label: "Weekly review", icon: "stats-chart-outline", href: "/study/review?weekly=1" },
  { label: "Study settings", icon: "options-outline", href: "/study/settings" },
];

export default function StudyScreen() {
  const router = useRouter();
  const bottom = useTabBarSpace();
  const [mode, setMode] = useState<"day" | "week">("day");
  const [day, setDay] = useState(new Date());
  const [courses, setCourses] = useState<Course[]>([]);
  const [events, setEvents] = useState<StudyEvent[]>([]);
  const [weak, setWeak] = useState<Weakness[]>([]);
  const [due, setDue] = useState(0);

  const load = useCallback(() => {
    void (async () => {
      const [cs, evs, errs, practice] = await Promise.all([getCourses(), getEvents(), getErrors({ open: true }), getPractice()]);
      setCourses(cs);
      setEvents(evs);
      const now = nowMs();
      setDue(errs.filter((e) => e.dueAt <= now).length);
      setWeak(
        rankWeakness(
          cs.map((c) => ({
            id: c.id,
            label: c.code,
            confidence: c.confidence,
            accuracies: practice.filter((p) => p.courseId === c.id).map(accuracyOf).filter((a): a is number => a !== null),
            openErrors: errs.filter((e) => e.courseId === c.id).length,
            examAt: c.examAt,
          })),
          now,
        ),
      );
      // Tops up the next 14 days of alerts.
      void refreshStudyAlerts().catch(() => {});
    })().catch(() => {});
  }, []);
  useFocusEffect(load);

  const byCourse = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const byEvent = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const weekStart = toDateKey(startOfWeek(day));
  const dayKey = toDateKey(day);
  const blocks = useMemo(
    () => (mode === "day" ? expand(events, dayKey, dayKey) : expand(events, weekStart, addDaysKey(weekStart, 6))),
    [events, mode, dayKey, weekStart],
  );
  // Phone and Google calendar events, shown grey as busy time. Only read if
  // calendar access was already given (no prompt from here).
  const [busy, setBusy] = useState<PhoneEvent[]>([]);
  useEffect(() => {
    if (mode !== "week") return;
    let live = true;
    void phoneEvents(new Date(`${weekStart}T00:00:00`), new Date(`${addDaysKey(weekStart, 6)}T23:59:59`))
      .then((e) => live && setBusy(e.filter((x) => !x.allDay)))
      .catch(() => {});
    return () => void (live = false);
  }, [mode, weekStart]);
  const weekMarks = useMemo(() => new Set(expand(events, weekStart, addDaysKey(weekStart, 6)).map((b) => b.date)), [events, weekStart]);
  const colourOf = (b: Block) => byCourse.get(byEvent.get(b.eventId)?.courseId ?? "")?.colour ?? colors.accent;
  const open = (b: Block) => router.push(`/study/event?id=${b.eventId}&date=${b.date}`);
  const weakest = weak[0] && weak[0].score > 0 ? weak[0] : null;

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { paddingBottom: bottom + spacing.lg, gap: spacing.sm }]}>
        <View style={styles.toggle}>
          <Chip label="Day" selected={mode === "day"} onPress={() => setMode("day")} />
          <Chip label="Week" selected={mode === "week"} onPress={() => setMode("week")} />
          <View style={{ flex: 1 }} />
          <TouchableOpacity onPress={() => router.push(`/study/event?date=${dayKey}`)} accessibilityRole="button" accessibilityLabel="Add a block" style={styles.add}>
            <Ionicons name="add" size={26} color={colors.onAccent} />
          </TouchableOpacity>
        </View>
        <WeekStrip selected={day} onSelect={setDay} marks={(d) => weekMarks.has(toDateKey(d))} />

        {courses.length === 0 && (
          <Card style={{ gap: spacing.sm }}>
            <Text style={styles.title}>Set up your semester</Text>
            <Text style={kit.muted}>Add your courses and timetable. You can say it, type it, or import a PDF or a photo.</Text>
            <View style={kit.chips}>
              <Chip label="Add courses" onPress={() => router.push("/study/courses")} />
              <Chip label="Add timetable" onPress={() => router.push("/study/import")} />
            </View>
          </Card>
        )}

        {mode === "day" ? (
          <>
            {blocks.length === 0 && courses.length > 0 && <Text style={kit.muted}>Nothing on this day. Tap + to add a block.</Text>}
            {blocks.map((b) => {
              const e = byEvent.get(b.eventId)!;
              const c = byCourse.get(e.courseId ?? "");
              return (
                <TouchableOpacity key={`${b.eventId}${b.startMs}`} onPress={() => open(b)} style={[styles.block, { borderLeftColor: colourOf(b) }]} accessibilityRole="button" accessibilityLabel={`${e.title}, ${b.start} to ${b.end}`}>
                  <Text style={styles.time}>{b.start}{"\n"}{b.end}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.title}>{e.title}</Text>
                    <Text style={kit.muted}>{[c?.code && !e.title.includes(c.code) ? c.code : "", CATEGORY_LABELS[e.category], e.location].filter(Boolean).join(" · ")}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              );
            })}
          </>
        ) : (
          <WeekGrid weekStart={weekStart} busy={busy} blocks={blocks} colourOf={colourOf} titleOf={(b) => byEvent.get(b.eventId)?.title ?? ""} onOpen={open} />
        )}

        {weakest && (
          <Card style={{ gap: 4 }}>
            <Text style={kit.fieldLabel}>Weakest course right now</Text>
            <Text style={styles.title}>{byCourse.get(weakest.id)?.code} · {byCourse.get(weakest.id)?.title}</Text>
            <Text style={kit.muted}>{weakest.reasons.join(", ")}.</Text>
            <TouchableOpacity onPress={() => router.push(`/study/course?id=${weakest.id}`)} accessibilityRole="button" style={styles.linkRow}>
              <Text style={kit.link}>Open course</Text>
            </TouchableOpacity>
          </Card>
        )}
        {due > 0 && (
          <TouchableOpacity onPress={() => router.push("/study/review")} accessibilityRole="button">
            <Card style={styles.dueCard}>
              <Ionicons name="refresh-circle" size={28} color={colors.accent} />
              <Text style={[styles.title, { flex: 1 }]}>{due} error{due === 1 ? "" : "s"} due for review</Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Card>
          </TouchableOpacity>
        )}

        <SectionTitle>Study</SectionTitle>
        <View style={styles.grid}>
          {ACTIONS.map((a) => (
            <TouchableOpacity key={a.href} onPress={() => router.push(a.href as never)} style={styles.tile} accessibilityRole="button" accessibilityLabel={a.label}>
              <Ionicons name={a.icon} size={24} color={colors.accent} />
              <Text style={styles.tileText}>{a.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {courses.length > 0 && (
          <>
            <SectionTitle>Courses</SectionTitle>
            {courses.map((c) => (
              <TouchableOpacity key={c.id} onPress={() => router.push(`/study/course?id=${c.id}`)} style={[styles.block, { borderLeftColor: c.colour }]} accessibilityRole="button">
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{c.code}</Text>
                  <Text style={kit.muted} numberOfLines={1}>{c.title || "No title yet"}{c.examAt ? ` · exam ${new Date(c.examAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : ""}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            ))}
          </>
        )}
      </ScrollView>
    </GlassScreen>
  );
}

function WeekGrid({ weekStart, busy, blocks, colourOf, titleOf, onOpen }: { weekStart: string; busy: PhoneEvent[]; blocks: Block[]; colourOf: (b: Block) => string; titleOf: (b: Block) => string; onOpen: (b: Block) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => addDaysKey(weekStart, i));
  const today = toDateKey(new Date());
  return (
    <Card style={{ padding: spacing.sm }}>
      <View style={{ flexDirection: "row" }}>
        <View style={{ width: 30 }} />
        {days.map((d) => (
          <Text key={d} style={[styles.gridHead, d === today && { color: colors.accent }]}>
            {new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "narrow" })}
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
                  <View key={e.id} style={[styles.gridBlock, styles.busyBlock, { top, height: Math.min(len, Math.max(0, (LAST_HOUR - FIRST_HOUR) * HOUR_PX - top)) }]} accessible accessibilityLabel={`Busy in your calendar: ${e.title}`}>
                    <Text style={[styles.gridText, { color: colors.textSecondary }]} numberOfLines={2}>{e.title}</Text>
                  </View>
                );
              })}
            {blocks
              .filter((b) => b.date === d)
              .map((b) => {
                const top = Math.max(0, (minutesOf(b.start) / 60 - FIRST_HOUR) * HOUR_PX);
                const len = Math.max(18, ((b.endMs - b.startMs) / 3_600_000) * HOUR_PX - 2);
                return (
                  <TouchableOpacity
                    key={`${b.eventId}${b.startMs}`}
                    onPress={() => onOpen(b)}
                    accessibilityRole="button"
                    accessibilityLabel={`${titleOf(b)}, ${b.start} to ${b.end}`}
                    style={[styles.gridBlock, { top, height: Math.min(len, (LAST_HOUR - FIRST_HOUR) * HOUR_PX - top), backgroundColor: colourOf(b) }]}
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
  toggle: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  add: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  block: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md, minHeight: 56, borderLeftWidth: 5 },
  time: { ...typography.footnote, color: colors.textSecondary, width: 44, fontVariant: ["tabular-nums"] },
  title: { ...typography.headline, color: colors.textPrimary },
  linkRow: { minHeight: 44, justifyContent: "center" },
  dueCard: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  tile: { width: "31%", flexGrow: 1, minHeight: 80, backgroundColor: colors.surface, borderRadius: radii.lg, alignItems: "center", justifyContent: "center", gap: 6, padding: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderLight },
  tileText: { ...typography.footnote, color: colors.textPrimary, fontWeight: "600", textAlign: "center" },
  gridHead: { flex: 1, textAlign: "center", ...typography.caption, color: colors.textMuted, fontWeight: "600", marginBottom: 4 },
  hour: { position: "absolute", ...typography.caption, color: colors.textMuted },
  gridCol: { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: colors.borderLight },
  gridBlock: { position: "absolute", left: 1, right: 1, borderRadius: 4, padding: 2, overflow: "hidden" },
  busyBlock: { backgroundColor: colors.borderLight, opacity: 0.8 },
  gridText: { fontSize: 9, lineHeight: 11, color: "#FFFFFF", fontWeight: "600" },
});
