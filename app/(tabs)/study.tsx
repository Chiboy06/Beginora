// Study: what is next, one two-minute thing to do for it, what needs another
// try, and the courses. Everything else is one tap further down.

import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Card, Hero, Press, Row, SectionTitle, TopBar, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { getCards, getCourses, getDayAssignments, getDayTypes, getErrors, getEvents, getPractice } from "../../lib/study/db";
import { listDocuments } from "../../lib/documents/document-manager";
import { expand, nowMs, toDateKey } from "../../lib/study/recurrence";
import { accuracyOf, rankWeakness } from "../../lib/study/score";
import { refreshStudyAlerts } from "../../lib/study/alerts";
import type { Course } from "../../lib/study/types";
import { locale, tr } from "../../lib/ui/tr";
import { colors, spacing } from "../../lib/theme";
import { useTabBarSpace } from "../../lib/ui/tab-bar";

interface Home {
  courses: Course[];
  files: Map<string, { ready: number; busy: number }>;
  next: { title: string; start: string } | null;
  // The course worth two minutes now, why, and its cards that are due.
  focus: { course: Course; why: string; due: number } | null;
  errors: number;
  dayType: string | null;
}

async function loadHome(): Promise<Home> {
  const now = nowMs();
  const today = toDateKey(new Date());
  const [courses, events, errors, practice, cards, docs, types, assigned] = await Promise.all([
    getCourses(), getEvents(), getErrors({ open: true }), getPractice(), getCards(), listDocuments(), getDayTypes(), getDayAssignments(),
  ]);
  const block = expand(events, today, today).filter((b) => b.endMs > now)[0];
  const event = block && events.find((e) => e.id === block.eventId);
  const ranked = rankWeakness(
    courses.map((c) => ({
      id: c.id,
      label: c.code,
      confidence: c.confidence,
      accuracies: practice.filter((p) => p.courseId === c.id).map(accuracyOf).filter((a): a is number => a !== null),
      openErrors: errors.filter((e) => e.courseId === c.id).length,
      examAt: c.examAt,
    })),
    now,
  );
  const dueIn = (id: string) => cards.filter((c) => c.courseId === id && c.dueAt <= now).length;
  // Cards that are due come first, then the course that needs it most.
  const pick = ranked.find((r) => dueIn(r.id) > 0) ?? ranked[0];
  const course = courses.find((c) => c.id === pick?.id) ?? null;
  const files = new Map<string, { ready: number; busy: number }>();
  for (const d of docs) {
    if (!d.courseId) continue;
    const f = files.get(d.courseId) ?? { ready: 0, busy: 0 };
    if ((d.state ?? "ready") === "ready") f.ready += 1;
    else if (d.state !== "failed") f.busy += 1;
    files.set(d.courseId, f);
  }
  const typeId = assigned[today] ?? assigned[`w${new Date().getDay()}`];
  return {
    courses,
    files,
    next: block && event ? { title: event.title, start: block.start } : null,
    focus: course && pick ? { course, why: pick.reasons.join(", "), due: dueIn(course.id) } : null,
    errors: errors.filter((e) => e.dueAt <= now).length,
    dayType: types.find((t) => t.id === typeId)?.name ?? null,
  };
}

