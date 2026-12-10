// Make, take and mark a quiz or a timed test for one course.
// Setup → check the questions (delete any wrong ones) → one question per
// screen → results. A quiz shows the right answer after each question; a test
// is timed, shows nothing until the end, and hands itself in at 0:00.

import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Button, Card, Chip, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { deletePractice, getCourse, getQuiz, getQuizItems, logError, makeCard, saveCard, savePractice, saveQuiz, saveQuizWithItems } from "../../lib/study/db";
import { getMaterials, citeLabel } from "../../lib/study/materials";
import { buildQuiz, markChoice, rightLetter, scoreQuiz, type QuizSetup } from "../../lib/study/quiz";
import { suggestMark } from "../../lib/study/ai";
import { needsErrorLog } from "../../lib/study/score";
import { nowMs } from "../../lib/study/recurrence";
import type { DocumentRecord } from "../../lib/storage/database";
import type { Course, Mark, PracticeItem, Quiz } from "../../lib/study/types";
import { colors, radii, spacing, typography } from "../../lib/theme";

type Stage = "setup" | "check" | "take" | "done";
const LETTERS = "ABCDEF";
const MARKS: { mark: Mark; label: string }[] = [
  { mark: "got", label: "Got it" },
  { mark: "partly", label: "Partly" },
  { mark: "missed", label: "Missed" },
];

