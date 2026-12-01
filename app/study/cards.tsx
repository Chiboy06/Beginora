// Flashcards for one course: review the cards that are due (spaced review,
// fixed or adaptive as chosen in Study settings), walk the memory palace in
// order, and add cards with a place and a vivid picture.

import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Speech from "expo-speech";
import { Button, Card, Chip, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { deleteCard, getCards, getCourse, makeCard, saveCard } from "../../lib/study/db";
import { suggestPicture } from "../../lib/study/ai";
import { nextReview } from "../../lib/study/score";
import { prefs } from "../../lib/store/prefs";
import type { Flashcard, Mark } from "../../lib/study/types";
import { colors, radii, spacing, typography } from "../../lib/theme";
import { nowMs } from "../../lib/study/recurrence";

type Mode = "review" | "palace" | "all";

export default function CardsScreen() {
  const { courseId } = useLocalSearchParams<{ courseId: string }>();
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [code, setCode] = useState("");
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
      setCode((await getCourse(courseId))?.code ?? "");
    })().catch(() => {});
  }, [courseId]);
  useFocusEffect(load);

  const due = cards.filter((c) => c.dueAt <= now);
  const card = due[0];
  const palace = cards.filter((c) => c.place);

  const mark = async (m: Mark) => {
    const s = nextReview({ ...card, resolved: false }, m, prefs.studyReviewMode, nowMs());
    // A card that has stuck comes back every two months instead of leaving.
    await saveCard({ ...card, reps: s.reps, ease: s.ease, intervalDays: s.resolved ? 60 : s.intervalDays, dueAt: s.resolved ? nowMs() + 60 * 86_400_000 : s.dueAt });
    setShown(false);
    Speech.stop();
    load();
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
      else Alert.alert("Picture", "No model is available to suggest one. Make your own: the stranger, the better.");
    } finally {
      setBusy(false);
    }
  };

  const p = palace[Math.min(palaceAt, palace.length - 1)];

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: code ? `${code} flashcards` : "Flashcards" }} />
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <View style={kit.chips}>
          <Chip label={`Review (${due.length})`} selected={mode === "review"} onPress={() => setMode("review")} />
          <Chip label={`Memory palace (${palace.length})`} selected={mode === "palace"} onPress={() => setMode("palace")} />
          <Chip label={`All (${cards.length})`} selected={mode === "all"} onPress={() => setMode("all")} />
        </View>

        {mode === "review" &&
          (card ? (
            <>
              <TouchableOpacity onPress={() => setShown((s) => !s)} accessibilityRole="button" accessibilityLabel={shown ? "Hide the answer" : "Show the answer"}>
                <Card style={styles.flash}>
                  <Text style={kit.fieldLabel}>{shown ? "Answer" : "Cue"}</Text>
                  <Text style={styles.big}>{shown ? card.back : card.front}</Text>
                  {shown && card.picture ? <Text style={kit.muted}>Picture: {card.picture}</Text> : null}
                  {!shown && <Text style={kit.muted}>Say the answer, then tap to check.</Text>}
                </Card>
              </TouchableOpacity>
              <Button label="Read aloud" kind="quiet" icon="volume-high-outline" onPress={() => (Speech.stop(), Speech.speak(shown ? card.back : card.front))} />
              {shown && (
                <View style={styles.row}>
                  <Button label="Missed" kind="secondary" onPress={() => void mark("missed")} style={styles.flex} />
                  <Button label="Partly" kind="secondary" onPress={() => void mark("partly")} style={styles.flex} />
                  <Button label="Got it" onPress={() => void mark("got")} style={styles.flex} />
                </View>
              )}
              <Text style={kit.muted}>{due.length - 1} more due after this one.</Text>
            </>
          ) : (
            <Text style={kit.muted}>{cards.length ? "Nothing due. Well done." : "No cards yet. Add some below, or make them from a note."}</Text>
          ))}

        {mode === "palace" &&
          (p ? (
            <>
              <Text style={kit.muted}>Walk your route in order. At each place, see the picture, then recall the answer.</Text>
              <Card style={styles.flash}>
                <Text style={kit.fieldLabel}>Stop {Math.min(palaceAt, palace.length - 1) + 1} of {palace.length}: {p.place}</Text>
                <Text style={styles.big}>{p.picture || p.front}</Text>
                {shown && <Text style={styles.answer}>{p.front} — {p.back}</Text>}
              </Card>
              <View style={styles.row}>
                <Button label="Back" kind="secondary" onPress={() => (setShown(false), setPalaceAt(Math.max(0, palaceAt - 1)))} style={styles.flex} />
                <Button label={shown ? "Next place" : "Reveal"} onPress={() => (shown ? (setShown(false), setPalaceAt(Math.min(palace.length - 1, palaceAt + 1))) : setShown(true))} style={styles.flex} />
              </View>
            </>
          ) : (
            <Text style={kit.muted}>Give cards a place (a spot on a route you know well, like your front door, then the kitchen) to build a memory palace.</Text>
          ))}

        {mode === "all" &&
          cards.map((c) => (
            <View key={c.id} style={styles.item}>
              <View style={styles.flex}>
                <Text style={styles.text}>{c.front}</Text>
                <Text style={kit.muted}>{c.back}</Text>
                {c.place ? <Text style={kit.muted}>At {c.place}{c.picture ? `: ${c.picture}` : ""}</Text> : null}
              </View>
              <TouchableOpacity onPress={() => void deleteCard(c.id).then(load)} accessibilityRole="button" accessibilityLabel="Delete card" style={styles.icon}>
                <Ionicons name="trash-outline" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          ))}

        <SectionTitle>New card</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <TextInput value={form.front} onChangeText={(front) => setForm({ ...form, front })} placeholder="Cue or question" placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel="Card front" />
          <TextInput value={form.back} onChangeText={(back) => setForm({ ...form, back })} placeholder="Answer" placeholderTextColor={colors.textPlaceholder} style={kit.input} multiline accessibilityLabel="Card back" />
          <TextInput value={form.place} onChangeText={(place) => setForm({ ...form, place })} placeholder="Place on your route (optional), e.g. front door" placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel="Memory palace place" />
          <View style={styles.row}>
            <TextInput value={form.picture} onChangeText={(picture) => setForm({ ...form, picture })} placeholder="Vivid picture (optional)" placeholderTextColor={colors.textPlaceholder} style={[kit.input, styles.flex]} multiline accessibilityLabel="Memory picture" />
            {busy ? <ActivityIndicator color={colors.accent} /> : <Button label="Suggest" kind="quiet" onPress={() => void suggest()} disabled={!form.front.trim() || !form.back.trim()} />}
          </View>
          <Button label="Add card" onPress={() => void add()} disabled={!form.front.trim() || !form.back.trim()} />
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
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
