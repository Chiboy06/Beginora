// Timetable input: say it, type it, or import a PDF or a photo. Whatever the
// route, the classes found are shown for review before anything is saved.

import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { Button, Card, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { VoiceButton } from "../../components/VoiceButton";
import { parseDocument } from "../../lib/documents/parsers";
import { readTimetable, readTimetablePhoto } from "../../lib/study/ai";
import { makeEvent, newCourse, saveEvents } from "../../lib/study/db";
import { askForStudyAlerts, refreshStudyAlerts } from "../../lib/study/alerts";
import type { DraftEvent } from "../../lib/study/parse";
import { CATEGORY_LABELS, WEEKDAYS } from "../../lib/study/types";
import { tx } from "../../lib/ui/tr";
import { colors, radii, spacing, typography } from "../../lib/theme";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default function ImportScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ text?: string }>();
  const [text, setText] = useState(params.text ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DraftEvent[] | null>(null);
  const [source, setSource] = useState("");
  const [until, setUntil] = useState("");

  const read = async (input = text) => {
    if (!input.trim()) return;
    setBusy(tx("Reading the timetable…"));
    try {
      const r = await readTimetable(input);
      setDrafts(r.events);
      setSource(r.source === "rules" ? "" : tx("Read with the {0} model. Check each line.", r.source));
      if (!r.events.length) Alert.alert(tx("No classes found"), tx("Try one class per line, for example: CSC201 lecture Mon and Thu 8:30 to 11 in LT2."));
    } catch (e) {
      Alert.alert(tx("Timetable"), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  // Opened by voice with what was said: read it straight away.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (params.text) void read(params.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.text]);

  const pdf = async () => {
    const pick = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true });
    if (pick.canceled || !pick.assets?.[0]) return;
    const a = pick.assets[0];
    setBusy(tx("Reading the PDF…"));
    try {
      const t = await parseDocument(a.uri, a.name ?? "timetable.pdf", a.mimeType);
      setText(t.slice(0, 8000));
      await read(t);
    } catch (e) {
      Alert.alert("PDF", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const photo = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert(tx("Permission"), camera ? tx("Camera access is off for Beginora.") : tx("Photo access is off for Beginora."));
    const pick = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });
    if (pick.canceled || !pick.assets?.[0]) return;
    setBusy(tx("Reading the photo. On the phone this can take a minute…"));
    try {
      const t = await readTimetablePhoto(pick.assets[0].uri);
      setText(t);
      await read(t);
    } catch (e) {
      Alert.alert(tx("Photo"), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!drafts?.length) return;
    if (until && !DATE.test(until)) return Alert.alert(tx("Semester end"), tx("Use the form 2027-03-31, or leave it empty."));
    setBusy(tx("Saving…"));
    try {
      const events = [];
      for (const d of drafts) {
        const course = d.code ? await newCourse({ code: d.code, title: "", credits: null }) : null;
        events.push(makeEvent({ title: d.title, category: d.category, rules: d.rules, courseId: course?.id ?? null, location: d.location, alerts: d.alerts, endDate: until || null }));
      }
      await saveEvents(events);
      await askForStudyAlerts();
      await refreshStudyAlerts().catch(() => 0);
      router.back();
    } finally {
      setBusy(null);
    }
  };

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.muted}>{tx("Say or type your classes, for example: “CSC201 lecture, Mondays and Thursdays 8:30 to 11, LT2, remind me 30 minutes before”.")}</Text>
          <View style={styles.row}>
            <TextInput value={text} onChangeText={setText} placeholder={"CSC201 lecture Mon Thu 8:30-11 LT2\nMTH101 tutorial Wed 2-4pm"} placeholderTextColor={colors.textPlaceholder} style={[kit.input, styles.flex, { minHeight: 120, textAlignVertical: "top" }]} multiline accessibilityLabel={tx("Timetable")} />
            <VoiceButton onTranscript={(t) => setText((p) => (p ? `${p}\n${t}` : t))} />
          </View>
          <Button label={tx("Read timetable")} onPress={() => void read()} disabled={!text.trim() || !!busy} />
          <View style={styles.row}>
            <Button label="PDF" kind="secondary" icon="document-outline" onPress={() => void pdf()} disabled={!!busy} style={styles.flex} />
            <Button label={tx("Photo")} kind="secondary" icon="images-outline" onPress={() => void photo(false)} disabled={!!busy} style={styles.flex} />
            <Button label={tx("Camera")} kind="secondary" icon="camera-outline" onPress={() => void photo(true)} disabled={!!busy} style={styles.flex} />
          </View>
        </Card>
        {busy && (
          <View style={styles.busy}>
            <ActivityIndicator color={colors.accent} />
            <Text style={kit.muted}>{busy}</Text>
          </View>
        )}

        {drafts && drafts.length > 0 && (
          <>
            <SectionTitle>{tx("Found {0} — check before saving", drafts.length)}</SectionTitle>
            {source ? <Text style={kit.muted}>{source}</Text> : null}
            {drafts.map((d, i) => (
              <View key={i} style={styles.draft}>
                <View style={styles.flex}>
                  <Text style={styles.name}>{d.title}</Text>
                  {d.rules.map((r, j) => (
                    <Text key={j} style={styles.text}>{r.days.map((x) => WEEKDAYS[x]).join(", ")} · {r.start}–{r.end}</Text>
                  ))}
                  <Text style={kit.muted}>{[CATEGORY_LABELS[d.category], d.location, d.alerts.length ? tx("alerts {0} min before", d.alerts.join(", ")) : tx("no alerts")].filter(Boolean).join(" · ")}</Text>
                </View>
                <TouchableOpacity onPress={() => setDrafts(drafts.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel={tx("Remove {0}", d.title)} style={styles.icon}>
                  <Ionicons name="close-circle-outline" size={24} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
            ))}
            <Card style={{ gap: spacing.sm }}>
              <Text style={kit.fieldLabel}>{tx("Semester ends (optional)")}</Text>
              <TextInput value={until} onChangeText={setUntil} placeholder="2027-03-31" placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel={tx("Last day of the semester")} />
              <Text style={kit.muted}>{tx("Courses are made from the codes. You can change any class after saving.")}</Text>
            </Card>
            <Button label={tx("Save {0} class{1}", drafts.length, drafts.length === 1 ? "" : "es")} onPress={() => void save()} disabled={!!busy} />
          </>
        )}
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  busy: { flexDirection: "row", gap: spacing.sm, alignItems: "center", padding: spacing.md },
  draft: { flexDirection: "row", alignItems: "center", backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md, gap: spacing.sm },
  name: { ...typography.headline, color: colors.textPrimary },
  text: { ...typography.subheadline, color: colors.textSecondary },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
