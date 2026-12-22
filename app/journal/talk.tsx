// The spoken journal: talk, stop, fix any word, confirm the face, save.

import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { v4 as uuid } from "uuid";
import { Button, Card, Chip, MoodPicker, Press, kit } from "../../components/Kit";
import { Breathe } from "../../components/Water";
import { GlassScreen } from "../../components/GlassSurface";
import { listen, stopListening } from "../../lib/voice/listen";
import { crisisReply } from "../../lib/ai/decomposer";
import { readEntry, tidy, type Reading } from "../../lib/planner/tone";
import { helpedLabel, HELPED_TAGS, moodLabel } from "../../lib/planner/moods";
import { saveJournalEntry } from "../../lib/storage/database";
import { tr } from "../../lib/ui/tr";
import { colors, gradients, shadow, spacing } from "../../lib/theme";

const BARS = [0.5, 0.8, 1, 0.8, 0.5];

export default function JournalTalkScreen() {
  const router = useRouter();
  const [phase, setPhase] = useState<"idle" | "listening" | "reading" | "review">("idle");
  const [heard, setHeard] = useState("");
  const [level, setLevel] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [entry, setEntry] = useState<Reading | null>(null);
  const [saving, setSaving] = useState(false);
  const here = useRef(true);

  const talk = useCallback(async () => {
    setProblem(null);
    setHeard("");
    setPhase("listening");
    try {
      const r = await listen({ long: true, onPartial: (t) => here.current && setHeard(t), onLevel: (l) => here.current && setLevel(l) });
      if (!here.current) return;
      if (r.status !== "success") {
        setProblem(r.status === "cancelled" ? tr("I heard nothing that time.", "Questa volta non ho sentito nulla.") : r.error);
        setPhase("idle");
        return;
      }
      const words = tidy(r.text);
      setBody(words);
      setPhase("reading");
      const reading = await readEntry(words);
      if (!here.current) return;
      setEntry(reading);
      setPhase("review");
    } catch {
      if (!here.current) return;
      setProblem(tr("The microphone could not start.", "Il microfono non è partito."));
      setPhase("idle");
    }
  }, []);

  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      stopListening();
    };
  }, []);

  const save = async () => {
    if (!entry || saving) return;
    setSaving(true);
    try {
      await saveJournalEntry({ id: uuid(), mood: entry.mood, title: entry.title.trim() || null, body: body.trim() || null, tags: entry.helped, createdAt: Date.now() });
      router.back();
    } catch {
      setSaving(false);
      Alert.alert(tr("That didn't save", "Non salvato"), tr("Your words are still here. Please try again.", "Le tue parole sono ancora qui. Riprova."));
    }
  };

  if (phase === "review" && entry) {
    const support = crisisReply(body);
    return (
      <GlassScreen>
        <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]} keyboardShouldPersistTaps="handled">
          {support && <Card style={{ borderWidth: 2, borderColor: colors.accent }}><Text style={kit.body} accessibilityLiveRegion="polite">{support}</Text></Card>}
          <TextInput value={entry.title} onChangeText={(title) => setEntry({ ...entry, title })} style={[kit.input, kit.rowTitle]} maxLength={80} accessibilityLabel={tr("Title", "Titolo")} />
          <TextInput value={body} onChangeText={setBody} style={[kit.input, { minHeight: 140, textAlignVertical: "top" }]} multiline maxLength={4000} accessibilityLabel={tr("Your words. Tap to fix any of them.", "Le tue parole. Tocca per correggerle.")} />
          <Text style={kit.rowTitle}>{support ? tr("How are you right now?", "Come stai adesso?") : tr(`Your words sound like "${moodLabel(entry.mood)}". Which fits?`, `Dalle tue parole sembra "${moodLabel(entry.mood)}". Quale va bene?`)}</Text>
          <MoodPicker value={entry.mood} onChange={(mood) => setEntry({ ...entry, mood })} />
          <Text style={kit.rowTitle}>{tr("What helped", "Cosa ha aiutato")}</Text>
          <View style={kit.chips}>
            {HELPED_TAGS.map((t) => (
              <Chip key={t} label={helpedLabel(t)} selected={entry.helped.includes(t)} onPress={() => setEntry({ ...entry, helped: entry.helped.includes(t) ? entry.helped.filter((x) => x !== t) : [...entry.helped, t] })} />
            ))}
          </View>
          <Button label={tr("Save to my journal", "Salva nel diario")} onPress={() => void save()} disabled={saving} />
        </ScrollView>
      </GlassScreen>
    );
  }

  const on = phase === "listening";
  return (
    <GlassScreen>
      <View style={styles.body}>
        <Text style={kit.h1} accessibilityRole="header">{tr("Tell me about today", "Raccontami di oggi")}</Text>
        <ScrollView style={styles.words} contentContainerStyle={{ gap: spacing.md }}>
          <Text style={kit.body} accessibilityLiveRegion="polite">
            {phase === "reading" ? body : heard || problem || tr("Say it any way you like. I write it down.", "Dillo come vuoi. Io lo scrivo.")}
          </Text>
          {phase === "reading" && <ActivityIndicator color={colors.accent} />}
        </ScrollView>
        <View style={styles.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {BARS.map((b, i) => <View key={i} style={[styles.bar, { height: 8 + 44 * b * (on ? level : 0) }]} />)}
        </View>
        <View style={{ alignItems: "center" }}>
          <Breathe on={on}>
            <Press onPress={() => (on ? stopListening() : void talk())} disabled={phase === "reading"} accessibilityLabel={on ? tr("Stop and write it down", "Ferma e scrivi") : tr("Start talking", "Inizia a parlare")} style={styles.mic}>
              <LinearGradient colors={gradients.sun} style={[StyleSheet.absoluteFill, { borderRadius: 55 }]} />
              <Ionicons name={on ? "stop" : "mic"} size={46} color={colors.onSun} />
            </Press>
          </Breathe>
        </View>
        <Text style={[kit.muted, { textAlign: "center" }]}>{on ? tr("Tap when you're done", "Tocca quando hai finito") : phase === "reading" ? tr("Tidying your words…", "Sistemo le tue parole…") : tr("Tap and talk", "Tocca e parla")}</Text>
        <Button label={tr("Type instead", "Preferisco scrivere")} kind="quiet" onPress={() => router.replace("/journal/new")} />
      </View>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, padding: spacing.xxl, gap: spacing.md },
  words: { flex: 1 },
  bars: { height: 56, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  bar: { width: 8, borderRadius: 4, backgroundColor: colors.accent },
  mic: { width: 110, height: 110, borderRadius: 55, alignItems: "center", justifyContent: "center", ...shadow.lg },
});
