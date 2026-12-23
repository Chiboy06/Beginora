// A course's files and what they give you: add a file, watch it being read,
// then its topics, cards, a quiz, a chat or a summary, one tap each.

import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Button, Card, Chip, SectionTitle, kit } from "../Kit";
import { FileRow, pickAndAdd } from "../FileList";
import { getMaterials, removeMaterial } from "../../lib/study/materials";
import { isReady, useImports } from "../../lib/documents/importer";
import { CancelledError, courseSources, getCourseSummary, isStale, summariseCourse, type CourseSummary } from "../../lib/study/summarise";
import { MathNote } from "../MathNote";
import { MathText } from "./MathText";
import { stopStudyAi } from "../../lib/study/ai";
import { getCourse, saveCourse } from "../../lib/study/db";
import type { DocumentRecord } from "../../lib/storage/database";
import type { Course } from "../../lib/study/types";
import { tx } from "../../lib/ui/tr";
import { colors, spacing, typography } from "../../lib/theme";

export function MaterialsTab({ course, onCourse }: { course: Course; onCourse: (c: Course) => void }) {
  const router = useRouter();
  const version = useImports((s) => s.version);
  const [files, setFiles] = useState<DocumentRecord[] | null>(null);
  const [summary, setSummary] = useState<CourseSummary | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const token = useRef({ cancelled: true }) /* true: nothing running */;

  const stop = useCallback(() => {
    if (token.current.cancelled) return;
    token.current.cancelled = true;
    stopStudyAi();
  }, []);

  const load = useCallback(() => {
    void (async () => {
      setFiles(await getMaterials(course.id));
      const s = await getCourseSummary(course.id);
      setSummary(s);
      setStale(s ? isStale(s.sources, await courseSources(course.id)) : false);
    })().catch((e) => console.warn("Course files not loaded:", e));
  }, [course.id]);
  useFocusEffect(load);
  useEffect(load, [load, version]);
  // The summary stops when the course is closed; finished parts are saved.
  useEffect(() => stop, [stop]);

  const ready = (files ?? []).filter(isReady);
  const found = [...new Set([...(summary?.topics ?? []), ...ready.flatMap((f) => f.topics ?? [])])].filter((t) => !course.topics.some((x) => x.toLowerCase() === t.toLowerCase()));

  const addTopics = async (topics: string[]) => {
    const fresh = (await getCourse(course.id)) ?? course;
    const next = { ...fresh, topics: [...new Set([...fresh.topics, ...topics])] };
    await saveCourse(next);
    onCourse(next);
  };

  const remove = (d: DocumentRecord) =>
    Alert.alert(tx("Remove {0}?", d.filename), tx("The copy in Beginora and its summary are deleted. Your original file stays."), [
      { text: tx("Cancel"), style: "cancel" },
      { text: tx("Remove"), style: "destructive", onPress: () => void removeMaterial(d).then(load) },
    ]);

  const summarise = async () => {
    token.current = { cancelled: false };
    setBusy(tx("Starting…"));
    try {
      await summariseCourse(course, setBusy, token.current, !!summary && !stale);
      setOpen(true);
    } catch (e) {
      if (!(e instanceof CancelledError)) Alert.alert(tx("Course summary"), e instanceof Error ? e.message : String(e));
    } finally {
      token.current.cancelled = true;
      setBusy(null);
      load();
    }
  };

  return (
    <View style={{ gap: spacing.sm }}>
      <Button label={files?.length ? tx("Add another file") : tx("Add your first file")} icon="add" kind={ready.length ? "secondary" : "primary"} onPress={() => void pickAndAdd(course.id).then(load)} />
      {files?.length === 0 && <Text style={kit.muted}>{tx("Lecture slides, handouts or past papers: PDF, Word, PowerPoint or text. Beginora reads them on this phone, then finds the topics for you.")}</Text>}
      {(files ?? []).map((f) => (
        <FileRow key={f.id} doc={f} onOpen={() => router.push(`/study/reader?docId=${encodeURIComponent(f.id)}`)} onRemove={() => remove(f)} />
      ))}

      {ready.length > 0 && (
        <>
          <SectionTitle>{tx("Learn from your files")}</SectionTitle>
          <Button label={tx("Ask a question")} icon="chatbubbles-outline" onPress={() => router.push(`/study/chat?courseId=${course.id}`)} />
          <View style={styles.two}>
            <Button label={tx("Make cards")} icon="albums-outline" kind="secondary" style={styles.flex} onPress={() => router.push(`/study/cards?courseId=${course.id}&make=1`)} />
            <Button label={tx("Make a quiz")} icon="help-circle-outline" kind="secondary" style={styles.flex} onPress={() => router.push(`/study/quiz?courseId=${course.id}`)} />
          </View>
        </>
      )}

      {found.length > 0 && (
        <>
          <SectionTitle>{tx("{0} topic{1} found", found.length, found.length === 1 ? "" : "s")}</SectionTitle>
          <Card style={{ gap: spacing.md }}>
            <Text style={kit.muted}>{tx("Tap one to add it, or add them all.")}</Text>
            <View style={kit.chips}>
              {found.map((t) => (
                <Chip key={t} label={`+ ${t}`} onPress={() => void addTopics([t])} />
              ))}
            </View>
            <Button label={tx("Add all topics")} kind="secondary" onPress={() => void addTopics(found)} />
          </Card>
        </>
      )}

      <SectionTitle>{tx("Course summary")}</SectionTitle>
      <Card style={{ gap: spacing.sm }}>
        {!summary && <Text style={kit.muted}>{ready.length ? tx("Made on your phone, one section at a time. You can stop and continue later.") : tx("Add a file or a note first, then build a summary here.")}</Text>}
        {summary && stale && <Text style={[kit.muted, { color: colors.warning }]}>{tx("Out of date: files or notes changed since it was made.")}</Text>}
        {summary && (
          <>
            {open ? <MathNote body={summary.summary} /> : <MathText plain style={styles.body} numberOfLines={6}>{summary.summary}</MathText>}
            <Button label={open ? tx("Show less") : tx("Read all")} kind="quiet" onPress={() => setOpen(!open)} />
          </>
        )}
        {busy ? (
          <View style={styles.busy}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[kit.muted, styles.flex]} accessibilityLiveRegion="polite">{busy}</Text>
            <Button label={tx("Stop")} kind="quiet" onPress={stop} />
          </View>
        ) : (
          <Button label={summary ? (stale ? tx("Update summary") : tx("Rebuild summary")) : tx("Summarise this course")} kind="secondary" icon="sparkles-outline" onPress={() => void summarise()} />
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  two: { flexDirection: "row", gap: spacing.sm },
  body: { ...typography.body, color: colors.textPrimary },
  busy: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