export default function StudyScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const barSpace = useTabBarSpace();
  const [home, setHome] = useState<Home | null>(null);
  useFocusEffect(useCallback(() => {
    loadHome().then(setHome).catch(() => {});
    // Tops up the next 14 days of alerts.
    void refreshStudyAlerts().catch(() => {});
  }, []));

  const focus = home?.focus;
  // A different topic each day, so the same one is not always first.
  const topic = focus?.course.topics.length ? focus.course.topics[new Date().getDate() % focus.course.topics.length] : focus?.course.code;
  const fileLine = (c: Course) => {
    const f = home?.files.get(c.id);
    return [
      f?.busy ? tr(`reading ${f.busy} ${f.busy === 1 ? "file" : "files"}`, `lettura di ${f.busy} file`) : "",
      f?.ready ? tr(`${f.ready} ${f.ready === 1 ? "file" : "files"} ready`, `${f.ready} file ${f.ready === 1 ? "pronto" : "pronti"}`) : "",
      c.examAt ? tr("exam ", "esame ") + new Date(c.examAt).toLocaleDateString(locale(), { day: "numeric", month: "short" }) : "",
    ].filter(Boolean).join(", ") || c.title || tr("Add a file to begin", "Aggiungi un file per iniziare");
  };

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md, paddingTop: insets.top + spacing.md, paddingBottom: barSpace + spacing.xxl }]}>
        <TopBar title={tr("Study", "Studio")} right={<Button label={home?.dayType ?? tr("Day types", "Tipi di giornata")} kind="quiet" onPress={() => router.push("/study/day-types")} />} />
        <Text style={kit.h1} accessibilityRole="header">
          {!home ? " " : home.next ? tr(`${home.next.title} at ${home.next.start}`, `${home.next.title} alle ${home.next.start}`) : home.courses.length ? tr("No more classes today", "Niente più lezioni oggi") : tr("Set up your first course", "Crea il primo corso")}
        </Text>

        {home && !home.courses.length && (
          <Hero>
            <Text style={kit.heroTitle}>{tr("Add a course, then a PDF. You get topics, cards and quizzes from it.", "Aggiungi un corso, poi un PDF. Ne ricavi argomenti, schede e quiz.")}</Text>
            <Button label={tr("Add a course", "Aggiungi un corso")} kind="sun" onPress={() => router.push("/study/courses")} />
          </Hero>
        )}
        {focus && (
          <Hero>
            <Text style={kit.heroEyebrow}>{focus.course.code}{focus.why ? ` · ${focus.why}` : ""}</Text>
            <Text style={kit.heroTitle}>
              {focus.due > 0
                ? tr(`${focus.due} ${focus.due === 1 ? "card is" : "cards are"} ready to review`, `${focus.due} ${focus.due === 1 ? "scheda pronta" : "schede pronte"} da ripassare`)
                : tr(`Two minutes on ${topic}`, `Due minuti su ${topic}`)}
            </Text>
            <Button label={tr("Start", "Inizia")} kind="sun" onPress={() => router.push({ pathname: "/study/cards", params: { courseId: focus.course.id } })} />
          </Hero>
        )}

        <View style={styles.tiles}>
          {[
            { icon: "refresh-circle-outline" as const, title: home?.errors ? tr(`${home.errors} to retry`, `${home.errors} da riprovare`) : tr("Mistakes", "Errori"), href: "/study/review" as const },
            { icon: "calendar-outline" as const, title: tr("Timetable", "Orario"), href: "/study/timetable" as const },
          ].map((t) => (
            <Press key={t.href} onPress={() => router.push(t.href)} accessibilityLabel={t.title} style={styles.tile}>
              <Card style={styles.tileCard}>
                <Ionicons name={t.icon} size={26} color={colors.accent} />
                <Text style={kit.rowTitle}>{t.title}</Text>
              </Card>
            </Press>
          ))}
        </View>

        {!!home?.courses.length && (
          <>
            <SectionTitle action={{ label: tr("Manage", "Gestisci"), onPress: () => router.push("/study/courses") }}>{tr("Courses", "Corsi")}</SectionTitle>
            {home.courses.map((c) => (
              <Row key={c.id} left={<View style={[styles.mark, { backgroundColor: c.colour }]} />} title={c.code} sub={fileLine(c)} onPress={() => router.push(`/study/course?id=${c.id}`)} />
            ))}
          </>
        )}
        <SectionTitle>{tr("Plan ahead", "Guarda avanti")}</SectionTitle>
        <Row icon="flag-outline" title={tr("Exam plan", "Piano esami")} onPress={() => router.push("/study/plan")} />
        <Row icon="stats-chart-outline" title={tr("Weekly review", "Riepilogo settimanale")} onPress={() => router.push("/study/review?weekly=1")} />
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: "row", gap: spacing.md },
  tile: { flex: 1 },
  tileCard: { minHeight: 96, gap: spacing.sm, justifyContent: "center" },
  mark: { width: 8, height: 40, borderRadius: 4 },
});
