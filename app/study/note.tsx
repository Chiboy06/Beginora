// A study note: Markdown, code blocks and $LaTeX$, typed or dictated; the
// student's own diagrams, which the AI reads and gives feedback on; listen to
// it like a podcast; a spoken walk-through; and questions or flashcards made
// from it.

import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { v4 as uuid } from "uuid";
import { Button, Card, Chip, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { VoiceButton } from "../../components/VoiceButton";
import { MathNote } from "../../components/MathNote";
import { deleteNote, getCourse, getNote, makeCard, saveCard, saveNote, savePractice } from "../../lib/study/db";
import { indexNote, unindexNote } from "../../lib/study/materials";
import { generateCards, generateQuestions, readDiagram } from "../../lib/study/ai";
import { noteToSpeech } from "../../lib/study/speech";
import { useReader } from "../../lib/study/use-reader";
import type { Course, StudyNote } from "../../lib/study/types";
import { colors, radii, spacing, typography } from "../../lib/theme";
import { tx } from "../../lib/ui/tr";
import { nowMs } from "../../lib/study/recurrence";

const IMAGE_DIR = `${FileSystem.documentDirectory}study-images/`;

export default function NoteScreen() {
  const params = useLocalSearchParams<{ id?: string; courseId?: string; kind?: string }>();
  const router = useRouter();
  const [note, setNote] = useState<StudyNote | null>(null);
  const [course, setCourse] = useState<Course | null>(null);
  const [editing, setEditing] = useState(!params.id);
  const [busy, setBusy] = useState<string | null>(null);
  // The body box is uncontrolled (fast typing); dictation remounts it with the new text.
  // What is on screen, including typing not saved yet.
  const live = useRef<StudyNote | null>(null);
  const dirty = useRef(false);
  const [bodyKey, setBodyKey] = useState(0);
  const [draft, setDraft] = useState("");
  const [, setTick] = useState(0);

  useEffect(() => {
    void (async () => {
      const existing = params.id ? await getNote(params.id) : null;
      const n: StudyNote = existing ?? {
        id: uuid(),
        courseId: params.courseId ?? "",
        topic: null,
        title: "",
        body: "",
        kind: params.kind === "formula" ? "formula" : "note",
        images: [],
        createdAt: nowMs(),
        updatedAt: nowMs(),
      };
      live.current = n;
      setDraft(n.body);
      setNote(n);
      setCourse(await getCourse(n.courseId));
    })().catch(() => {});
  }, [params.id, params.courseId, params.kind]);

  // Index the note for course search once, when the student leaves it.
  const lastSaved = useRef<StudyNote | null>(null);
  useEffect(
    () => () => {
      const n = live.current;
      if (n && dirty.current && (n.title.trim() || n.body.trim())) {
        // Leaving with the keyboard open fires no blur, so save here.
        const last = { ...n, updatedAt: nowMs() };
        void saveNote(last).then(() => indexNote(last)).catch(() => {});
      } else if (lastSaved.current) void indexNote(lastSaved.current);
    },
    [],
  );

  const speech = useMemo(() => noteToSpeech(`${note?.title ?? ""}.\n${editing ? "" : note?.body ?? ""}`), [note, editing]);
  const reader = useReader(speech);

  if (!note) return <GlassScreen><Text style={[kit.muted, kit.screenPad]}>{tx("Loading…")}</Text></GlassScreen>;

  const edit = (patch: Partial<StudyNote>) => {
    live.current = { ...(live.current ?? note), ...patch };
    dirty.current = true;
  };
  const current = (): StudyNote => ({ ...(live.current ?? note), updatedAt: nowMs() });
  const save = async (patch: Partial<StudyNote> = {}) => {
    edit(patch);
    dirty.current = false;
    const n = current();
    setNote(n);
    await saveNote(n);
    lastSaved.current = n;
    return n;
  };
  const context = () => {
    const n = current();
    const readings = n.images.map((i) => i.reading).filter(Boolean).join("\n");
    return `${n.title}\n${n.body}${readings ? `\nDiagrams:\n${readings}` : ""}`;
  };

  const addImage = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert(tx("Permission"), camera ? tx("Camera access is off for Beginora.") : tx("Photo access is off for Beginora."));
    const pick = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.7 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7 });
    if (pick.canceled || !pick.assets?.[0]) return;
    // Picker files live in the cache, which Android may clear; keep a copy.
    await FileSystem.makeDirectoryAsync(IMAGE_DIR, { intermediates: true }).catch(() => {});
    const src = pick.assets[0].uri;
    const dest = `${IMAGE_DIR}${uuid()}${src.match(/\.\w+$/)?.[0] ?? ".jpg"}`;
    await FileSystem.copyAsync({ from: src, to: dest });
    await save({ images: [...current().images, { uri: dest, reading: null }] });
  };

  const read = async (i: number) => {
    setBusy(tx("Reading the diagram. On the phone this can take a minute…"));
    try {
      const n = current();
      const r = await readDiagram(n.images[i].uri, { course: course?.code ?? "", topic: n.topic, note: n.body });
      // The student may have kept typing: change only this picture.
      const uri = n.images[i].uri;
      await save({ images: current().images.map((img) => (img.uri === uri ? { ...img, reading: `${r.text}\n(read by the ${r.source} model)` } : img)) });
    } catch (e) {
      Alert.alert(tx("Diagram"), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const removeImage = (i: number) =>
    Alert.alert(tx("Remove this diagram?"), undefined, [
      { text: tx("Cancel"), style: "cancel" },
      {
        text: tx("Remove"),
        style: "destructive",
        onPress: () => {
          void FileSystem.deleteAsync(note.images[i].uri, { idempotent: true });
          void save({ images: current().images.filter((img) => img.uri !== note.images[i].uri) });
        },
      },
    ]);

  const makeQuestions = async () => {
    await save();
    setBusy(tx("Writing practice questions…"));
    try {
      const qs = await generateQuestions({ course: course?.code ?? "", topic: note.topic, notes: context() });
      for (const q of qs) {
        await savePractice({ id: uuid(), courseId: note.courseId, topic: note.topic, question: q.question, solution: q.solution, answer: null, source: "ai", mark: null, sure: null, score: null, outOf: null, createdAt: nowMs(), markedAt: null, quizId: null, kind: "short", choices: null, cite: null });
      }
      router.push(`/study/practice?courseId=${note.courseId}`);
    } catch (e) {
      Alert.alert(tx("Questions"), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const makeCards = async () => {
    await save();
    setBusy(tx("Making flashcards…"));
    try {
      const cards = await generateCards({ course: course?.code ?? "", notes: context() });
      for (const c of cards) await saveCard(makeCard({ courseId: note.courseId, topic: note.topic, ...c }));
      router.push(`/study/cards?courseId=${note.courseId}`);
    } catch (e) {
      Alert.alert(tx("Flashcards"), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = () =>
    Alert.alert(tx("Delete this note?"), tx("Its diagrams go too."), [
      { text: tx("Cancel"), style: "cancel" },
      {
        text: tx("Delete"),
        style: "destructive",
        onPress: () => {
          for (const img of note.images) void FileSystem.deleteAsync(img.uri, { idempotent: true });
          lastSaved.current = null;
          dirty.current = false;
          void deleteNote(note.id)
            .then(() => unindexNote(note.id, note.courseId))
            .then(() => router.back());
        },
      },
    ]);

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: note.kind === "formula" ? tx("Formula sheet") : tx("Note") }} />
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <TextInput
          defaultValue={note.title}
          onChangeText={(t) => edit({ title: t.trim().slice(0, 120) })}
          onEndEditing={() => void save()}
          placeholder={tx("Title")}
          placeholderTextColor={colors.textPlaceholder}
          style={[kit.input, styles.title]}
          accessibilityLabel={tx("Note title")}
        />
        {course && course.topics.length > 0 && (
          <View style={kit.chips}>
            {course.topics.map((t) => (
              <Chip key={t} label={t} selected={note.topic === t} onPress={() => void save({ topic: note.topic === t ? null : t })} />
            ))}
          </View>
        )}

        <View style={kit.chips}>
          <Chip label={tx("Write")} selected={editing} onPress={() => {
              setDraft(current().body);
              setEditing(true);
            }} />
          <Chip label={tx("Read")} selected={!editing} onPress={() => void save().then(() => setEditing(false))} />
        </View>

        {editing ? (
          <View style={styles.row}>
            <TextInput
              key={bodyKey}
              defaultValue={draft}
              onChangeText={(t) => edit({ body: t })}
              onEndEditing={() => void save()}
              placeholder={"Markdown, code and equations:\n# Heading\nThe area is $A = \\pi r^2$\n```python\nprint('hi')\n```"}
              placeholderTextColor={colors.textPlaceholder}
              style={[kit.input, styles.flex, styles.body]}
              multiline
              autoCapitalize="sentences"
              accessibilityLabel={tx("Note text")}
            />
            <VoiceButton
              onTranscript={(t) => {
                const was = current().body;
                const body = was ? `${was}${was.endsWith("\n") ? "" : " "}${t}` : t;
                setDraft(body);
                setBodyKey((k) => k + 1);
                void save({ body });
              }}
            />
          </View>
        ) : (
          <Card>{note.body.trim() ? <MathNote body={note.body} /> : <Text style={kit.muted}>{tx("Nothing written yet.")}</Text>}</Card>
        )}

        {!editing && speech.length > 1 && (
          <Card style={{ gap: spacing.sm }}>
            <Text style={kit.fieldLabel}>{tx("Listen")}</Text>
            <Text style={kit.muted} numberOfLines={2}>{reader.playing ? speech[reader.index] : tx("{0} sentences", speech.length)}</Text>
            <View style={styles.player}>
              <PlayerButton icon="play-skip-back" label={tx("Back one sentence")} onPress={reader.back} />
              <PlayerButton icon={reader.playing ? "pause" : "play"} label={reader.playing ? tx("Pause") : tx("Play")} onPress={reader.playing ? reader.pause : reader.play} big />
              <PlayerButton icon="play-skip-forward" label={tx("Forward one sentence")} onPress={reader.forward} />
              <Chip label={`${reader.rate}×`} onPress={() => reader.setRate(reader.rate >= 1.5 ? 0.75 : reader.rate + 0.25)} />
            </View>
          </Card>
        )}

        <SectionTitle>{tx("Diagrams")}</SectionTitle>
        <Text style={kit.muted}>{tx("Add your own diagrams. The AI says what it sees and what looks wrong or missing.")}</Text>
        {note.images.map((img, i) => (
          <Card key={img.uri} style={{ gap: spacing.sm }}>
            <Image source={{ uri: img.uri }} style={styles.image} resizeMode="contain" accessibilityLabel={img.reading ? tx("Diagram: {0}", img.reading.slice(0, 120)) : tx("Diagram")} />
            {img.reading ? <Text style={styles.text}>{img.reading}</Text> : null}
            <View style={styles.row}>
              <Button label={img.reading ? tx("Read again") : tx("Read with AI")} kind="secondary" icon="eye-outline" onPress={() => void read(i)} disabled={!!busy} style={styles.flex} />
              <Button label={tx("Remove")} kind="danger" onPress={() => removeImage(i)} />
            </View>
          </Card>
        ))}
        <View style={styles.row}>
          <Button label={tx("Photo")} kind="secondary" icon="images-outline" onPress={() => void addImage(false)} style={styles.flex} />
          <Button label={tx("Camera")} kind="secondary" icon="camera-outline" onPress={() => void addImage(true)} style={styles.flex} />
        </View>

        {busy && (
          <View style={styles.row}>
            <ActivityIndicator color={colors.accent} />
            <Text style={kit.muted}>{busy}</Text>
          </View>
        )}

        <SectionTitle>{tx("Learn it")}</SectionTitle>
        <Button label={tx("Talk me through it")} icon="chatbubbles-outline" onPress={() => void save().then(() => router.push(`/study/tutor?noteId=${note.id}`))} disabled={!!busy} />
        <View style={styles.row}>
          <Button label={tx("Questions")} kind="secondary" icon="help-circle-outline" onPress={() => void makeQuestions()} disabled={!!busy} style={styles.flex} />
          <Button label={tx("Flashcards")} kind="secondary" icon="albums-outline" onPress={() => void makeCards()} disabled={!!busy} style={styles.flex} />
        </View>
        <Button label={tx("Save")} kind="quiet" onPress={() => void save().then(() => setTick((t) => t + 1))} />
        {params.id && <Button label={tx("Delete note")} kind="danger" icon="trash-outline" onPress={remove} />}
      </ScrollView>
    </GlassScreen>
  );
}

function PlayerButton({ icon, label, onPress, big }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void; big?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[styles.pbtn, big && styles.pbig]}>
      <Ionicons name={icon} size={big ? 28 : 22} color={big ? colors.onAccent : colors.accent} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  title: { ...typography.headline },
  body: { minHeight: 220, textAlignVertical: "top", fontFamily: "monospace", fontSize: 14 },
  text: { ...typography.subheadline, color: colors.textPrimary },
  image: { width: "100%", height: 220, borderRadius: radii.md, backgroundColor: colors.surfaceMuted },
  player: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  pbtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: colors.accentMuted },
  pbig: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.accent },
});
