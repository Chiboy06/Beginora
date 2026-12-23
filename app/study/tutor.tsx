// "Talk me through it": the model walks the student through a note out loud,
// one idea at a time with a check question. It waits for a tap before talking.
// The student answers or asks by voice (or types), and the tutor carries on. Local first: phone model, then
// online. Without either, the note can still be read aloud.
// With "task" it helps with an assignment question instead (typed, or from a
// photo), one step at a time.

import { useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as Speech from "expo-speech";
import { Button, Card, kit } from "../../components/Kit";
import { MathText } from "../../components/study/MathText";
import { mathToText } from "../../lib/study/math";
import { toSpeak } from "../../lib/study/speech";
import { GlassScreen } from "../../components/GlassSurface";
import { getCourse, getNote } from "../../lib/study/db";
import { assignmentReply, readQuestionPhoto, stopStudyAi, tutorReply, type TutorTurn } from "../../lib/study/ai";
import { listen, stopListening } from "../../lib/voice/listen";
import type { StudyNote } from "../../lib/study/types";
import { tx } from "../../lib/ui/tr";
import { colors, radii, spacing, typography } from "../../lib/theme";

export default function TutorScreen() {
  const { noteId, task, text } = useLocalSearchParams<{ noteId?: string; task?: string; text?: string }>();
  const [note, setNote] = useState<StudyNote | null>(null);
  const [course, setCourse] = useState("");
  const [question, setQuestion] = useState(text ?? "");
  const [reading, setReading] = useState(false);
  const [turns, setTurns] = useState<TutorTurn[]>([]);
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [typed, setTyped] = useState("");
  const here = useRef(true);
  const writing = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const next = async (n: StudyNote | null, code: string, history: TutorTurn[]) => {
    if (writing.current) return; // a double tap would ask twice
    writing.current = true;
    setThinking(true);
    try {
      const r = n ? await tutorReply({ course: code, title: n.title, note: n.body, turns: history }) : await assignmentReply({ question, turns: history });
      if (!here.current) return; // left while it was thinking
      const all = [...history, { role: "tutor" as const, text: r.text }];
      setTurns(all);
      Speech.stop();
      Speech.speak(toSpeak(r.text));
    } catch (e) {
      if (here.current) Alert.alert(tx("Walk-through"), e instanceof Error ? e.message : String(e));
    } finally {
      writing.current = false;
      setThinking(false);
    }
  };

  useEffect(() => {
    here.current = true;
    void (async () => {
      const n = noteId ? await getNote(noteId) : null;
      if (!n) return;
      setNote(n);
      const c = await getCourse(n.courseId);
      setCourse(c?.code ?? "");
    })().catch(() => {});
    return () => {
      here.current = false;
      if (writing.current) stopStudyAi(); // only its own answer, not a quiz being written
      Speech.stop();
      stopListening();
    };
  }, [noteId]);

  const say = async (text: string) => {
    if ((!note && !task) || thinking || !text.trim()) return;
    const history = [...turns, { role: "student" as const, text: text.trim() }];
    setTurns(history);
    setTyped("");
    await next(note, course, history);
  };

  const photo = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert(tx("Permission"), camera ? tx("Camera access is off for Beginora.") : tx("Photo access is off for Beginora."));
    const pick = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });
    if (pick.canceled || !pick.assets?.[0]) return;
    setReading(true);
    try {
      const read = await readQuestionPhoto(pick.assets[0].uri);
      if (here.current) setQuestion((q) => (q.trim() ? `${q.trim()}\n${read}` : read));
    } catch (e) {
      if (here.current) Alert.alert(tx("Photo"), e instanceof Error ? e.message : String(e));
    } finally {
      setReading(false);
    }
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
      <Stack.Screen options={{ title: task ? tx("Assignment help") : note?.title || tx("Walk-through") }} />
      <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        {task && (turns.length || thinking ? (
          <Card><MathText plain style={styles.text}>{question}</MathText></Card>
        ) : (
          <Card style={{ gap: spacing.sm }}>
            <Text style={kit.muted}>{tx("Type the question or take a photo of it. Check the text, above all the numbers and formulas, before you start.")}</Text>
            <TextInput value={question} onChangeText={setQuestion} placeholder={tx("Your assignment question…")} placeholderTextColor={colors.textPlaceholder} style={[kit.input, { minHeight: 120, textAlignVertical: "top" }]} multiline accessibilityLabel={tx("Assignment question")} />
            <View style={{ flexDirection: "row", gap: spacing.sm }}>
              <Button label={tx("Photo")} kind="secondary" icon="images-outline" onPress={() => void photo(false)} disabled={reading} style={{ flex: 1 }} />
              <Button label={tx("Camera")} kind="secondary" icon="camera-outline" onPress={() => void photo(true)} disabled={reading} style={{ flex: 1 }} />
            </View>
            {reading && <Text style={kit.muted} accessibilityLiveRegion="polite">{tx("Reading the photo. On the phone this can take a minute…")}</Text>}
            <Button label={tx("Show me the first step")} onPress={() => void next(null, "", [])} disabled={reading || !question.trim()} />
          </Card>
        ))}
        {turns.map((t, i) => (
          <View key={i} style={[styles.bubble, t.role === "student" ? styles.me : styles.tutor]}>
            <Text style={[styles.text, t.role === "student" && { color: colors.onAccent }]}>{mathToText(t.text)}</Text>
            {t.role === "tutor" && (
              <TouchableOpacity onPress={() => (Speech.stop(), Speech.speak(toSpeak(t.text)))} accessibilityRole="button" accessibilityLabel={tx("Say it again")} style={styles.replay}>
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
        <TextInput editable={!task || !!turns.length} value={typed} onChangeText={setTyped} onSubmitEditing={() => void say(typed)} placeholder={tx("Answer or ask…")} placeholderTextColor={colors.textPlaceholder} style={[kit.input, { flex: 1 }]} accessibilityLabel={tx("Your answer or question")} returnKeyType="send" />
        <TouchableOpacity onPress={() => void talk()} disabled={thinking || (!!task && !turns.length)} accessibilityRole="button" accessibilityLabel={listening ? tx("Stop listening") : tx("Talk")} style={[styles.mic, listening && { backgroundColor: colors.error }]}>
          <Ionicons name={listening ? "stop" : "mic"} size={26} color={colors.onAccent} />
        </TouchableOpacity>
      </View>
      <View style={styles.actions}>
        <Button label={task ? tx("I'm stuck") : tx("Go on")} kind="secondary" onPress={() => void say(task ? tx("I'm stuck. Give me a hint.") : "Go on.")} disabled={thinking || !turns.length} style={{ flex: 1 }} />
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
