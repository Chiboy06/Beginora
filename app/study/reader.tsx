// Reads a course file page by page (PDF pages, slides) inside the app, as text.
// Tap a page to ask about it, or make cards or questions from it.
// "Listen" reads it aloud; "Open original" hands the kept file to the phone.
// shortcut: text-only pages; render real PDF pages when students ask for layout.

import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Sharing from "expo-sharing";
import { v4 as uuid } from "uuid";
import { Button, Card, Chip, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { getDocumentChunks, getDocuments, type DocumentRecord } from "../../lib/storage/database";
import { joinChunks } from "../../lib/documents/chunker";
import { generateCards, generateQuestions } from "../../lib/study/ai";
import { getCourse, makeCard, saveCard, savePractice } from "../../lib/study/db";
import { explainPage, setReading } from "../../lib/study/agent";
import { noteToSpeech } from "../../lib/study/speech";
import { useReader } from "../../lib/study/use-reader";
import { nowMs } from "../../lib/study/recurrence";
import { tx } from "../../lib/ui/tr";
import { colors, spacing, typography } from "../../lib/theme";

interface Page { page: number | null; text: string }

const VIEWABLE = { viewAreaCoveragePercentThreshold: 50 };

export default function ReaderScreen() {
  const { docId, page } = useLocalSearchParams<{ docId: string; page?: string }>();
  const router = useRouter();
  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [pages, setPages] = useState<Page[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const scroll = useRef<FlatList<Page>>(null);

  useEffect(() => {
    void (async () => {
      setDoc((await getDocuments()).find((d) => d.id === docId) ?? null);
      const chunks = await getDocumentChunks(docId);
      const byPage = new Map<number | null, string[]>();
      for (const c of chunks) byPage.set(c.page, [...(byPage.get(c.page) ?? []), c.text]);
      setPages([...byPage].map(([p, texts]) => ({ page: p, text: joinChunks(texts) })));
    })().catch(() => setPages([]));
  }, [docId]);

  const speech = useMemo(() => (pages ?? []).flatMap((p) => noteToSpeech(p.text)), [pages]);
  const reader = useReader(speech);
  const slides = doc ? /\.pptx$/i.test(doc.filename) : false;
  const pageName = (p: number | null) => (p ? (slides ? tx("Slide {0}", p) : tx("Page {0}", p)) : "Text");

  // Opened from a citation: go to its page once the list is there.
  const start = pages?.findIndex((p) => p.page === Number(page)) ?? -1;
  useEffect(() => {
    if (start > 0) scroll.current?.scrollToIndex({ index: start, animated: false });
  }, [start]);

  // The page on screen, for "explain this page" in Talk.
  const [onScreen, setOnScreen] = useState(0);
  const [watch] = useState(() => ({ viewableItems }: { viewableItems: { index?: number | null }[] }) => setOnScreen(viewableItems[0]?.index ?? 0));
  useEffect(() => {
    const p = pages?.[onScreen];
    if (p && doc?.courseId) setReading({ courseId: doc.courseId, ask: explainPage(p.page ? `page ${p.page}` : "the text", doc.filename, p.text) });
  }, [pages, doc, onScreen]);

  const make = async (kind: "cards" | "questions", text: string, p: number | null) => {
    if (!doc?.courseId) return;
    const course = await getCourse(doc.courseId);
    setBusy(kind === "cards" ? tx("Making flashcards…") : tx("Writing questions…"));
    try {
      const topic = `${doc.filename}${p ? `, ${pageName(p).toLowerCase()}` : ""}`;
      if (kind === "cards") {
        const cards = await generateCards({ course: course?.code ?? "", notes: text, count: 5 });
        for (const c of cards) await saveCard(makeCard({ courseId: doc.courseId, front: c.front, back: c.back, topic }));
        Alert.alert(tx("Flashcards"), tx("{0} cards added. Check them in Flashcards.", cards.length));
      } else {
        const qs = await generateQuestions({ course: course?.code ?? "", topic, notes: text, count: 3 });
        for (const q of qs) {
          await savePractice({
            id: uuid(), courseId: doc.courseId, topic, question: q.question, solution: q.solution, answer: null, source: "ai", mark: null, sure: null,
            score: null, outOf: null, createdAt: nowMs(), markedAt: null, quizId: null, kind: "short", choices: null,
            cite: { documentId: doc.id, filename: doc.filename, page: p },
          });
        }
        Alert.alert(tx("Practice"), tx("{0} questions added to Practice.", qs.length));
      }
    } catch (e) {
      Alert.alert(kind === "cards" ? tx("Flashcards") : tx("Practice"), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const pageMenu = (p: { page: number | null; text: string }) =>
    Alert.alert(pageName(p.page), tx("What would you like to do with this page?"), [
      { text: tx("Ask about it"), onPress: () => doc?.courseId && router.push(`/study/chat?courseId=${doc.courseId}&ask=${encodeURIComponent(explainPage(pageName(p.page), doc.filename, p.text))}`) },
      { text: tx("Make flashcards"), onPress: () => void make("cards", p.text, p.page) },
      { text: tx("Make questions"), onPress: () => void make("questions", p.text, p.page) },
    ], { cancelable: true }); // Android shows three buttons at most; tapping outside cancels

  const openOriginal = async () => {
    if (!doc?.fileUri) return;
    if (!(await Sharing.isAvailableAsync())) return Alert.alert(tx("Open original"), tx("This phone can't hand files to other apps."));
    await Sharing.shareAsync(doc.fileUri, { dialogTitle: doc.filename }).catch((e) => Alert.alert(tx("Open original"), String(e)));
  };

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: doc?.filename ?? tx("Reader") }} />
      <View style={styles.player}>
        <TouchableOpacity onPress={reader.back} accessibilityRole="button" accessibilityLabel={tx("Back one sentence")} style={styles.icon}>
          <Ionicons name="play-skip-back" size={22} color={colors.accent} />
        </TouchableOpacity>
        <TouchableOpacity onPress={reader.playing ? reader.pause : reader.play} accessibilityRole="button" accessibilityLabel={reader.playing ? tx("Pause reading") : tx("Listen to this file")} style={[styles.icon, styles.play]}>
          <Ionicons name={reader.playing ? "pause" : "play"} size={24} color={colors.onAccent} />
        </TouchableOpacity>
        <TouchableOpacity onPress={reader.forward} accessibilityRole="button" accessibilityLabel={tx("Forward one sentence")} style={styles.icon}>
          <Ionicons name="play-skip-forward" size={22} color={colors.accent} />
        </TouchableOpacity>
        <Chip label={`${reader.rate}×`} onPress={() => reader.setRate(reader.rate >= 1.5 ? 0.75 : reader.rate + 0.25)} />
        {doc?.fileUri && <Button label={tx("Open original")} kind="quiet" icon="open-outline" onPress={() => void openOriginal()} />}
      </View>
      {busy && <Text style={[kit.muted, { paddingHorizontal: spacing.xl }]}>{busy}</Text>}
      <FlatList
        ref={scroll}
        data={pages ?? []}
        onViewableItemsChanged={watch}
        viewabilityConfig={VIEWABLE}
        keyExtractor={(p) => String(p.page)}
        contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          // Far pages are not measured yet: go near, let them draw, then land.
          scroll.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
          setTimeout(() => scroll.current?.scrollToIndex({ index, animated: false }), 120);
        }}
        ListHeaderComponent={pages?.length && doc?.courseId ? <Text style={kit.muted}>{tx("Tap a page to ask about it or make cards and questions from it.")}</Text> : undefined}
        ListEmptyComponent={pages ? <Text style={kit.body}>{tx("There is no text to show for this file. If it is a scan, take photos of its pages instead.")}</Text> : <ActivityIndicator color={colors.accent} />}
        renderItem={({ item: p }) => (
          <TouchableOpacity onPress={() => pageMenu(p)} disabled={!doc?.courseId} accessibilityRole="button" accessibilityHint={tx("Ask, flashcards and questions")} activeOpacity={0.9}>
            <Card style={{ gap: spacing.xs }}>
              <Text style={styles.pageName}>{pageName(p.page)}</Text>
              <Text style={styles.text}>{p.text}</Text>
            </Card>
          </TouchableOpacity>
        )}
      />
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  player: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.xl, paddingTop: spacing.sm, flexWrap: "wrap" },
  icon: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  play: { backgroundColor: colors.accent, width: 52, height: 52, borderRadius: 26 },
  pageName: { ...typography.footnote, color: colors.accent, fontWeight: "700" },
  text: { ...typography.body, color: colors.textPrimary },
});
