// Make, take and mark a quiz or a timed test for one course.
// Setup → check the questions (delete any wrong ones) → one question per
// screen → results. A quiz shows the right answer after each question; a test
// is timed, shows nothing until the end, and hands itself in at 0:00.

import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Button, Card, Chip, SectionTitle, kit } from "../../components/Kit";
import { MathText } from "../../components/study/MathText";
import { mathToText } from "../../lib/study/math";
import { GlassScreen } from "../../components/GlassSurface";
import { logFinished } from "../../lib/storage/database";
import { deletePractice, getCourse, getQuiz, getQuizItems, logError, makeCard, saveCard, savePractice, saveQuiz, saveQuizWithItems } from "../../lib/study/db";
import { getReadyMaterials, citeLabel } from "../../lib/study/materials";
import { buildQuiz, markChoice, rightLetter, scoreQuiz, type QuizSetup } from "../../lib/study/quiz";
import { suggestMark } from "../../lib/study/ai";
import { needsErrorLog } from "../../lib/study/score";
import { nowMs } from "../../lib/study/recurrence";
import type { DocumentRecord } from "../../lib/storage/database";
import type { Course, Mark, PracticeItem, Quiz } from "../../lib/study/types";
import { tx } from "../../lib/ui/tr";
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
  const { courseId, id, go, count, topic, documentId } = useLocalSearchParams<{ courseId: string; id?: string; go?: string; count?: string; topic?: string; documentId?: string }>();
  const router = useRouter();
  const [course, setCourse] = useState<Course | null>(null);
  const [files, setFiles] = useState<DocumentRecord[]>([]);
  const [setup, setSetup] = useState<QuizSetup>({ mode: "quiz", count: Number(count) || 10, kinds: "mixed", documentIds: documentId ? [documentId] : [], topics: topic ? [topic] : [], minutes: 15 });
  const [stage, setStage] = useState<Stage>("setup");
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [items, setItems] = useState<PracticeItem[]>([]);
  const [at, setAt] = useState(0);
  const [typed, setTyped] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // The test ends at this time by the clock, so a locked phone cannot stop it.
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const finishing = useRef(false);
  const atRef = useRef(0);
  const typedRef = useRef("");
  useEffect(() => {
    atRef.current = at;
    typedRef.current = typed;
  });

  useEffect(() => {
    void (async () => {
      setCourse(await getCourse(courseId));
      setFiles(await getReadyMaterials(courseId));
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
    setBusy(tx("Choosing passages…"));
    try {
      const r = await buildQuiz(course, setup, setBusy);
      await saveQuizWithItems(r.quiz, r.items);
      setQuiz(r.quiz);
      setItems(r.items);
      setStage("check");
      if (r.items.length < setup.count) Alert.alert(tx("Quiz"), tx("The model wrote {0} of {1} usable questions.", r.items.length, setup.count));
    } catch (e) {
      Alert.alert(tx("Quiz"), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  // Asked for in Talk ("quiz me on ..."): start once, by itself.
  const asked = useRef(false);
  useEffect(() => {
    if (go !== "1" || !course || asked.current) return;
    asked.current = true;
    void make();
  });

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
    const limit = q.mode === "test" ? q.timeLimitS : null;
    setEndsAt(limit ? nowMs() + limit * 1000 : null);
    setLeft(limit);
    finishing.current = false;
    setStage("take");
  };

  const finish = useCallback(
    async (given: PracticeItem[]) => {
      if (!quiz || finishing.current) return;
      finishing.current = true;
      setBusy(tx("Marking…"));
      setEndsAt(null);
      try {
      // Time can run out in the middle of an answer: count what was typed.
      const open = given[atRef.current];
      const latest = open?.kind === "short" && !open.answer && typedRef.current.trim() ? given.map((x) => (x === open ? { ...open, answer: typedRef.current.trim() } : x)) : given;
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
      await logFinished({ id: `quiz:${q.id}`, kind: "quiz", title: q.title, at: q.finishedAt }).catch(() => {});
      setQuiz(q);
      setItems(marked);
      setLeft(null);
      setStage("done");
      } catch (e) {
        finishing.current = false;
        Alert.alert(tx("Your answers are saved"), tx("Marking stopped: {0} Tap Hand in to try again.", e instanceof Error ? e.message : String(e)));
      } finally {
        setBusy(null);
      }
    },
    [quiz],
  );

  // Test countdown; hands the test in at 0.
  useEffect(() => {
    if (stage !== "take" || endsAt === null) return;
    const tick = () => {
      const s = Math.max(0, Math.ceil((endsAt - nowMs()) / 1000));
      setLeft(s);
      if (s === 0) void finish(items);
    };
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
  }, [stage, endsAt, finish, items]);

  const item = items[at];
  const isTest = quiz?.mode === "test";

  const answerChoice = (letter: string) => {
    if (!item || busy || (shown && !isTest)) return;
    const next = { ...item, answer: letter, mark: markChoice(item, letter), markedAt: nowMs() };
    update(next);
    if (isTest) advance(items.map((x) => (x.id === next.id ? next : x)));
    else setShown(true);
  };

  const answerShort = async () => {
    if (!item || busy || !typed.trim()) return;
    const next = { ...item, answer: typed.trim() };
    update(next);
    setTyped("");
    if (isTest) return advance(items.map((x) => (x.id === next.id ? next : x)));
    setBusy(tx("Checking…"));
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
    Alert.alert(tx("Flashcards"), tx("{0} cards added.", missed.length));
  };

  const sourceChip = (p: PracticeItem) =>
    p.cite && (
      <Chip label={citeLabel(p.cite)} onPress={() => router.push(`/study/reader?docId=${encodeURIComponent(p.cite!.documentId)}${p.cite!.page ? `&page=${p.cite!.page}` : ""}`)} />
    );

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: stage === "take" && left !== null ? tx("Test · {0}", clock(left)) : course ? tx("{0} quiz", course.code) : tx("Quiz") }} />
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        {busy && (
          <View style={styles.busy}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[kit.muted, { flex: 1 }]}>{busy}</Text>
          </View>
        )}

        {stage === "setup" && course && (
          <>
            <SectionTitle>{tx("Kind")}</SectionTitle>
            <View style={kit.chips}>
              <Chip label={tx("Quiz (answers as you go)")} selected={setup.mode === "quiz"} onPress={() => setSetup({ ...setup, mode: "quiz" })} />
              <Chip label={tx("Timed test")} selected={setup.mode === "test"} onPress={() => setSetup({ ...setup, mode: "test" })} />
            </View>
            {setup.mode === "test" && (
              <View style={kit.chips}>
                {[10, 15, 30, 45, 60].map((m) => (
                  <Chip key={m} label={`${m} min`} selected={setup.minutes === m} onPress={() => setSetup({ ...setup, minutes: m })} />
                ))}
              </View>
            )}
            <SectionTitle>{tx("Questions")}</SectionTitle>
            <View style={kit.chips}>
              {[5, 10, 15, 20].map((n) => (
                <Chip key={n} label={String(n)} selected={setup.count === n} onPress={() => setSetup({ ...setup, count: n })} />
              ))}
            </View>
            <View style={kit.chips}>
              <Chip label={tx("Mixed")} selected={setup.kinds === "mixed"} onPress={() => setSetup({ ...setup, kinds: "mixed" })} />
              <Chip label={tx("Multiple choice")} selected={setup.kinds === "mcq"} onPress={() => setSetup({ ...setup, kinds: "mcq" })} />
              <Chip label={tx("Short answer")} selected={setup.kinds === "short"} onPress={() => setSetup({ ...setup, kinds: "short" })} />
            </View>
            <SectionTitle>{tx("From")}</SectionTitle>
            <Text style={kit.muted}>{tx("Nothing picked means the whole course: all files and notes.")}</Text>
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
            <Button label={tx("Write the questions")} icon="sparkles-outline" onPress={() => void make()} disabled={!!busy} style={{ marginTop: spacing.lg }} />
          </>
        )}

        {stage === "check" && (
          <>
            <Text style={kit.muted}>{tx("Check the questions before you start. Delete any that look wrong: a small model can make mistakes.")}</Text>
            {items.map((p, i) => (
              <Card key={p.id} style={{ gap: spacing.xs }}>
                <MathText plain style={styles.q}>{`${i + 1}. ${p.question}`}</MathText>
                {p.choices?.map((c, j) => (
                  <MathText plain key={j} style={[styles.body, LETTERS[j] === rightLetter(p) && styles.right]}>{`${LETTERS[j]}) ${c}`}</MathText>
                ))}
                {p.kind === "short" && <MathText plain style={styles.body}>{tx("Answer: {0}", answerText(p.solution))}</MathText>}
                <View style={kit.chips}>
                  {sourceChip(p)}
                  <Button label={tx("Delete")} kind="danger" onPress={() => drop(p)} />
                </View>
              </Card>
            ))}
            <Button label={isTest ? tx("Start the test") : tx("Start the quiz")} icon="play" onPress={start} disabled={!items.length} />
          </>
        )}

        {stage === "take" && item && (
          <>
            <Text style={kit.muted}>{tx("Question {0} of {1}", at + 1, items.length)}</Text>
            <MathText key={item.id} header style={styles.q} size={18}>{item.question}</MathText>
            {item.kind === "mcq" &&
              item.choices?.map((c, j) => {
                const letter = LETTERS[j];
                const picked = item.answer === letter;
                const right = shown && letter === rightLetter(item);
                return (
                  <TouchableOpacity
                    key={item.id + letter}
                    onPress={() => answerChoice(letter)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: picked }}
                    accessibilityLabel={`${letter}, ${mathToText(c)}${right ? tx(", right answer") : ""}`}
                    style={[styles.choice, picked && styles.picked, right && styles.rightBox]}
                  >
                    <MathText style={styles.body}>{`${letter})  ${c}`}</MathText>
                  </TouchableOpacity>
                );
              })}
            {item.kind === "short" && !shown && (
              <>
                <TextInput value={typed} onChangeText={setTyped} placeholder={tx("Your answer")} placeholderTextColor={colors.textPlaceholder} style={[kit.input, { minHeight: 90, textAlignVertical: "top" }]} multiline accessibilityLabel={tx("Your answer")} />
                <Button label={isTest ? tx("Next") : tx("Check")} onPress={() => void answerShort()} disabled={!typed.trim() || !!busy} />
              </>
            )}
            {shown && (
              <Card style={{ gap: spacing.xs }}>
                <Text style={styles.q}>{item.mark === "got" ? tx("Right") : item.mark === "partly" ? tx("Partly right") : tx("Not quite")}</Text>
                {item.kind === "short" && <MathText style={styles.body}>{tx("Model answer: {0}", answerText(item.solution))}</MathText>}
                {why(item.solution) && <MathText style={styles.body}>{why(item.solution)!}</MathText>}
                {item.kind === "short" && (
                  <View style={kit.chips}>
                    {MARKS.map((m) => (
                      <Chip key={m.mark} label={tx(m.label)} selected={item.mark === m.mark} onPress={() => update({ ...item, mark: m.mark, markedAt: nowMs() })} />
                    ))}
                  </View>
                )}
                <View style={kit.chips}>{sourceChip(item)}</View>
                <Button label={at + 1 < items.length ? tx("Next question") : tx("See results")} onPress={() => advance()} />
              </Card>
            )}
            {isTest && <Button label={tx("Hand in now")} kind="quiet" onPress={() => void finish(items)} disabled={!!busy} />}
          </>
        )}

        {stage === "done" && quiz && (
          <>
            <Card style={{ alignItems: "center", gap: spacing.xs }}>
              <Text style={styles.big}>{`${quiz.score ?? 0} / ${quiz.outOf ?? items.length}`}</Text>
              <Text style={kit.muted}>{quiz.mode === "test" ? tx("Test score") : tx("Quiz score")}{tx(". Missed questions went to your error log.")}</Text>
            </Card>
            {items.some((x) => x.mark !== "got") && <Button label={tx("Make flashcards from what I missed")} icon="albums-outline" kind="secondary" onPress={() => void cardsFromMissed()} />}
            {items.map((p, i) => (
              <Card key={p.id} style={{ gap: spacing.xs }}>
                <MathText plain style={styles.q}>{`${i + 1}. ${p.question}`}</MathText>
                <Text style={styles.body}>{tx("Your answer: {0}", p.answer ?? "none")}</Text>
                <MathText plain style={styles.body}>{tx("Right answer: {0}", p.kind === "mcq" && p.choices ? `${rightLetter(p)}) ${p.choices[LETTERS.indexOf(rightLetter(p))] ?? ""}` : answerText(p.solution))}</MathText>
                <View style={kit.chips}>
                  {MARKS.map((m) => (
                    <Chip
                      key={m.mark}
                      label={tx(m.label)}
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
            <Button label={tx("Back to the course")} kind="quiet" onPress={() => router.back()} />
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
