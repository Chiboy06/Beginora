// Flashcards for one course: review the cards that are due (spaced review,
// fixed or adaptive as chosen in Study settings), walk the memory palace in
// order, and add cards with a place and a vivid picture.

import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Speech from "expo-speech";
import { Button, Card, Chip, SectionTitle, kit } from "../../components/Kit";
import { ProgressBar } from "../../components/FileList";
import { MathText } from "../../components/study/MathText";
import { toSpeak } from "../../lib/study/speech";
import { GlassScreen } from "../../components/GlassSurface";
import { buildDeck } from "../../lib/study/deck";
import { getReadyMaterials } from "../../lib/study/materials";
import { useImports } from "../../lib/documents/importer";
import { deleteCard, getCards, getCourse, makeCard, saveCard } from "../../lib/study/db";
import { stopStudyAi, suggestPicture } from "../../lib/study/ai";
import { nextReview } from "../../lib/study/score";
import { prefs } from "../../lib/store/prefs";
import type { DocumentRecord } from "../../lib/storage/database";
import type { Course, Flashcard, Mark } from "../../lib/study/types";
import { colors, radii, spacing, typography } from "../../lib/theme";
import { tx } from "../../lib/ui/tr";
import { nowMs } from "../../lib/study/recurrence";

type Mode = "review" | "palace" | "all";

