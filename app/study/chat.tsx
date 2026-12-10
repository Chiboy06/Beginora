// Chat with one course. Each question searches only that course's files and
// notes; the answer cites them, and a citation opens the page in the reader.
// Local first: phone model, then online. Voice in, and optionally voice out.

import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Speech from "expo-speech";
import { Button, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { addChat, clearChat, getChat, getCourse } from "../../lib/study/db";
import { courseChat } from "../../lib/study/ai";
import { citeLabel, searchCourse, useStudyJob } from "../../lib/study/materials";
import { getCourseSummary } from "../../lib/study/summarise";
import { listen, stopListening } from "../../lib/voice/listen";
import type { ChatMessage, Course } from "../../lib/study/types";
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
  const [noSearch, setNoSearch] = useState(false);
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

  const send = useCallback(
    async (text: string) => {
      const q = text.trim();
      if (!q || !course || thinking) return;
      setTyped("");
      const mine = await addChat({ courseId: course.id, role: "student", text: q, cites: [] });
      const history = [...messages, mine];
      setMessages(history);
      setThinking(true);
      try {
        const hits = await searchCourse(course.id, q);
        setNoSearch(hits === null);
        const summary = (await getCourseSummary(course.id))?.summary ?? null;
        const r = await courseChat({
          course: `${course.code} ${course.title}`,
          summary,
          sources: (hits ?? []).map((h) => ({ text: h.text, label: citeLabel(h.cite) })),
          turns: history.map((m) => ({ role: m.role, text: m.text })),
        });
        const reply = await addChat({ courseId: course.id, role: "tutor", text: r.text, cites: r.cited.map((i) => hits![i].cite) });
        setMessages([...history, reply]);
        if (speak) {
          Speech.stop();
          Speech.speak(r.text.replace(/\[\d+(?:\s*,\s*\d+)*\]/g, ""));
        }
      } catch (e) {
        Alert.alert("Course chat", e instanceof Error ? e.message : String(e));
      } finally {
        setThinking(false);
      }
    },
    [course, messages, speak, thinking],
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
      else if (r.status !== "cancelled") Alert.alert("Voice", r.error);
    } finally {
      setListening(false);
      setHeard("");
    }
  };

  const clear = () =>
    Alert.alert("Clear this chat?", "The messages are deleted. Your files and notes stay.", [
      { text: "Cancel", style: "cancel" },
      { text: "Clear", style: "destructive", onPress: () => void clearChat(courseId).then(() => setMessages([])) },
    ]);

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: course ? `${course.code} chat` : "Course chat" }} />
      <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        {job && <Text style={kit.muted}>{job}. Answers wait until it finishes.</Text>}
        {noSearch && <Text style={kit.muted}>No document-search model is installed, so answers use the course summary only. Add one (such as all-MiniLM-L6-v2) in Settings, Download a Model.</Text>}
        {messages.length === 0 && (
          <Text style={kit.muted}>Ask anything about {course?.code ?? "this course"}. Answers come from your files and notes, with the page or slide they used.</Text>
        )}
        {messages.map((m) => (
          <View key={m.id} style={[styles.bubble, m.role === "student" ? styles.me : styles.tutor]}>
            <Text style={[styles.text, m.role === "student" && { color: colors.onAccent }]} selectable>{m.text}</Text>
            {m.cites.length > 0 && (
              <View style={kit.chips}>
                {m.cites.map((c, i) => (
                  <TouchableOpacity
                    key={`${c.documentId}-${c.page}-${i}`}
                    onPress={() => router.push(`/study/reader?docId=${encodeURIComponent(c.documentId)}${c.page ? `&page=${c.page}` : ""}`)}
                    accessibilityRole="link"
                    accessibilityLabel={`Source ${i + 1}, ${citeLabel(c)}`}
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
        {listening && <Text style={kit.muted}>{heard || "Listening…"}</Text>}
      </ScrollView>
      <View style={styles.bar}>
        <TextInput value={typed} onChangeText={setTyped} onSubmitEditing={() => void send(typed)} placeholder="Ask about this course…" placeholderTextColor={colors.textPlaceholder} style={[kit.input, { flex: 1 }]} accessibilityLabel="Your question" returnKeyType="send" />
        <TouchableOpacity onPress={() => void talk()} disabled={thinking} accessibilityRole="button" accessibilityLabel={listening ? "Stop listening" : "Ask by voice"} style={[styles.mic, listening && { backgroundColor: colors.error }]}>
          <Ionicons name={listening ? "stop" : "mic"} size={26} color={colors.onAccent} />
        </TouchableOpacity>
      </View>
      <View style={styles.actions}>
        <View style={styles.speak}>
          <Switch value={speak} onValueChange={setSpeak} accessibilityLabel="Speak replies aloud" />
          <Text style={kit.muted}>Speak replies</Text>
        </View>
        <Button label="Send" kind="secondary" onPress={() => void send(typed)} disabled={thinking || !typed.trim()} />
        <Button label="Clear" kind="quiet" onPress={clear} disabled={!messages.length} />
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
