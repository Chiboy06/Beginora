// A course's files and its summary: add lecture files (PDF, Word, PowerPoint,
// text), open them in the reader, and build the course summary and topic list
// from the files and notes.

import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { Button, Card, SectionTitle, kit } from "../Kit";
import { addMaterial, getMaterials, removeMaterial } from "../../lib/study/materials";
import { CancelledError, courseSources, getCourseSummary, getDocSummary, isStale, summariseCourse, type CourseSummary, type DocSummary } from "../../lib/study/summarise";
import { classifyDocument } from "../../lib/documents/parsers";
import { EmbeddingModelMissingError } from "../../lib/llm/embed-engine";
import { saveCourse } from "../../lib/study/db";
import type { DocumentRecord } from "../../lib/storage/database";
import type { Course } from "../../lib/study/types";
import { colors, radii, spacing, typography } from "../../lib/theme";

export function MaterialsTab({ course, onCourse }: { course: Course; onCourse: (c: Course) => void }) {
  const router = useRouter();
  const [files, setFiles] = useState<(DocumentRecord & { summary: DocSummary })[]>([]);
  const [summary, setSummary] = useState<CourseSummary | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const token = useRef({ cancelled: false });

  const load = useCallback(() => {
    void (async () => {
      const docs = await getMaterials(course.id);
      setFiles(await Promise.all(docs.map(async (d) => ({ ...d, summary: await getDocSummary(d.id) }))));
      const s = await getCourseSummary(course.id);
      setSummary(s);
      setStale(s ? isStale(s.sources, await courseSources(course.id)) : false);
    })().catch(() => {});
  }, [course.id]);
  useFocusEffect(load);
  useEffect(() => () => void (token.current.cancelled = true), []);

  const add = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    const name = a.name ?? "file";
    if (/\.ppt$/i.test(name)) return Alert.alert("Old PowerPoint file", "Save it as .pptx and try again.");
    if (!classifyDocument(name, a.mimeType)) return Alert.alert("Not supported", "Add a PDF, Word (.docx), PowerPoint (.pptx), text or Markdown file.");
    setBusy(`Reading ${name}…`);
    try {
      await addMaterial(course.id, { uri: a.uri, name, mimeType: a.mimeType ?? null, size: a.size ?? 0 }, (p) =>
        setBusy(p.phase === "embedding" ? `Indexing ${name}: ${p.done} of ${p.total}` : p.phase === "parsing" ? `Reading ${name}…` : "Saving…"),
      );
      load();
    } catch (e) {
      if (e instanceof EmbeddingModelMissingError) {
        Alert.alert("Search model needed", "Course files need a document-search model, such as all-MiniLM-L6-v2 or Nomic Embed. Add one in Settings, Download a Model.");
      } else {
        Alert.alert("Couldn't add the file", e instanceof Error ? e.message : String(e));
      }
    } finally {
      setBusy(null);
    }
  };

  const remove = (d: DocumentRecord) =>
    Alert.alert(`Remove ${d.filename}?`, "The file and its summary are deleted from this course.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void removeMaterial(d).then(load) },
    ]);

  const summarise = async () => {
    token.current = { cancelled: false };
    setBusy("Starting…");
    try {
      await summariseCourse(course, setBusy, token.current);
      setOpen(true);
    } catch (e) {
      if (!(e instanceof CancelledError)) Alert.alert("Course summary", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      load();
    }
  };

  const useTopics = () => {
    if (!summary?.topics.length) return;
    const next = { ...course, topics: [...new Set([...course.topics, ...summary.topics])] };
    void saveCourse(next).then(() => onCourse(next));
    Alert.alert("Topics", `${summary.topics.length} topics added to ${course.code}. Practice and your weakest-course ranking use them.`);
  };

  const fileState = (s: DocSummary) =>
    s.state === "done" ? "Summarised" : s.state === "running" ? `Summary paused (${s.parts.length} sections done)` : s.state === "failed" ? "Summary failed" : "Indexed";

  return (
    <View style={{ gap: spacing.sm }}>
      <SectionTitle>Course summary</SectionTitle>
      <Card style={{ gap: spacing.sm }}>
        {!summary && <Text style={kit.muted}>Add your lecture files, then build a summary and topic list from them and your notes. It runs on your phone, one section at a time.</Text>}
        {summary && stale && <Text style={[kit.muted, { color: colors.warning }]}>Out of date: files or notes changed since it was made.</Text>}
        {summary && (
          <>
            <Text style={styles.body} numberOfLines={open ? undefined : 6} selectable>{summary.summary}</Text>
            <Button label={open ? "Show less" : "Read all"} kind="quiet" onPress={() => setOpen(!open)} />
            {summary.topics.length > 0 && <Button label="Use these topics for the course" kind="secondary" icon="list-outline" onPress={useTopics} />}
          </>
        )}
        {busy ? (
          <View style={styles.busy}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[kit.muted, { flex: 1 }]}>{busy}</Text>
            <Button label="Stop" kind="quiet" onPress={() => (token.current.cancelled = true)} />
          </View>
        ) : (
          <Button label={summary ? (stale ? "Update summary" : "Rebuild summary") : "Summarise this course"} icon="sparkles-outline" onPress={() => void summarise()} />
        )}
      </Card>

      <SectionTitle action={{ label: "Add file", onPress: () => void add() }}>Files</SectionTitle>
      {files.length === 0 && <Text style={kit.muted}>No files yet. Add lecture slides, handouts or past papers (PDF, Word, PowerPoint).</Text>}
      {files.map((f) => (
        <TouchableOpacity
          key={f.id}
          onPress={() => router.push(`/study/reader?docId=${encodeURIComponent(f.id)}`)}
          onLongPress={() => remove(f)}
          style={styles.row}
          accessibilityRole="button"
          accessibilityLabel={`${f.filename}, ${fileState(f.summary)}`}
          accessibilityHint="Opens the file. Long-press to remove it."
        >
          <Ionicons name={/\.pptx$/i.test(f.filename) ? "easel-outline" : "document-outline"} size={22} color={colors.accent} />
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>{f.filename}</Text>
            <Text style={kit.muted}>{`${f.chunkCount} passages · ${fileState(f.summary)}`}</Text>
          </View>
        </TouchableOpacity>
      ))}
      {files.length > 0 && <Text style={kit.muted}>Tap a file to read it. Long-press to remove it.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { ...typography.body, color: colors.textPrimary },
  busy: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md, minHeight: 56 },
  name: { ...typography.headline, color: colors.textPrimary },
});
