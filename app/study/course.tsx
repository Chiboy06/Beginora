// One course: its details, confidence, exam date, synopsis topics, notes,
// practice and error log.

import { useCallback, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Chip, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { VoiceButton } from "../../components/VoiceButton";
import { deleteCourse, getCourse, getCourses, getErrors, getNotes, getPractice, saveCourse } from "../../lib/study/db";
import { parseTopics } from "../../lib/study/parse";
import { accuracyOf } from "../../lib/study/score";
import { refreshStudyAlerts } from "../../lib/study/alerts";
import { pad } from "../../lib/study/recurrence";
import type { Course, StudyNote } from "../../lib/study/types";
import { colors, radii, spacing, typography } from "../../lib/theme";

function examText(ms: number | null): string {
  if (!ms) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// "2027-01-15 09:00" or "2027-01-15" (9 am).
function parseExam(s: string): number | null | undefined {
  if (!s.trim()) return null;
  const m = s.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2})[:.](\d{2}))?$/);
  if (!m) return undefined;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 9), Number(m[5] ?? 0)).getTime();
  return Number.isNaN(t) ? undefined : t;
}

export default function CourseScreen() {
  const params = useLocalSearchParams<{ id?: string; code?: string }>();
  const router = useRouter();
  const [course, setCourse] = useState<Course | null>(null);
  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [stats, setStats] = useState({ questions: 0, accuracy: null as number | null, errors: 0 });
  const [synopsis, setSynopsis] = useState("");
  const [exam, setExam] = useState("");

  const load = useCallback(() => {
    void (async () => {
      // Voice opens a course by its code: "open my CSC201 notes".
      const c = params.id ? await getCourse(params.id) : (await getCourses()).find((x) => x.code === params.code) ?? null;
      setCourse(c);
      if (!c) return;
      const id = c.id;
      setExam(examText(c.examAt));
      setNotes(await getNotes(id));
      const practice = await getPractice(id);
      const acc = practice.map(accuracyOf).filter((a): a is number => a !== null).slice(0, 20);
      setStats({
        questions: practice.length,
        accuracy: acc.length ? acc.reduce((a, b) => a + b, 0) / acc.length : null,
        errors: (await getErrors({ courseId: id, open: true })).length,
      });
    })().catch(() => {});
  }, [params.id, params.code]);
  useFocusEffect(load);

  if (!course) return <GlassScreen><Text style={[kit.muted, kit.screenPad]}>Loading…</Text></GlassScreen>;

  const update = (patch: Partial<Course>) => {
    const next = { ...course, ...patch };
    setCourse(next);
    void saveCourse(next);
  };

  const addTopics = () => {
    const t = parseTopics(synopsis);
    if (!t.length) return;
    update({ topics: [...new Set([...course.topics, ...t])] });
    setSynopsis("");
  };

  const saveExam = () => {
    const at = parseExam(exam);
    if (at === undefined) return Alert.alert("Exam date", "Use the form 2027-01-15 09:00.");
    update({ examAt: at });
  };

  const remove = () =>
    Alert.alert(`Delete ${course.code}?`, "This deletes its notes, questions, errors and timetable for good. To keep them, archive the semester instead.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => void deleteCourse(course.id).then(() => refreshStudyAlerts().catch(() => 0)).then(() => router.back()),
      },
    ]);

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: course.code }} />
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.fieldLabel}>Title</Text>
          <TextInput defaultValue={course.title} onEndEditing={(e) => update({ title: e.nativeEvent.text.trim().slice(0, 100) })} placeholder="Course title" placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel="Course title" />
          <Text style={kit.fieldLabel}>Units</Text>
          <TextInput defaultValue={course.credits?.toString() ?? ""} onEndEditing={(e) => update({ credits: Number(e.nativeEvent.text) || null })} keyboardType="decimal-pad" placeholder="3" placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel="Units" />
          <Text style={kit.fieldLabel}>Where</Text>
          <View style={kit.chips}>
            <Chip label="In person" selected={course.mode === "in_person"} onPress={() => update({ mode: "in_person" })} />
            <Chip label="Online" selected={course.mode === "online"} onPress={() => update({ mode: "online" })} />
          </View>
          <TextInput defaultValue={course.location ?? ""} onEndEditing={(e) => update({ location: e.nativeEvent.text.trim() || null })} placeholder={course.mode === "online" ? "Link or platform" : "Room or building"} placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel="Location" />
          <Text style={kit.fieldLabel}>How confident are you?</Text>
          <View style={kit.chips}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Chip key={n} label={String(n)} selected={course.confidence === n} onPress={() => update({ confidence: n })} />
            ))}
          </View>
          <Text style={kit.muted}>1 is lost, 5 is ready for the exam.</Text>
          <Text style={kit.fieldLabel}>Exam</Text>
          <View style={styles.rowGap}>
            <TextInput value={exam} onChangeText={setExam} onEndEditing={saveExam} placeholder="2027-01-15 09:00" placeholderTextColor={colors.textPlaceholder} style={[kit.input, styles.flex]} accessibilityLabel="Exam date and time" />
            <Button label="Save" kind="secondary" onPress={saveExam} />
          </View>
        </Card>

        <SectionTitle>Topics from the synopsis</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          {course.topics.length === 0 && <Text style={kit.muted}>Paste, type or say the course outline; each line or comma becomes a topic.</Text>}
          <View style={kit.chips}>
            {course.topics.map((t) => (
              <Chip key={t} label={`${t}  ✕`} onPress={() => update({ topics: course.topics.filter((x) => x !== t) })} />
            ))}
          </View>
          <View style={styles.rowGap}>
            <TextInput value={synopsis} onChangeText={setSynopsis} placeholder={"1. Limits\n2. Derivatives"} placeholderTextColor={colors.textPlaceholder} style={[kit.input, styles.flex, { minHeight: 70, textAlignVertical: "top" }]} multiline accessibilityLabel="Course outline" />
            <VoiceButton onTranscript={(t) => setSynopsis((p) => (p ? `${p}, ${t}` : t))} />
          </View>
          <Button label="Add topics" kind="secondary" onPress={addTopics} disabled={!synopsis.trim()} />
        </Card>

        <SectionTitle action={{ label: "New note", onPress: () => router.push(`/study/note?courseId=${course.id}`) }}>Notes</SectionTitle>
        {notes.length === 0 && <Text style={kit.muted}>No notes yet. Notes take Markdown, code blocks, $equations$ and your own diagrams.</Text>}
        {notes.map((n) => (
          <TouchableOpacity key={n.id} onPress={() => router.push(`/study/note?id=${n.id}`)} style={styles.row} accessibilityRole="button">
            <Ionicons name={n.kind === "formula" ? "calculator-outline" : "document-text-outline"} size={22} color={colors.accent} />
            <View style={styles.flex}>
              <Text style={styles.name} numberOfLines={1}>{n.title || "Untitled"}</Text>
              <Text style={kit.muted} numberOfLines={1}>{[n.topic, n.images.length ? `${n.images.length} diagram${n.images.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ") || new Date(n.updatedAt).toLocaleDateString()}</Text>
            </View>
          </TouchableOpacity>
        ))}
        <Button label="New formula sheet" kind="quiet" icon="calculator-outline" onPress={() => router.push(`/study/note?courseId=${course.id}&kind=formula`)} />

        <SectionTitle>Practice and errors</SectionTitle>
        <View style={styles.rowGap}>
          <TouchableOpacity style={[styles.stat, styles.flex]} onPress={() => router.push(`/study/practice?courseId=${course.id}`)} accessibilityRole="button">
            <Text style={styles.big}>{stats.questions}</Text>
            <Text style={kit.muted}>questions{stats.accuracy !== null ? ` · ${Math.round(stats.accuracy * 100)}% lately` : ""}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.stat, styles.flex]} onPress={() => router.push(`/study/review?courseId=${course.id}`)} accessibilityRole="button">
            <Text style={styles.big}>{stats.errors}</Text>
            <Text style={kit.muted}>open errors</Text>
          </TouchableOpacity>
        </View>

        <Button label="Flashcards and memory palace" kind="secondary" icon="albums-outline" onPress={() => router.push(`/study/cards?courseId=${course.id}`)} />

        <Button label="Delete course" kind="danger" icon="trash-outline" onPress={remove} style={{ marginTop: spacing.xl }} />
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  rowGap: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md, minHeight: 56 },
  name: { ...typography.headline, color: colors.textPrimary },
  stat: { backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg, minHeight: 80 },
  big: { ...typography.title2, color: colors.textPrimary },
});
