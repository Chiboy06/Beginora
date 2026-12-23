// Practice log for one course: questions the student types, past-paper
// questions marked out of N (for example 5/10), and questions made from the
// notes. Self-marking with Got it / Partly / Missed and how sure they were;
// the model can suggest a mark. Misses and unsure answers go to the error log.

import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { v4 as uuid } from "uuid";
import { Button, Card, Chip, SectionTitle, kit } from "../../components/Kit";
import { MathText } from "../../components/study/MathText";
import { GlassScreen } from "../../components/GlassSurface";
import { VoiceButton } from "../../components/VoiceButton";
import { deletePractice, getCourse, getNotes, getPractice, logError, savePractice } from "../../lib/study/db";
import { generateQuestions, suggestMark } from "../../lib/study/ai";
import { spread } from "../../lib/study/quiz";
import { getCourseChunks } from "../../lib/storage/database";
import { accuracyOf, markFromScore, needsErrorLog } from "../../lib/study/score";
import type { Course, Mark, PracticeItem } from "../../lib/study/types";
import { colors, radii, spacing, typography } from "../../lib/theme";
import { tx } from "../../lib/ui/tr";
import { nowMs } from "../../lib/study/recurrence";

const MARKS: { key: Mark; label: string }[] = [
  { key: "got", label: "Got it" },
  { key: "partly", label: "Partly" },
  { key: "missed", label: "Missed" },
];