export default function CardsScreen() {
  const { courseId, make, go, count, topic, documentId } = useLocalSearchParams<{ courseId: string; make?: string; go?: string; count?: string; topic?: string; documentId?: string }>();
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [course, setCourse] = useState<Course | null>(null);
  const [files, setFiles] = useState<DocumentRecord[]>([]);
  const [deck, setDeck] = useState<{ count: number; documentId: string | null; topics: string[] }>({ count: Number(count) || 10, documentId: documentId ?? null, topics: topic ? [topic] : [] });
  const [making, setMaking] = useState<{ made: number; of: number } | null>(null);
  const [adding, setAdding] = useState(make === "1");
  const token = useRef({ cancelled: true }); // true: nothing running
  const stop = useCallback(() => {
    if (token.current.cancelled) return;
    token.current.cancelled = true;
    stopStudyAi();
  }, []);
  const version = useImports((s) => s.version);
  const code = course?.code ?? "";
  const [mode, setMode] = useState<Mode>("review");
  const [shown, setShown] = useState(false);
  const [palaceAt, setPalaceAt] = useState(0);
  const [form, setForm] = useState({ front: "", back: "", place: "", picture: "" });
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);

  const load = useCallback(() => {
    void (async () => {
      setNow(nowMs());
      setCards(await getCards(courseId));
      setCourse(await getCourse(courseId));
      setFiles(await getReadyMaterials(courseId));
    })().catch(() => {});
  }, [courseId]);
  useFocusEffect(load);
  useEffect(load, [load, version]);
  useEffect(
    () => () => {
      stop();
      void Speech.stop();
    },
    [stop],
  );

  const makeDeck = async () => {
    if (!course || making) return;
    token.current = { cancelled: false };
    setMaking({ made: 0, of: deck.count });
    try {
      const made = await buildDeck(course, deck, (n, of) => setMaking({ made: n, of }), token.current);
      if (made) {
        setAdding(false);
        setMode("review");
      } else if (!token.current.cancelled) Alert.alert(tx("Cards"), tx("No new cards came out of this. Pick another file or topic, or try a larger model."));
    } catch (e) {
      Alert.alert(tx("Cards"), e instanceof Error ? e.message : String(e));
    } finally {
      token.current.cancelled = true;
      setMaking(null);
      load();
    }
  };

  // Asked for in Talk ("make 5 cards from ..."): start once, by itself.
  const started = useRef(false);
  useEffect(() => {
    if (go !== "1" || !course || started.current) return;
    started.current = true;
    void makeDeck();
  });

  const due = cards.filter((c) => c.dueAt <= now);
  const card = due[0];
  const palace = cards.filter((c) => c.place);

  const marking = useRef(false);
  const mark = async (m: Mark) => {
    if (marking.current) return; // a double tap would skip the next card
    marking.current = true;
    const s = nextReview({ ...card, resolved: false }, m, prefs.studyReviewMode, nowMs());
    // A card that has stuck comes back every two months instead of leaving.
    await saveCard({ ...card, reps: s.reps, ease: s.ease, intervalDays: s.resolved ? 60 : s.intervalDays, dueAt: s.resolved ? nowMs() + 60 * 86_400_000 : s.dueAt });
    setShown(false);
    void Speech.stop();
    setCards(await getCards(courseId));
    marking.current = false;
  };

  const add = async () => {
    if (!form.front.trim() || !form.back.trim()) return;
    await saveCard(makeCard({ courseId, front: form.front.trim(), back: form.back.trim(), place: form.place.trim() || null, picture: form.picture.trim() || null }));
    setForm({ front: "", back: "", place: "", picture: "" });
    load();
  };

  const suggest = async () => {
    setBusy(true);
    try {
      const p = await suggestPicture(form.front, form.back, form.place || null);
      if (p) setForm({ ...form, picture: p });
      else Alert.alert(tx("Picture"), tx("No model is available to suggest one. Make your own: the stranger, the better."));
    } catch (e) {
      Alert.alert(tx("Picture"), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const p = palace[Math.min(palaceAt, palace.length - 1)];

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: code ? tx("{0} flashcards", code) : tx("Flashcards") }} />
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <View style={kit.chips}>
          <Chip label={tx("Review ({0})", due.length)} selected={mode === "review"} onPress={() => setMode("review")} />
          <Chip label={tx("Memory palace ({0})", palace.length)} selected={mode === "palace"} onPress={() => setMode("palace")} />
          <Chip label={tx("All ({0})", cards.length)} selected={mode === "all"} onPress={() => setMode("all")} />
        </View>

        {mode === "review" &&
          (card ? (
            <>
              <TouchableOpacity onPress={() => setShown((s) => !s)} accessibilityRole="button" accessibilityLabel={shown ? tx("Hide the answer") : tx("Show the answer")}>
                <Card style={styles.flash}>
                  <Text style={kit.fieldLabel}>{shown ? tx("Answer") : tx("Cue")}</Text>
                  <MathText key={card.id + shown} style={styles.big} size={20}>{shown ? card.back : card.front}</MathText>
                  {shown && card.topic ? <Text style={kit.muted}>{tx("From:")} {card.topic}</Text> : null}
                  {shown && card.picture ? <Text style={kit.muted}>{tx("Picture:")} {card.picture}</Text> : null}
                  {!shown && <Text style={kit.muted}>{tx("Say the answer, then tap to check.")}</Text>}
                </Card>
              </TouchableOpacity>
              <Button label={tx("Read aloud")} kind="quiet" icon="volume-high-outline" onPress={() => (Speech.stop(), Speech.speak(toSpeak(shown ? card.back : card.front)))} />
              {shown && (
                <View style={styles.row}>
                  <Button label={tx("Not yet")} kind="secondary" onPress={() => void mark("missed")} style={styles.flex} />
                  <Button label={tx("Partly")} kind="secondary" onPress={() => void mark("partly")} style={styles.flex} />
                  <Button label={tx("I knew it")} onPress={() => void mark("got")} style={styles.flex} />
                </View>
              )}
              <Text style={kit.muted}>{due.length - 1} {tx("more due after this one.")}</Text>
            </>
          ) : (
            <Text style={kit.muted}>{cards.length ? tx("Nothing due. Well done.") : tx("No cards yet. Make some from your files below, or write your own.")}</Text>
          ))}

        {mode === "palace" &&
          (p ? (
            <>
              <Text style={kit.muted}>{tx("Walk your route in order. At each place, see the picture, then recall the answer.")}</Text>
              <Card style={styles.flash}>
                <Text style={kit.fieldLabel}>{tx("Stop")} {Math.min(palaceAt, palace.length - 1) + 1} {tx("of")} {palace.length}: {p.place}</Text>
                <MathText style={styles.big} size={20}>{p.picture || p.front}</MathText>
                {shown && <MathText style={styles.answer}>{`${p.front} — ${p.back}`}</MathText>}
              </Card>
              <View style={styles.row}>
                <Button label={tx("Back")} kind="secondary" onPress={() => (setShown(false), setPalaceAt(Math.max(0, palaceAt - 1)))} style={styles.flex} />
                <Button label={shown ? tx("Next place") : tx("Reveal")} onPress={() => (shown ? (setShown(false), setPalaceAt(Math.min(palace.length - 1, palaceAt + 1))) : setShown(true))} style={styles.flex} />
              </View>
            </>
          ) : (
            <Text style={kit.muted}>{tx("Give cards a place (a spot on a route you know well, like your front door, then the kitchen) to build a memory palace.")}</Text>
          ))}

        {mode === "all" &&
          cards.map((c) => (
            <View key={c.id} style={styles.item}>
              <View style={styles.flex}>
                <MathText plain style={styles.text}>{c.front}</MathText>
                <MathText plain style={kit.muted}>{c.back}</MathText>
                {c.place ? <Text style={kit.muted}>{tx("At")} {c.place}{c.picture ? `: ${c.picture}` : ""}</Text> : null}
              </View>
              <TouchableOpacity onPress={() => void deleteCard(c.id).then(load)} accessibilityRole="button" accessibilityLabel={tx("Delete card")} style={styles.icon}>
                <Ionicons name="trash-outline" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          ))}

        <SectionTitle>{tx("Make cards from your files")}</SectionTitle>
        {!files.length ? (
          <Text style={kit.muted}>{tx("No file is ready yet. Add one on the course's Files tab; cards can also come from your notes.")}</Text>
        ) : null}
        {making ? (
          <Card style={{ gap: spacing.sm }}>
            <Text style={styles.text} accessibilityLiveRegion="polite">{tx("{0} of {1} cards made", making.made, making.of)}</Text>
            <ProgressBar value={making.made / making.of} label={tx("Cards made")} />
            <Text style={kit.muted}>{tx("Each one is saved as it is made. A phone model takes a while.")}</Text>
            <Button label={tx("Stop")} kind="quiet" onPress={stop} />
          </Card>
        ) : (
          <Card style={{ gap: spacing.sm }}>
            <View style={kit.chips}>
              {[5, 10, 20].map((n) => (
                <Chip key={n} label={tx("{0} cards", n)} selected={deck.count === n} onPress={() => setDeck({ ...deck, count: n })} />
              ))}
            </View>
            {files.length > 1 && (
              <View style={kit.chips}>
                <Chip label={tx("Whole course")} selected={!deck.documentId && !deck.topics.length} onPress={() => setDeck({ ...deck, documentId: null, topics: [] })} />
                {files.map((f) => (
                  <Chip key={f.id} label={f.filename} selected={deck.documentId === f.id} onPress={() => setDeck({ ...deck, documentId: f.id, topics: [] })} />
                ))}
              </View>
            )}
            {!!course?.topics.length && (
              <View style={kit.chips}>
                {course.topics.slice(0, 12).map((t) => (
                  <Chip key={t} label={t} selected={deck.topics.includes(t)} onPress={() => setDeck({ ...deck, documentId: null, topics: deck.topics.includes(t) ? deck.topics.filter((x) => x !== t) : [...deck.topics, t] })} />
                ))}
              </View>
            )}
            <Button label={tx("Make cards")} icon="sparkles-outline" kind={adding || !card ? "primary" : "secondary"} onPress={() => void makeDeck()} />
          </Card>
        )}

        <SectionTitle>{tx("Write a card")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <TextInput value={form.front} onChangeText={(front) => setForm({ ...form, front })} placeholder={tx("Cue or question")} placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel={tx("Card front")} />
          <TextInput value={form.back} onChangeText={(back) => setForm({ ...form, back })} placeholder={tx("Answer")} placeholderTextColor={colors.textPlaceholder} style={kit.input} multiline accessibilityLabel={tx("Card back")} />
          <TextInput value={form.place} onChangeText={(place) => setForm({ ...form, place })} placeholder={tx("Place on your route (optional), e.g. front door")} placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel={tx("Memory palace place")} />
          <View style={styles.row}>
            <TextInput value={form.picture} onChangeText={(picture) => setForm({ ...form, picture })} placeholder={tx("Vivid picture (optional)")} placeholderTextColor={colors.textPlaceholder} style={[kit.input, styles.flex]} multiline accessibilityLabel={tx("Memory picture")} />
            {busy ? <ActivityIndicator color={colors.accent} /> : <Button label={tx("Suggest")} kind="quiet" onPress={() => void suggest()} disabled={!form.front.trim() || !form.back.trim()} />}
          </View>
          <Button label={tx("Add card")} onPress={() => void add()} disabled={!form.front.trim() || !form.back.trim()} />
        </Card>
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  flash: { minHeight: 180, justifyContent: "center", gap: spacing.sm },
  big: { ...typography.title3, color: colors.textPrimary },
  answer: { ...typography.body, color: colors.accent, fontWeight: "600" },
  item: { flexDirection: "row", alignItems: "center", backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md },
  text: { ...typography.headline, color: colors.textPrimary },
  icon: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
});