const why = (solution: string | null) => solution?.split("\n\nWhy: ")[1] ?? null;
const answerText = (solution: string | null) => solution?.split("\n\nWhy: ")[0] ?? "";
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function QuizScreen() {
  const { courseId, id } = useLocalSearchParams<{ courseId: string; id?: string }>();
  const router = useRouter();
  const [course, setCourse] = useState<Course | null>(null);
  const [files, setFiles] = useState<DocumentRecord[]>([]);
  const [setup, setSetup] = useState<QuizSetup>({ mode: "quiz", count: 10, kinds: "mixed", documentIds: [], topics: [], minutes: 15 });
  const [stage, setStage] = useState<Stage>("setup");
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [items, setItems] = useState<PracticeItem[]>([]);
  const [at, setAt] = useState(0);
  const [typed, setTyped] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const finishing = useRef(false);

  useEffect(() => {
    void (async () => {
      setCourse(await getCourse(courseId));
      setFiles(await getMaterials(courseId));
      if (id) {
        const q = await getQuiz(id);
        const qs = await getQuizItems(id);
        if (q && qs.length) {
          setQuiz(q);
          setItems(qs);
          setStage(q.finishedAt ? "done" : "check");
        }
      }
    })().catch(() => {});
  }, [courseId, id]);

  const update = (item: PracticeItem) => {
    setItems((all) => all.map((x) => (x.id === item.id ? item : x)));
    void savePractice(item);
  };

  const make = async () => {
    if (!course) return;
    setBusy("Choosing passages…");
    try {
      const r = await buildQuiz(course, setup, setBusy);
      await saveQuizWithItems(r.quiz, r.items);
      setQuiz(r.quiz);
      setItems(r.items);
      setStage("check");
      if (r.items.length < setup.count) Alert.alert("Quiz", `The model wrote ${r.items.length} of ${setup.count} usable questions.`);
    } catch (e) {
      Alert.alert("Quiz", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const drop = (item: PracticeItem) => {
    setItems((all) => all.filter((x) => x.id !== item.id));
    void deletePractice(item.id);
  };

  const start = () => {
    if (!quiz || !items.length) return;
    const q = { ...quiz, startedAt: nowMs() };
    setQuiz(q);
    void saveQuiz(q);
    setAt(0);
    setShown(false);
    setTyped("");
    setLeft(q.mode === "test" && q.timeLimitS ? q.timeLimitS : null);
    finishing.current = false;
    setStage("take");
  };

  const finish = useCallback(
    async (latest: PracticeItem[]) => {
      if (!quiz || finishing.current) return;
      finishing.current = true;
      setBusy("Marking…");
      const marked: PracticeItem[] = [];
      for (const item of latest) {
        let m = item;
        // Tests mark short answers at the end; the student can change marks after.
        if (!m.mark && m.kind === "short" && m.answer) {
          const s = await suggestMark({ question: m.question, solution: answerText(m.solution), answer: m.answer }).catch(() => null);
          if (s) m = { ...m, mark: s.mark, markedAt: nowMs() };
        }
        if (!m.mark) m = { ...m, mark: "missed", markedAt: nowMs() };
        if (m !== item) await savePractice(m);
        if (needsErrorLog(m.mark!, m.sure)) await logError({ courseId: m.courseId, topic: m.topic, text: m.question, practiceId: m.id });
        marked.push(m);
      }
      const { score, outOf } = scoreQuiz(marked);
      const q = { ...quiz, score, outOf, finishedAt: nowMs() };
      await saveQuiz(q);
      setQuiz(q);
      setItems(marked);
      setBusy(null);
      setLeft(null);
      setStage("done");
    },
    [quiz],
  );

  // Test countdown; hands the test in at 0.
  useEffect(() => {
    if (stage !== "take" || left === null) return;
    if (left <= 0) {
      void finish(items);
      return;
    }
    const t = setTimeout(() => setLeft((s) => (s === null ? null : s - 1)), 1000);
    return () => clearTimeout(t);
  }, [stage, left, finish, items]);

  const item = items[at];
  const isTest = quiz?.mode === "test";

  const answerChoice = (letter: string) => {
    if (!item || (shown && !isTest)) return;
    const next = { ...item, answer: letter, mark: markChoice(item, letter), markedAt: nowMs() };
    update(next);
    if (isTest) advance(items.map((x) => (x.id === next.id ? next : x)));
    else setShown(true);
  };

  const answerShort = async () => {
    if (!item || !typed.trim()) return;
    const next = { ...item, answer: typed.trim() };
    update(next);
    setTyped("");
    if (isTest) return advance(items.map((x) => (x.id === next.id ? next : x)));
    setBusy("Checking…");
    const s = await suggestMark({ question: next.question, solution: answerText(next.solution), answer: next.answer! }).catch(() => null);
    setBusy(null);
    if (s) update({ ...next, mark: s.mark, markedAt: nowMs() });
    setShown(true);
  };

  const advance = (latest = items) => {
    setShown(false);
    setTyped("");
    if (at + 1 < latest.length) setAt(at + 1);
    else void finish(latest);
  };

  const cardsFromMissed = async () => {
    const missed = items.filter((x) => x.mark !== "got");
    for (const m of missed) {
      const back = m.kind === "mcq" && m.choices ? m.choices[LETTERS.indexOf(rightLetter(m))] ?? answerText(m.solution) : answerText(m.solution);
      await saveCard(makeCard({ courseId: m.courseId, front: m.question.slice(0, 300), back: `${back}${why(m.solution) ? `\n${why(m.solution)}` : ""}`.slice(0, 600), topic: m.topic }));
    }
    Alert.alert("Flashcards", `${missed.length} cards added.`);
  };

  const sourceChip = (p: PracticeItem) =>
    p.cite && (
      <Chip label={citeLabel(p.cite)} onPress={() => router.push(`/study/reader?docId=${encodeURIComponent(p.cite!.documentId)}${p.cite!.page ? `&page=${p.cite!.page}` : ""}`)} />
    );

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: stage === "take" && left !== null ? `Test · ${clock(left)}` : course ? `${course.code} quiz` : "Quiz" }} />
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        {busy && (
          <View style={styles.busy}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[kit.muted, { flex: 1 }]}>{busy}</Text>
          </View>
        )}

        {stage === "setup" && course && (
          <>
            <SectionTitle>Kind</SectionTitle>
            <View style={kit.chips}>
              <Chip label="Quiz (answers as you go)" selected={setup.mode === "quiz"} onPress={() => setSetup({ ...setup, mode: "quiz" })} />
              <Chip label="Timed test" selected={setup.mode === "test"} onPress={() => setSetup({ ...setup, mode: "test" })} />
            </View>
            {setup.mode === "test" && (
              <View style={kit.chips}>
                {[10, 15, 30, 45, 60].map((m) => (
                  <Chip key={m} label={`${m} min`} selected={setup.minutes === m} onPress={() => setSetup({ ...setup, minutes: m })} />
                ))}
              </View>
            )}
            <SectionTitle>Questions</SectionTitle>
            <View style={kit.chips}>
              {[5, 10, 15, 20].map((n) => (
                <Chip key={n} label={String(n)} selected={setup.count === n} onPress={() => setSetup({ ...setup, count: n })} />
              ))}
            </View>
            <View style={kit.chips}>
              <Chip label="Mixed" selected={setup.kinds === "mixed"} onPress={() => setSetup({ ...setup, kinds: "mixed" })} />
              <Chip label="Multiple choice" selected={setup.kinds === "mcq"} onPress={() => setSetup({ ...setup, kinds: "mcq" })} />
              <Chip label="Short answer" selected={setup.kinds === "short"} onPress={() => setSetup({ ...setup, kinds: "short" })} />
            </View>
            <SectionTitle>From</SectionTitle>
            <Text style={kit.muted}>Nothing picked means the whole course: all files and notes.</Text>
            {files.length > 0 && (
              <View style={kit.chips}>
                {files.map((f) => (
                  <Chip
                    key={f.id}
                    label={f.filename}
                    selected={setup.documentIds.includes(f.id)}
                    onPress={() => setSetup({ ...setup, documentIds: setup.documentIds.includes(f.id) ? setup.documentIds.filter((x) => x !== f.id) : [...setup.documentIds, f.id] })}
                  />
                ))}
              </View>
            )}
            {course.topics.length > 0 && (
              <View style={kit.chips}>
                {course.topics.map((t) => (
                  <Chip key={t} label={t} selected={setup.topics.includes(t)} onPress={() => setSetup({ ...setup, topics: setup.topics.includes(t) ? setup.topics.filter((x) => x !== t) : [...setup.topics, t] })} />
                ))}
              </View>
            )}
            <Button label="Write the questions" icon="sparkles-outline" onPress={() => void make()} disabled={!!busy} style={{ marginTop: spacing.lg }} />
          </>
        )}

        {stage === "check" && (
          <>
            <Text style={kit.muted}>Check the questions before you start. Delete any that look wrong: a small model can make mistakes.</Text>
            {items.map((p, i) => (
              <Card key={p.id} style={{ gap: spacing.xs }}>
                <Text style={styles.q}>{`${i + 1}. ${p.question}`}</Text>
                {p.choices?.map((c, j) => (
                  <Text key={j} style={[styles.body, LETTERS[j] === rightLetter(p) && styles.right]}>{`${LETTERS[j]}) ${c}`}</Text>
                ))}
                {p.kind === "short" && <Text style={styles.body}>{`Answer: ${answerText(p.solution)}`}</Text>}
                <View style={kit.chips}>
                  {sourceChip(p)}
                  <Button label="Delete" kind="danger" onPress={() => drop(p)} />
                </View>
              </Card>
            ))}
            <Button label={isTest ? "Start the test" : "Start the quiz"} icon="play" onPress={start} disabled={!items.length} />
          </>
        )}

        {stage === "take" && item && (
          <>
            <Text style={kit.muted}>{`Question ${at + 1} of ${items.length}`}</Text>
            <Text style={styles.q} accessibilityRole="header">{item.question}</Text>
            {item.kind === "mcq" &&
              item.choices?.map((c, j) => {
                const letter = LETTERS[j];
                const picked = item.answer === letter;
                const right = shown && letter === rightLetter(item);
                return (
                  <TouchableOpacity
                    key={j}
                    onPress={() => answerChoice(letter)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: picked }}
                    accessibilityLabel={`${letter}, ${c}${right ? ", right answer" : ""}`}
                    style={[styles.choice, picked && styles.picked, right && styles.rightBox]}
                  >
                    <Text style={styles.body}>{`${letter})  ${c}`}</Text>
                  </TouchableOpacity>
                );
              })}
            {item.kind === "short" && !shown && (
              <>
                <TextInput value={typed} onChangeText={setTyped} placeholder="Your answer" placeholderTextColor={colors.textPlaceholder} style={[kit.input, { minHeight: 90, textAlignVertical: "top" }]} multiline accessibilityLabel="Your answer" />
                <Button label={isTest ? "Next" : "Check"} onPress={() => void answerShort()} disabled={!typed.trim() || !!busy} />
              </>
            )}
            {shown && (
              <Card style={{ gap: spacing.xs }}>
                <Text style={styles.q}>{item.mark === "got" ? "Right" : item.mark === "partly" ? "Partly right" : "Not quite"}</Text>
                {item.kind === "short" && <Text style={styles.body}>{`Model answer: ${answerText(item.solution)}`}</Text>}
                {why(item.solution) && <Text style={styles.body}>{why(item.solution)}</Text>}
                {item.kind === "short" && (
                  <View style={kit.chips}>
                    {MARKS.map((m) => (
                      <Chip key={m.mark} label={m.label} selected={item.mark === m.mark} onPress={() => update({ ...item, mark: m.mark, markedAt: nowMs() })} />
                    ))}
                  </View>
                )}
                <View style={kit.chips}>{sourceChip(item)}</View>
                <Button label={at + 1 < items.length ? "Next question" : "See results"} onPress={() => advance()} />
              </Card>
            )}
            {isTest && <Button label="Hand in now" kind="quiet" onPress={() => void finish(items)} />}
          </>
        )}

        {stage === "done" && quiz && (
          <>
            <Card style={{ alignItems: "center", gap: spacing.xs }}>
              <Text style={styles.big}>{`${quiz.score ?? 0} / ${quiz.outOf ?? items.length}`}</Text>
              <Text style={kit.muted}>{quiz.mode === "test" ? "Test score" : "Quiz score"}. Missed questions went to your error log.</Text>
            </Card>
            {items.some((x) => x.mark !== "got") && <Button label="Make flashcards from what I missed" icon="albums-outline" kind="secondary" onPress={() => void cardsFromMissed()} />}
            {items.map((p, i) => (
              <Card key={p.id} style={{ gap: spacing.xs }}>
                <Text style={styles.q}>{`${i + 1}. ${p.question}`}</Text>
                <Text style={styles.body}>{`Your answer: ${p.answer ?? "none"}`}</Text>
                <Text style={styles.body}>{`Right answer: ${p.kind === "mcq" && p.choices ? `${rightLetter(p)}) ${p.choices[LETTERS.indexOf(rightLetter(p))] ?? ""}` : answerText(p.solution)}`}</Text>
                <View style={kit.chips}>
                  {MARKS.map((m) => (
                    <Chip
                      key={m.mark}
                      label={m.label}
                      selected={p.mark === m.mark}
                      onPress={() => {
                        const next = items.map((x) => (x.id === p.id ? { ...x, mark: m.mark, markedAt: nowMs() } : x));
                        update(next.find((x) => x.id === p.id)!);
                        const s = scoreQuiz(next);
                        const q = { ...quiz, ...s };
                        setQuiz(q);
                        void saveQuiz(q);
                      }}
                    />
                  ))}
                  {sourceChip(p)}
                </View>
              </Card>
            ))}
            <Button label="Back to the course" kind="quiet" onPress={() => router.back()} />
          </>
        )}
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  busy: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  q: { ...typography.headline, color: colors.textPrimary },
  body: { ...typography.body, color: colors.textPrimary },
  big: { ...typography.largeTitle, color: colors.textPrimary },
  right: { color: colors.success, fontWeight: "700" },
  choice: { padding: spacing.md, borderRadius: radii.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, minHeight: 52, justifyContent: "center" },
  picked: { borderColor: colors.accent, borderWidth: 2 },
  rightBox: { borderColor: colors.success, borderWidth: 2 },
});