export default function PracticeScreen() {
  const { courseId } = useLocalSearchParams<{ courseId: string }>();
  const [course, setCourse] = useState<Course | null>(null);
  const [items, setItems] = useState<PracticeItem[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState({ question: "", solution: "", outOf: "", past: false });

  const load = useCallback(() => {
    void (async () => {
      setCourse(await getCourse(courseId));
      setItems(await getPractice(courseId));
    })().catch(() => {});
  }, [courseId]);
  useFocusEffect(load);

  const add = async () => {
    if (!form.question.trim()) return;
    const outOf = Number(form.outOf) || null;
    await savePractice({
      id: uuid(), courseId, topic: null, question: form.question.trim(), solution: form.solution.trim() || null, answer: null,
      source: form.past ? "past" : "typed", mark: null, sure: null, score: null, outOf, createdAt: nowMs(), markedAt: null, quizId: null, kind: "short", choices: null, cite: null,
    });
    setForm({ question: "", solution: "", outOf: "", past: form.past });
    load();
  };

  const generate = async () => {
    setBusy(tx("Writing questions…"));
    try {
      const notes = await getNotes(courseId);
      const text = notes.map((n) => `${n.title}\n${n.body}\n${n.images.map((i) => i.reading ?? "").join("\n")}`).join("\n\n");
      const source = text.trim() || spread(await getCourseChunks(courseId), 3, items.length).map((c) => c.text).join("\n\n");
      if (!source) return Alert.alert(tx("Nothing to read yet"), tx("Add a file or a note to this course first."));
      const qs = await generateQuestions({ course: course?.code ?? "", topic: null, notes: source });
      for (const q of qs) {
        await savePractice({ id: uuid(), courseId, topic: null, question: q.question, solution: q.solution, answer: null, source: "ai", mark: null, sure: null, score: null, outOf: null, createdAt: nowMs(), markedAt: null, quizId: null, kind: "short", choices: null, cite: null });
      }
      load();
    } catch (e) {
      Alert.alert(tx("Questions"), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const marked = items.map(accuracyOf).filter((a): a is number => a !== null).slice(0, 20);
  const avg = marked.length ? Math.round((marked.reduce((a, b) => a + b, 0) / marked.length) * 100) : null;

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: course ? tx("{0} practice", course.code) : tx("Practice") }} />
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <Text style={kit.sub}>{items.length} {tx("questions")}{avg !== null ? tx(" · {0}% on the last {1} marked", avg, marked.length) : ""}</Text>
        <Button label={tx("Make questions from my notes or files")} icon="sparkles-outline" onPress={() => void generate()} disabled={!!busy} />
        {busy && (
          <View style={styles.row}>
            <ActivityIndicator color={colors.accent} />
            <Text style={kit.muted}>{busy}</Text>
          </View>
        )}

        {items.map((p) => (
          <PracticeRow key={p.id} item={p} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} onChanged={load} />
        ))}

        <SectionTitle>{tx("Add a question")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <View style={kit.chips}>
            <Chip label={tx("My question")} selected={!form.past} onPress={() => setForm({ ...form, past: false })} />
            <Chip label={tx("Past paper")} selected={form.past} onPress={() => setForm({ ...form, past: true })} />
          </View>
          <View style={styles.row}>
            <TextInput value={form.question} onChangeText={(question) => setForm({ ...form, question })} placeholder={tx("Question")} placeholderTextColor={colors.textPlaceholder} style={[kit.input, styles.flex]} multiline accessibilityLabel={tx("Question")} />
            <VoiceButton onTranscript={(t) => setForm((f) => ({ ...f, question: f.question ? `${f.question} ${t}` : t }))} />
          </View>
          <TextInput value={form.solution} onChangeText={(solution) => setForm({ ...form, solution })} placeholder={tx("Worked solution (optional)")} placeholderTextColor={colors.textPlaceholder} style={kit.input} multiline accessibilityLabel={tx("Worked solution")} />
          {form.past && <TextInput value={form.outOf} onChangeText={(outOf) => setForm({ ...form, outOf })} placeholder={tx("Marks available, e.g. 10")} placeholderTextColor={colors.textPlaceholder} keyboardType="number-pad" style={kit.input} accessibilityLabel={tx("Marks available")} />}
          <Button label={tx("Add")} kind="secondary" onPress={() => void add()} disabled={!form.question.trim()} />
        </Card>
      </ScrollView>
    </GlassScreen>
  );
}

function PracticeRow({ item, open, onToggle, onChanged }: { item: PracticeItem; open: boolean; onToggle: () => void; onChanged: () => void }) {
  const [answer, setAnswer] = useState(item.answer ?? "");
  const [score, setScore] = useState(item.score?.toString() ?? "");
  const [outOf, setOutOf] = useState(item.outOf?.toString() ?? "");
  const [sure, setSure] = useState(item.sure ?? 2);
  const [tip, setTip] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [showSolution, setShowSolution] = useState(false);

  const finish = async (mark: Mark, s: number | null, n: number | null) => {
    const next = { ...item, answer: answer.trim() || null, mark, sure, score: s, outOf: n, markedAt: nowMs() };
    await savePractice(next);
    if (needsErrorLog(mark, sure)) await logError({ courseId: item.courseId, topic: item.topic, text: item.question, practiceId: item.id });
    onChanged();
    onToggle();
  };

  const byScore = () => {
    const s = Number(score);
    const n = Number(outOf);
    if (!(n > 0) || !(s >= 0) || s > n) return Alert.alert(tx("Marks"), tx("Enter marks like 5 out of 10."));
    void finish(markFromScore(s, n), s, n);
  };

  const check = async () => {
    setChecking(true);
    try {
      const r = await suggestMark({ question: item.question, solution: item.solution, answer });
      setTip(r ? tx("Suggested: {0}. {1}", tx(MARKS.find((m) => m.key === r.mark)?.label ?? ""), r.why) : tx("No model is available to suggest a mark."));
    } catch (e) {
      setTip(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };

  const status = item.score !== null && item.outOf ? `${item.score}/${item.outOf}` : item.mark ? MARKS.find((m) => m.key === item.mark)?.label : tx("Not marked");

  return (
    <View style={styles.item}>
      <TouchableOpacity onPress={onToggle} accessibilityRole="button" style={styles.head}>
        <View style={styles.flex}><MathText plain={!open} style={styles.text} numberOfLines={open ? undefined : 2}>{item.question}</MathText></View>
        <Text style={[kit.muted, item.mark === "missed" && { color: colors.error }]}>{status}</Text>
      </TouchableOpacity>
      {open && (
        <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
          <TextInput value={answer} onChangeText={setAnswer} placeholder={tx("Your answer")} placeholderTextColor={colors.textPlaceholder} style={[kit.input, { minHeight: 70, textAlignVertical: "top" }]} multiline accessibilityLabel={tx("Your answer")} />
          {item.solution && <Button label={showSolution ? tx("Hide solution") : tx("Show worked solution")} kind="quiet" onPress={() => setShowSolution((s) => !s)} />}
          {showSolution && <View style={styles.solution}><MathText style={styles.solutionText}>{item.solution!}</MathText></View>}
          {answer.trim().length > 0 && (checking ? <ActivityIndicator color={colors.accent} /> : <Button label={tx("Suggest a mark")} kind="quiet" icon="sparkles-outline" onPress={() => void check()} />)}
          {tip && <Text style={kit.muted}>{tip} {tx("You decide.")}</Text>}
          <Text style={kit.fieldLabel}>{tx("How sure were you?")}</Text>
          <View style={kit.chips}>
            {[1, 2, 3].map((n) => (
              <Chip key={n} label={[tx("Guessing"), tx("Fairly"), tx("Very")][n - 1]} selected={sure === n} onPress={() => setSure(n)} />
            ))}
          </View>
          <View style={styles.row}>
            {MARKS.map((m) => (
              <Button key={m.key} label={tx(m.label)} kind={m.key === "got" ? "primary" : "secondary"} onPress={() => void finish(m.key, null, null)} style={styles.flex} />
            ))}
          </View>
          <Text style={kit.fieldLabel}>{tx("Or marks")}</Text>
          <View style={styles.row}>
            <TextInput value={score} onChangeText={setScore} placeholder="5" placeholderTextColor={colors.textPlaceholder} keyboardType="decimal-pad" style={[kit.input, styles.flex]} accessibilityLabel={tx("Marks scored")} />
            <Text style={styles.text}>{tx("out of")}</Text>
            <TextInput value={outOf} onChangeText={setOutOf} placeholder="10" placeholderTextColor={colors.textPlaceholder} keyboardType="decimal-pad" style={[kit.input, styles.flex]} accessibilityLabel={tx("Marks available")} />
            <Button label={tx("Save")} kind="secondary" onPress={byScore} />
          </View>
          <Button label={tx("Delete question")} kind="danger" onPress={() => void deletePractice(item.id).then(onChanged)} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  item: { backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md },
  head: { flexDirection: "row", gap: spacing.sm, alignItems: "center", minHeight: 44 },
  text: { ...typography.body, color: colors.textPrimary },
  solutionText: { ...typography.subheadline, color: colors.textSecondary },
  solution: { backgroundColor: colors.surfaceMuted, padding: spacing.md, borderRadius: radii.md },
});
