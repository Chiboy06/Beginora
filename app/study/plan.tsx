// The exam plan: pick a date range (up to the exams), see every block the
// generator fills from your day types, remove what you don't want, then save.

import { useEffect, useMemo, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { getCourses, getDayAssignments, getDayTypes, getErrors, getPractice, makeEvent, saveEvents } from "../../lib/study/db";
import { generatePlan, type PlanItem } from "../../lib/study/plan";
import { accuracyOf, rankWeakness } from "../../lib/study/score";
import { addDaysKey, pad, toDateKey, weekdayOf, nowMs } from "../../lib/study/recurrence";
import { askForStudyAlerts, refreshStudyAlerts } from "../../lib/study/alerts";
import { phoneEvents } from "../../lib/study/calendar-sync";
import { prefs } from "../../lib/store/prefs";
import { DEFAULT_ALERTS, type Course, type DayType } from "../../lib/study/types";
import { locale, tx } from "../../lib/ui/tr";
import { colors, radii, spacing, typography } from "../../lib/theme";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default function PlanScreen() {
  const router = useRouter();
  const today = toDateKey(new Date());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDaysKey(today, 27));
  const [courses, setCourses] = useState<Course[]>([]);
  const [types, setTypes] = useState<DayType[]>([]);
  const [assign, setAssign] = useState<Record<string, string>>({});
  const [items, setItems] = useState<PlanItem[] | null>(null);

  useEffect(() => {
    void (async () => {
      const [cs, ts, as, errs, practice] = await Promise.all([getCourses(), getDayTypes(), getDayAssignments(), getErrors({ open: true }), getPractice()]);
      // Weakest first: the generator gives it the extra slots.
      const order = rankWeakness(
        cs.map((c) => ({
          id: c.id,
          label: c.code,
          confidence: c.confidence,
          accuracies: practice.filter((p) => p.courseId === c.id).map(accuracyOf).filter((a): a is number => a !== null),
          openErrors: errs.filter((e) => e.courseId === c.id).length,
          examAt: c.examAt,
        })),
        nowMs(),
      ).map((w) => w.id);
      setCourses(order.map((id) => cs.find((c) => c.id === id)!));
      setTypes(ts);
      setAssign(as);
      const lastExam = cs.map((c) => c.examAt).filter((x): x is number => !!x).sort((a, b) => b - a)[0];
      if (lastExam && lastExam > nowMs()) setTo(toDateKey(new Date(lastExam)));
    })().catch(() => {});
  }, []);

  const byType = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);
  const code = (id: string | null) => courses.find((c) => c.id === id);

  const make = async () => {
    if (!DATE.test(from) || !DATE.test(to) || to < from) return Alert.alert(tx("Dates"), tx("Use the form 2026-12-01, with the end after the start."));
    if (!courses.length) return Alert.alert(tx("No courses"), tx("Add your courses first."));
    // Phone and Google calendar events, if calendar access was given: study
    // blocks are not planned on top of them.
    const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const busy = (await phoneEvents(new Date(`${from}T00:00:00`), new Date(`${to}T23:59:59`)).catch(() => []))
      .filter((e) => !e.allDay)
      .map((e) => ({ date: toDateKey(new Date(e.startMs)), start: hm(new Date(e.startMs)), end: toDateKey(new Date(e.endMs)) === toDateKey(new Date(e.startMs)) ? hm(new Date(e.endMs)) : "23:59" }));
    setItems(
      generatePlan({
        busy,
        from,
        to,
        courses: courses.map((c) => ({ id: c.id, code: c.code, topics: c.topics, examDate: c.examAt ? toDateKey(new Date(c.examAt)) : null })),
        dayTypeFor: (d) => byType.get(assign[d] ?? assign[`w${weekdayOf(d)}`]) ?? null,
      }),
    );
  };

  const save = async () => {
    if (!items?.length) return;
    await saveEvents(
      items.map((p) =>
        makeEvent({
          title: p.title,
          category: p.category,
          courseId: p.courseId,
          rules: [{ days: [weekdayOf(p.date)], start: p.start, end: p.end }],
          startDate: p.date,
          endDate: p.date,
          alerts: DEFAULT_ALERTS[p.category],
          checklist: p.category === "study" ? prefs.studyChecklist : [],
        }),
      ),
    );
    await askForStudyAlerts();
    await refreshStudyAlerts().catch(() => 0);
    router.back();
  };

  const dates = items ? [...new Set(items.map((i) => i.date))] : [];

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: spacing.sm }}>
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text style={kit.fieldLabel}>{tx("From")}</Text>
              <TextInput value={from} onChangeText={setFrom} style={kit.input} accessibilityLabel={tx("Plan from")} />
            </View>
            <View style={styles.flex}>
              <Text style={kit.fieldLabel}>{tx("To")}</Text>
              <TextInput value={to} onChangeText={setTo} style={kit.input} accessibilityLabel={tx("Plan to")} />
            </View>
          </View>
          <Text style={kit.muted}>
            {tx("Uses your day types for each date, each course's topics and exam date, and gives your weakest course (")}{courses[0]?.code ?? tx("none yet")}{tx(") extra slots near the end.")}
          </Text>
          <View style={styles.row}>
            <Button label={tx("Make plan")} onPress={() => void make()} style={styles.flex} />
            <Button label={tx("Day types")} kind="secondary" onPress={() => router.push("/study/day-types")} />
          </View>
        </Card>

        {items && items.length === 0 && <Text style={kit.muted}>{tx("No blocks: check that your weekdays have day types with blocks.")}</Text>}
        {dates.map((d) => (
          <View key={d} style={{ gap: spacing.xs }}>
            <SectionTitle>{new Date(`${d}T12:00:00`).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "short" })}</SectionTitle>
            {items!.filter((i) => i.date === d).map((i) => (
              <View key={`${i.date}${i.start}`} style={[styles.item, { borderLeftColor: code(i.courseId)?.colour ?? colors.accent }]}>
                <Text style={styles.time}>{i.start}–{i.end}</Text>
                <Text style={[styles.text, styles.flex]}>{i.title}</Text>
                <TouchableOpacity onPress={() => setItems(items!.filter((x) => x !== i))} accessibilityRole="button" accessibilityLabel={tx("Remove {0}", i.title)} style={styles.icon}>
                  <Ionicons name="close" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        ))}
        {items && items.length > 0 && <Button label={tx("Save {0} blocks", items.length)} onPress={() => void save()} />}
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-end" },
  item: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.md, paddingLeft: spacing.md, borderLeftWidth: 4, minHeight: 48 },
  time: { ...typography.footnote, color: colors.textSecondary, width: 84, fontVariant: ["tabular-nums"] },
  text: { ...typography.subheadline, color: colors.textPrimary },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
