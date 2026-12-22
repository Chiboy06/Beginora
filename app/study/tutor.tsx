// "Talk me through it": the model walks the student through a note out loud,
// one idea at a time with a check question. It waits for a tap before talking.
// The student answers or asks by voice (or types), and the tutor carries on. Local first: phone model, then
// online. Without either, the note can still be read aloud.

import { useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Speech from "expo-speech";
import { Button, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { getCourse, getNote } from "../../lib/study/db";
import { tutorReply, type TutorTurn } from "../../lib/study/ai";
import { listen, stopListening } from "../../lib/voice/listen";
import type { StudyNote } from "../../lib/study/types";
import { tx } from "../../lib/ui/tr";
import { colors, radii, spacing, typography } from "../../lib/theme";

export default function TutorScreen() {
  const { noteId } = useLocalSearchParams<{ noteId: string }>();
  const [note, setNote] = useState<StudyNote | null>(null);
  const [course, setCourse] = useState("");
  const [turns, setTurns] = useState<TutorTurn[]>([]);
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [typed, setTyped] = useState("");
  const here = useRef(true);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const next = async (n: StudyNote, code: string, history: TutorTurn[]) => {
    setThinking(true);
    try {
      const r = await tutorReply({ course: code, title: n.title, note: n.body, turns: history });
      if (!here.current) return; // left while it was thinking
      const all = [...history, { role: "tutor" as const, text: r.text }];
      setTurns(all);
      Speech.stop();
      Speech.speak(r.text);
    } catch (e) {
      if (here.current) Alert.alert(tx("Walk-through"), e instanceof Error ? e.message : String(e));
    } finally {
      setThinking(false);
    }
  };

  useEffect(() => {
    here.current = true;
    void (async () => {
      const n = await getNote(noteId);
      if (!n) return;
      setNote(n);
      const c = await getCourse(n.courseId);
      setCourse(c?.code ?? "");
    })().catch(() => {});
    return () => {
      here.current = false;
      Speech.stop();
      stopListening();
    };
  }, [noteId]);

  const say = async (text: string) => {
    if (!note || !text.trim()) return;
    const history = [...turns, { role: "student" as const, text: text.trim() }];
    setTurns(history);
    setTyped("");
    await next(note, course, history);
  };

  const talk = async () => {
    if (listening) return stopListening();
    Speech.stop();
    setListening(true);
    setHeard("");
    try {
      const r = await listen({ onPartial: setHeard });
      if (!here.current) return;
      if (r.status === "success") await say(r.text);
      else if (r.status !== "cancelled") Alert.alert(tx("Voice"), r.error);
    } finally {
      setListening(false);
      setHeard("");
    }
  };

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: note?.title || tx("Walk-through") }} />
      <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        {turns.map((t, i) => (
          <View key={i} style={[styles.bubble, t.role === "student" ? styles.me : styles.tutor]}>
            <Text style={[styles.text, t.role === "student" && { color: colors.onAccent }]}>{t.text}</Text>
            {t.role === "tutor" && (
              <TouchableOpacity onPress={() => (Speech.stop(), Speech.speak(t.text))} accessibilityRole="button" accessibilityLabel={tx("Say it again")} style={styles.replay}>
                <Ionicons name="volume-high-outline" size={18} color={colors.accent} />
              </TouchableOpacity>
            )}
          </View>
        ))}
        {!turns.length && !thinking && note && (
          <Button label={tx("Start walk-through")} onPress={() => void next(note, course, [])} />
        )}
        {thinking && <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.md }} />}
        {listening && <Text style={kit.muted}>{heard || tx("Listening…")}</Text>}
      </ScrollView>
      <View style={styles.bar}>
        <TextInput value={typed} onChangeText={setTyped} onSubmitEditing={() => void say(typed)} placeholder={tx("Answer or ask…")} placeholderTextColor={colors.textPlaceholder} style={[kit.input, { flex: 1 }]} accessibilityLabel={tx("Your answer or question")} returnKeyType="send" />
        <TouchableOpacity onPress={() => void talk()} disabled={thinking} accessibilityRole="button" accessibilityLabel={listening ? tx("Stop listening") : tx("Talk")} style={[styles.mic, listening && { backgroundColor: colors.error }]}>
          <Ionicons name={listening ? "stop" : "mic"} size={26} color={colors.onAccent} />
        </TouchableOpacity>
      </View>
      <View style={styles.actions}>
        <Button label={tx("Go on")} kind="secondary" onPress={() => void say("Go on.")} disabled={thinking || !turns.length} style={{ flex: 1 }} />
        <Button label={tx("Stop voice")} kind="quiet" onPress={() => Speech.stop()} />
      </View>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  bubble: { padding: spacing.md, borderRadius: radii.xl, maxWidth: "90%" },
  tutor: { backgroundColor: colors.surface, alignSelf: "flex-start" },
  me: { backgroundColor: colors.accent, alignSelf: "flex-end" },
  text: { ...typography.body, color: colors.textPrimary },
  replay: { alignSelf: "flex-end", minWidth: 48, minHeight: 48, alignItems: "flex-end", justifyContent: "center" },
  bar: { flexDirection: "row", gap: spacing.sm, alignItems: "center", paddingHorizontal: spacing.xl, paddingTop: spacing.sm },
  mic: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  actions: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.xl, paddingBottom: spacing.xl, paddingTop: spacing.sm },
});
