// Chat with one course. Each question searches only that course's files and
// notes; the answer cites them, and a citation opens the page in the reader.
// Local first: phone model, then online. Voice in, and optionally voice out.

import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Speech from "expo-speech";
import { Button, kit } from "../../components/Kit";
import { MathNote } from "../../components/MathNote";
import { hasMath } from "../../lib/study/math";
import { toSpeak } from "../../lib/study/speech";
import { GlassScreen } from "../../components/GlassSurface";
import { addChat, clearChat, getChat, getCourse } from "../../lib/study/db";
import { courseChat } from "../../lib/study/ai";
import { citeLabel, searchCourse, useStudyJob } from "../../lib/study/materials";
import { getCourseSummary } from "../../lib/study/summarise";
import { listen, stopListening } from "../../lib/voice/listen";
import type { ChatMessage, Course } from "../../lib/study/types";
import { tx } from "../../lib/ui/tr";
import { colors, radii, spacing, typography } from "../../lib/theme";

export default function CourseChatScreen() {
  const { courseId, ask } = useLocalSearchParams<{ courseId: string; ask?: string }>();
  const router = useRouter();
  const job = useStudyJob((s) => s.label);
  const [course, setCourse] = useState<Course | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typed, setTyped] = useState(ask ?? "");
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [speak, setSpeak] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    void (async () => {
      setCourse(await getCourse(courseId));
      setMessages(await getChat(courseId));
    })().catch(() => {});
    return () => {
      Speech.stop();
      stopListening();
    };
  }, [courseId]);

  const sending = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);

  const send = useCallback(
    async (text: string) => {
      const q = text.trim();
      if (!q || !course || sending.current) return;
      sending.current = true;
      setTyped("");
      const mine = await addChat({ courseId: course.id, role: "student", text: q, cites: [] });
      const history = [...messages, mine];
      setMessages(history);
      setThinking(true);
      try {
        const hits = await searchCourse(course.id, q);
        const summary = (await getCourseSummary(course.id))?.summary ?? null;
        const r = await courseChat({
          course: `${course.code} ${course.title}`,
          summary,
          sources: hits.map((h) => ({ text: h.text, label: citeLabel(h.cite) })),
          turns: history.map((m) => ({ role: m.role, text: m.text })),
        });
        const reply = await addChat({ courseId: course.id, role: "tutor", text: r.text, cites: r.cited.map((i) => hits[i].cite) });
        setMessages([...history, reply]);
        if (speak && here.current) {
          Speech.stop();
          Speech.speak(toSpeak(r.text.replace(/\[\d+(?:\s*,\s*\d+)*\]/g, "")));
        }
      } catch (e) {
        if (here.current) Alert.alert(tx("Course chat"), e instanceof Error ? e.message : String(e));
      } finally {
        sending.current = false;
        setThinking(false);
      }
    },
    [course, messages, speak],
  );

  // Opened with a question (from the reader or by voice): ask it once.
  const asked = useRef(false);
  useEffect(() => {
    if (ask && course && !asked.current) {
      asked.current = true;
      void send(ask);
    }
  }, [ask, course, send]);

  const talk = async () => {
    if (listening) return stopListening();
    Speech.stop();
    setListening(true);
    setHeard("");
    try {
      const r = await listen({ onPartial: setHeard });
      if (r.status === "success") await send(r.text);
      else if (r.status !== "cancelled") Alert.alert(tx("Voice"), r.error);
    } finally {
      setListening(false);
      setHeard("");
    }
  };

  const clear = () =>
    Alert.alert(tx("Clear this chat?"), tx("The messages are deleted. Your files and notes stay."), [
      { text: tx("Cancel"), style: "cancel" },
      { text: tx("Clear"), style: "destructive", onPress: () => void clearChat(courseId).then(() => setMessages([])) },
    ]);

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: course ? tx("{0} chat", course.code) : tx("Course chat") }} />
      <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        {job && <Text style={kit.muted}>{job}{tx(". Answers wait until it finishes.")}</Text>}
        {messages.length === 0 && (
          <Text style={kit.muted}>{tx("Ask anything about")} {course?.code ?? tx("this course")}{tx(". Answers come from your files and notes, with the page or slide they used.")}</Text>
        )}
        {messages.map((m) => (
          <View key={m.id} style={[styles.bubble, m.role === "student" ? styles.me : styles.tutor]}>
            {m.role === "student" ? <Text style={[styles.text, { color: colors.onAccent }]} selectable>{m.text}</Text> : hasMath(m.text) ? <MathNote body={m.text} /> : <Text style={styles.text} selectable>{m.text}</Text>}
            {m.cites.length > 0 && (
              <View style={kit.chips}>
                {m.cites.map((c, i) => (
                  <TouchableOpacity
                    key={`${c.documentId}-${c.page}-${i}`}
                    onPress={() => router.push(`/study/reader?docId=${encodeURIComponent(c.documentId)}${c.page ? `&page=${c.page}` : ""}`)}
                    accessibilityRole="link"
                    accessibilityLabel={tx("Source {0}, {1}", i + 1, citeLabel(c))}
                    style={styles.cite}
                  >
                    <Ionicons name="document-text-outline" size={14} color={colors.accent} />
                    <Text style={styles.citeText} numberOfLines={1}>{citeLabel(c)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        ))}
        {thinking && <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.md }} />}
        {listening && <Text style={kit.muted}>{heard || tx("Listening…")}</Text>}
      </ScrollView>
      <View style={styles.bar}>
        <TextInput value={typed} onChangeText={setTyped} onSubmitEditing={() => void send(typed)} placeholder={tx("Ask about this course…")} placeholderTextColor={colors.textPlaceholder} style={[kit.input, { flex: 1 }]} accessibilityLabel={tx("Your question")} returnKeyType="send" />
        <TouchableOpacity onPress={() => void talk()} disabled={thinking} accessibilityRole="button" accessibilityLabel={listening ? tx("Stop listening") : tx("Ask by voice")} style={[styles.mic, listening && { backgroundColor: colors.error }]}>
          <Ionicons name={listening ? "stop" : "mic"} size={26} color={colors.onAccent} />
        </TouchableOpacity>
      </View>
      <View style={styles.actions}>
        <View style={styles.speak}>
          <Switch value={speak} onValueChange={setSpeak} accessibilityLabel={tx("Speak replies aloud")} />
          <Text style={kit.muted}>{tx("Speak replies")}</Text>
        </View>
        <Button label={tx("Send")} kind="secondary" onPress={() => void send(typed)} disabled={thinking || !typed.trim()} />
        <Button label={tx("Clear")} kind="quiet" onPress={clear} disabled={!messages.length} />
      </View>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  bubble: { padding: spacing.md, borderRadius: radii.xl, maxWidth: "92%", gap: spacing.sm },
  tutor: { backgroundColor: colors.surface, alignSelf: "flex-start" },
  me: { backgroundColor: colors.accent, alignSelf: "flex-end" },
  text: { ...typography.body, color: colors.textPrimary },
  cite: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32, paddingHorizontal: spacing.sm, borderRadius: radii.full, borderWidth: 1, borderColor: colors.border, maxWidth: 260 },
  citeText: { ...typography.footnote, color: colors.accent, fontWeight: "600" },
  bar: { flexDirection: "row", gap: spacing.sm, alignItems: "center", paddingHorizontal: spacing.xl, paddingTop: spacing.sm },
  mic: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  actions: { flexDirection: "row", gap: spacing.sm, alignItems: "center", paddingHorizontal: spacing.xl, paddingBottom: spacing.xl, paddingTop: spacing.sm },
  speak: { flexDirection: "row", alignItems: "center", gap: spacing.xs, flex: 1 },
});
