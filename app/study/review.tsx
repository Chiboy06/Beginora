// The error log with spaced review, the daily "Mistakes to retry"
// and the "Weekly review": errors due today, the formula sheets that go with
// them, tomorrow's blocks, and (weekly) how the week went per course.

import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Chip, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { deleteError, getCourses, getErrors, getEvents, getLogs, getNotes, getPractice, logError, saveError } from "../../lib/study/db";
import { accuracyOf, nextReview, rankWeakness } from "../../lib/study/score";
import { addDaysKey, expand, toDateKey, nowMs } from "../../lib/study/recurrence";
import { prefs } from "../../lib/store/prefs";
import type { Block, Course, Mark, StudyError, StudyEvent, StudyNote } from "../../lib/study/types";
import { locale, tx } from "../../lib/ui/tr";
import { colors, radii, spacing, typography } from "../../lib/theme";

interface WeekRow { id: string; code: string; minutes: number; marked: number; accuracy: number | null; added: number; resolved: number; why: string }

export default function ReviewScreen() {
  const { courseId, weekly } = useLocalSearchParams<{ courseId?: string; weekly?: string }>();
  const router = useRouter();
  const [courses, setCourses] = useState<Course[]>([]);
  const [errors, setErrors] = useState<StudyError[]>([]);
  const [sheets, setSheets] = useState<StudyNote[]>([]);
  const [tomorrow, setTomorrow] = useState<{ block: Block; ev: StudyEvent }[]>([]);
  const [week, setWeek] = useState<WeekRow[]>([]);
  const [shown, setShown] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [pick, setPick] = useState<string | null>(courseId ?? null);
  const [now, setNow] = useState(0);

  const load = useCallback(() => {
    void (async () => {
      setNow(nowMs());
      const cs = await getCourses();
      setCourses(cs);
      const all = await getErrors(courseId ? { courseId } : {});
      setErrors(all);
      const notes = await getNotes();
      const dueCourses = new Set(all.filter((e) => !e.resolved && e.dueAt <= nowMs()).map((e) => e.courseId));
      setSheets(notes.filter((n) => n.kind === "formula" && dueCourses.has(n.courseId)));
      const events = await getEvents();
      const t = addDaysKey(toDateKey(new Date()), 1);
      setTomorrow(expand(events, t, t).map((block) => ({ block, ev: events.find((e) => e.id === block.eventId)! })));
      if (weekly) {
        const since = nowMs() - 7 * 86_400_000;
        const [logs, practice] = await Promise.all([getLogs(toDateKey(new Date(since))), getPractice()]);
        const ranks = rankWeakness(
          cs.map((c) => ({
            id: c.id, label: c.code, confidence: c.confidence,
            accuracies: practice.filter((p) => p.courseId === c.id).map(accuracyOf).filter((a): a is number => a !== null),
            openErrors: all.filter((e) => e.courseId === c.id && !e.resolved).length, examAt: c.examAt,
          })),
          nowMs(),
        );
        setWeek(
          ranks.map((r) => {
            const c = cs.find((x) => x.id === r.id)!;
            const marked = practice.filter((p) => p.courseId === c.id && (p.markedAt ?? 0) >= since);
            const acc = marked.map(accuracyOf).filter((a): a is number => a !== null);
            return {
              id: c.id,
              code: c.code,
              minutes: logs.filter((l) => l.courseId === c.id).reduce((a, l) => a + l.minutes, 0),
              marked: marked.length,
              accuracy: acc.length ? acc.reduce((a, b) => a + b, 0) / acc.length : null,
              added: all.filter((e) => e.courseId === c.id && e.createdAt >= since).length,
              resolved: all.filter((e) => e.courseId === c.id && e.resolved).length,
              why: r.reasons.join(", "),
            };
          }),
        );
      }
    })().catch(() => {});
  }, [courseId, weekly]);
  useFocusEffect(load);

  const code = (id: string) => courses.find((c) => c.id === id)?.code ?? "";
  const due = errors.filter((e) => !e.resolved && e.dueAt <= now);
  const later = errors.filter((e) => !e.resolved && e.dueAt > now);

  const mark = async (e: StudyError, m: Mark) => {
    const s = nextReview(e, m, prefs.studyReviewMode, nowMs());
    await saveError({ ...e, ...s });
    setShown(null);
    load();
  };

  const add = async () => {
    if (!text.trim() || !pick) return;
    await logError({ courseId: pick, text: text.trim() });
    setText("");
    load();
  };

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: weekly ? tx("Weekly review") : courseId ? tx("{0} errors", code(courseId)) : tx("Mistakes to retry") }} />
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        {weekly && (
          <>
            <SectionTitle>{tx("Your week")}</SectionTitle>
            {week.length === 0 && <Text style={kit.muted}>{tx("No courses yet.")}</Text>}
            {week.map((w, i) => (
              <Card key={w.id} style={{ gap: 2 }}>
                <Text style={styles.title}>{i === 0 && w.why ? tx("Weakest: ") : ""}{w.code}</Text>
                <Text style={kit.muted}>
                  {w.minutes} {tx("min logged ·")} {w.marked} {tx("questions marked")}{w.accuracy !== null ? ` (${Math.round(w.accuracy * 100)}%)` : ""} · {w.added} {tx("new errors ·")} {w.resolved} {tx("errors fixed so far")}
                </Text>
                {w.why ? <Text style={kit.muted}>{tx("Why:")} {w.why}.</Text> : null}
              </Card>
            ))}
            <Button label={tx("Plan the coming weeks")} kind="secondary" icon="calendar-outline" onPress={() => router.push("/study/plan")} />
          </>
        )}

        <SectionTitle>{tx("Due for review ({0})", due.length)}</SectionTitle>
        <Text style={kit.muted}>{tx("Say the answer or fix in your head, then check.")}</Text>
        {due.length === 0 && <Text style={kit.muted}>{tx("Nothing due.")}</Text>}
        {due.map((e) => (
          <Card key={e.id} style={{ gap: spacing.sm }}>
            <Text style={kit.fieldLabel}>{code(e.courseId)}{e.topic ? ` · ${e.topic}` : ""}</Text>
            <Text style={styles.text}>{e.text}</Text>
            {shown === e.id ? (
              <View style={styles.row}>
                <Button label={tx("Missed")} kind="secondary" onPress={() => void mark(e, "missed")} style={styles.flex} />
                <Button label={tx("Partly")} kind="secondary" onPress={() => void mark(e, "partly")} style={styles.flex} />
                <Button label={tx("Got it")} onPress={() => void mark(e, "got")} style={styles.flex} />
              </View>
            ) : (
              <Button label={tx("I've tried it")} kind="secondary" onPress={() => setShown(e.id)} />
            )}
          </Card>
        ))}

        {sheets.length > 0 && (
          <>
            <SectionTitle>{tx("Formula sheets")}</SectionTitle>
            {sheets.map((n) => (
              <TouchableOpacity key={n.id} onPress={() => router.push(`/study/note?id=${n.id}`)} style={styles.item} accessibilityRole="button">
                <Ionicons name="calculator-outline" size={22} color={colors.accent} />
                <Text style={[styles.text, styles.flex]}>{code(n.courseId)} · {n.title || tx("Formula sheet")}</Text>
              </TouchableOpacity>
            ))}
          </>
        )}

        {!courseId && (
          <>
            <SectionTitle action={{ label: tx("Add block"), onPress: () => router.push(`/study/event?date=${addDaysKey(toDateKey(new Date()), 1)}`) }}>{tx("Plan tomorrow")}</SectionTitle>
            {tomorrow.length === 0 && <Text style={kit.muted}>{tx("Nothing planned for tomorrow yet.")}</Text>}
            {tomorrow.map(({ block, ev }) => (
              <TouchableOpacity key={`${block.eventId}${block.startMs}`} onPress={() => router.push(`/study/event?id=${ev.id}&date=${block.date}`)} style={styles.item} accessibilityRole="button">
                <Text style={styles.time}>{block.start}</Text>
                <Text style={[styles.text, styles.flex]}>{ev.title}</Text>
              </TouchableOpacity>
            ))}
          </>
        )}

        <SectionTitle>{tx("Log an error")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <View style={kit.chips}>
            {courses.map((c) => (
              <Chip key={c.id} label={c.code} selected={pick === c.id} onPress={() => setPick(c.id)} />
            ))}
          </View>
          <TextInput value={text} onChangeText={setText} placeholder={tx("What went wrong, or the concept to fix")} placeholderTextColor={colors.textPlaceholder} style={kit.input} multiline accessibilityLabel={tx("Error")} />
          <Button label={tx("Add to error log")} kind="secondary" onPress={() => void add()} disabled={!text.trim() || !pick} />
        </Card>

        {later.length > 0 && (
          <>
            <SectionTitle>{tx("Coming up ({0})", later.length)}</SectionTitle>
            {later.map((e) => (
              <View key={e.id} style={styles.item}>
                <Text style={[styles.text, styles.flex]} numberOfLines={2}>{code(e.courseId)} · {e.text}</Text>
                <Text style={kit.muted}>{new Date(e.dueAt).toLocaleDateString(locale(), { day: "numeric", month: "short" })}</Text>
                <TouchableOpacity onPress={() => void deleteError(e.id).then(load)} accessibilityRole="button" accessibilityLabel={tx("Delete error")} style={styles.icon}>
                  <Ionicons name="close" size={18} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  title: { ...typography.headline, color: colors.textPrimary },
  text: { ...typography.body, color: colors.textPrimary },
  time: { ...typography.footnote, color: colors.textSecondary, width: 48 },
  item: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md, minHeight: 52 },
  icon: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
});
