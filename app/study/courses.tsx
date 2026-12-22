// Semesters and their courses. Courses are added by voice or typing ("CSC201
// Data Structures 3 units"). When a semester ends, archiving it hides its
// courses and timetable but keeps everything.

import { useCallback, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { v4 as uuid } from "uuid";
import { Button, Card, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { VoiceButton } from "../../components/VoiceButton";
import { currentSemester, getCourses, getSemesters, newCourse, saveSemester } from "../../lib/study/db";
import { parseCourses } from "../../lib/study/parse";
import { refreshStudyAlerts } from "../../lib/study/alerts";
import { toDateKey, nowMs } from "../../lib/study/recurrence";
import type { Course, Semester } from "../../lib/study/types";
import { tx } from "../../lib/ui/tr";
import { colors, radii, spacing, typography } from "../../lib/theme";

export default function CoursesScreen() {
  const router = useRouter();
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [text, setText] = useState("");
  const [semName, setSemName] = useState("");

  const load = useCallback(() => {
    void (async () => {
      await currentSemester();
      setSemesters(await getSemesters());
      setCourses(await getCourses(true));
    })().catch(() => {});
  }, []);
  useFocusEffect(load);

  const drafts = parseCourses(text);

  const addCourses = async () => {
    for (const d of drafts) await newCourse(d);
    setText("");
    load();
  };

  const toggleArchive = (s: Semester) => {
    const go = async () => {
      await saveSemester({ ...s, archived: !s.archived, endsOn: s.archived ? s.endsOn : s.endsOn ?? toDateKey(new Date()) });
      await refreshStudyAlerts().catch(() => 0);
      load();
    };
    if (s.archived) return void go();
    Alert.alert(tx("Archive {0}?", s.name), tx("Its courses and timetable are hidden and their alerts stop. Notes, questions and errors are kept; you can bring it back any time."), [
      { text: tx("Cancel"), style: "cancel" },
      { text: tx("Archive"), onPress: () => void go() },
    ]);
  };

  const newSemester = async () => {
    if (!semName.trim()) return;
    // Starting a new semester archives the open ones.
    for (const s of semesters.filter((x) => !x.archived)) await saveSemester({ ...s, archived: true, endsOn: s.endsOn ?? toDateKey(new Date()) });
    await saveSemester({ id: uuid(), name: semName.trim().slice(0, 60), startsOn: toDateKey(new Date()), endsOn: null, archived: false, createdAt: nowMs() });
    setSemName("");
    await refreshStudyAlerts().catch(() => 0);
    load();
  };

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <SectionTitle>{tx("Add courses")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.muted}>{tx("Say or type one course per line: code, title and units.")}</Text>
          <View style={styles.inputRow}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={tx("CSC201 Data Structures 3 units\nMTH101 Calculus I 4 units")}
              placeholderTextColor={colors.textPlaceholder}
              style={[kit.input, styles.flex, { minHeight: 90, textAlignVertical: "top" }]}
              multiline
              autoCapitalize="characters"
              accessibilityLabel={tx("Courses, one per line")}
            />
            <VoiceButton onTranscript={(t) => setText((p) => (p ? `${p}\n${t}` : t))} />
          </View>
          {drafts.length > 0 && <Text style={kit.summary}>{drafts.map((d) => `${d.code}${d.credits ? ` (${d.credits})` : ""}`).join(", ")}</Text>}
          {text.trim().length > 0 && drafts.length === 0 && <Text style={kit.muted}>{tx("No course code found yet, for example CSC201.")}</Text>}
          <Button label={drafts.length ? tx("Add {0} course{1}", drafts.length, drafts.length === 1 ? "" : "s") : tx("Add courses")} onPress={addCourses} disabled={!drafts.length} />
        </Card>

        {semesters.map((s) => {
          const list = courses.filter((c) => c.semesterId === s.id);
          return (
            <View key={s.id} style={{ gap: spacing.sm }}>
              <SectionTitle action={{ label: s.archived ? tx("Bring back") : tx("Archive"), onPress: () => toggleArchive(s) }}>
                {`${s.name}${s.archived ? tx(" (archived)") : ""}`}
              </SectionTitle>
              {list.length === 0 && <Text style={kit.muted}>{tx("No courses.")}</Text>}
              {list.map((c) => (
                <TouchableOpacity key={c.id} onPress={() => router.push(`/study/course?id=${c.id}`)} style={[styles.row, { borderLeftColor: c.colour }, s.archived && { opacity: 0.6 }]} accessibilityRole="button">
                  <View style={styles.flex}>
                    <Text style={styles.name}>{c.code}</Text>
                    <Text style={kit.muted} numberOfLines={1}>{[c.title, c.credits ? `${c.credits} units` : "", `confidence ${c.confidence}/5`].filter(Boolean).join(" · ")}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              ))}
            </View>
          );
        })}

        <SectionTitle>{tx("New semester")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.muted}>{tx("Starting a new semester archives the current one.")}</Text>
          <TextInput value={semName} onChangeText={setSemName} placeholder={tx("e.g. 2026/27 second semester")} placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel={tx("Semester name")} maxLength={60} />
          <Button label={tx("Start semester")} kind="secondary" onPress={newSemester} disabled={!semName.trim()} />
        </Card>
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  inputRow: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md, minHeight: 56, borderLeftWidth: 5 },
  name: { ...typography.headline, color: colors.textPrimary },
});
