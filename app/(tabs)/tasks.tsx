// Plan: this week, this month, this year. A day shows everything on it in
// order of time: classes, tasks and reminders.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTaskStore } from "../../lib/store/task-store";
import { Button, Card, MonthGrid, Row, SectionTitle, Segment, TopBar, WeekStrip, kit } from "../../components/Kit";
import { StoneRow } from "../../components/Water";
import { GlassScreen } from "../../components/GlassSurface";
import { taskMenu } from "../../components/TaskRow";
import { cancelLocalReminder, listReminders } from "../../lib/native/reminders";
import { getGoals, type Goal, type Task } from "../../lib/storage/database";
import { getCourses, getEvents } from "../../lib/study/db";
import { expand, toDateKey } from "../../lib/study/recurrence";
import type { Course, StudyEvent } from "../../lib/study/types";
import { addDays, inboxTasks, monthGrid, repeatLabel, sameDay, startOfDay, startOfWeek, tasksOnDay, timeLabel } from "../../lib/planner/schedule";
import { locale, longDay, tr } from "../../lib/ui/tr";
import { colors, spacing } from "../../lib/theme";
import { useTabBarSpace } from "../../lib/ui/tab-bar";

type Span = "week" | "month" | "year";
const DOT = { class: "#2F8F79", task: "#F2B33D", exam: "#E0704A" };

export default function PlanScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const barSpace = useTabBarSpace();
  const { view } = useLocalSearchParams<{ view?: Span }>();
  const tasks = useTaskStore((s) => s.tasks);
  const loadTasks = useTaskStore((s) => s.loadTasks);
  const setStatus = useTaskStore((s) => s.setStatus);
  const error = useTaskStore((s) => s.error);
  const clearError = useTaskStore((s) => s.clearError);
  const [span, setSpan] = useState<Span>(view ?? "week");
  const [selected, setSelected] = useState(startOfDay(new Date()));
  const [month, setMonth] = useState(new Date(selected.getFullYear(), selected.getMonth(), 1));
  const [reminders, setReminders] = useState(() => listReminders().upcoming);
  const [events, setEvents] = useState<StudyEvent[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);

  useFocusEffect(
    useCallback(() => {
      void loadTasks();
      setReminders(listReminders().upcoming);
      void Promise.all([getEvents(), getCourses(), getGoals()])
        .then(([e, c, g]) => { setEvents(e); setCourses(c); setGoals(g); })
        .catch(() => {});
    }, [loadTasks]),
  );

  useEffect(() => {
    if (error) Alert.alert(tr("Something went wrong", "Qualcosa non va"), error, [{ text: "OK", onPress: clearError }]);
  }, [error, clearError]);

  // Classes for every day on screen, worked out once.
  const blocks = useMemo(() => {
    const days = span === "month" ? monthGrid(month.getFullYear(), month.getMonth()) : [startOfWeek(selected), addDays(startOfWeek(selected), 6)];
    const all = [...expand(events, toDateKey(days[0]), toDateKey(days[days.length - 1])), ...expand(events, toDateKey(selected), toDateKey(selected))];
    const byDay = new Map<string, Map<string, (typeof all)[number]>>();
    for (const b of all) {
      const day = byDay.get(b.date) ?? new Map();
      byDay.set(b.date, day.set(`${b.eventId}${b.startMs}`, b));
    }
    return byDay;
  }, [events, span, month, selected]);

  const titles = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const blocksOn = (d: Date) => [...(blocks.get(toDateKey(d))?.values() ?? [])];
  const examsOn = (d: Date) => courses.filter((c) => c.examAt !== null && sameDay(new Date(c.examAt), d));
  const dots = (d: Date) => [
    ...(blocksOn(d).length ? [DOT.class] : []),
    ...(tasksOnDay(tasks, d).length || reminders.some((r) => sameDay(new Date(r.at), d)) ? [DOT.task] : []),
    ...(examsOn(d).length ? [DOT.exam] : []),
  ];

  const taskCheck = (t: Task) => (
    <TouchableOpacity
      onPress={() => void setStatus(t.id, t.status === "done" ? "pending" : "done").catch(() => {})}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: t.status === "done" }}
      accessibilityLabel={t.status === "done" ? tr(`Mark ${t.title} as not done`, `Segna ${t.title} come da fare`) : tr(`Mark ${t.title} as done`, `Segna ${t.title} come fatto`)}
      style={[kit.iconBtn, { marginLeft: -8 }]}
    >
      <Ionicons name={t.status === "done" ? "checkmark-circle" : "ellipse-outline"} size={26} color={t.status === "done" ? colors.success : colors.accent} />
    </TouchableOpacity>
  );
  const more = (t: Task) => (
    <TouchableOpacity onPress={() => taskMenu(t, router)} accessibilityRole="button" accessibilityLabel={tr(`More for ${t.title}`, `Altro per ${t.title}`)} style={[kit.iconBtn, { marginRight: -8 }]}>
      <Ionicons name="ellipsis-horizontal" size={22} color={colors.textMuted} />
    </TouchableOpacity>
  );
  const row = (t: Task) => (
    <Row
      key={t.id}
      left={taskCheck(t)}
      right={more(t)}
      title={t.title}
      sub={[t.dueAt !== null ? timeLabel(new Date(t.dueAt)) : "", t.repeat && t.repeat !== "never" ? repeatLabel(t.repeat) : "", t.project ?? "", t.status === "done" ? tr("Done", "Fatto") : ""].filter(Boolean).join(" · ") || undefined}
      onPress={() => router.push(`/task/${t.id}`)}
    />
  );

  const dayRows = [
    ...examsOn(selected).map((c) => ({
      at: c.examAt!,
      node: <Row key={`x${c.id}`} icon="school-outline" title={tr(`${c.code} exam`, `Esame ${c.code}`)} sub={timeLabel(new Date(c.examAt!))} onPress={() => router.push(`/study/course?id=${c.id}`)} />,
    })),
    ...blocksOn(selected).map((b) => ({
      at: b.startMs,
      node: <Row key={`${b.eventId}${b.startMs}`} icon="book-outline" title={titles.get(b.eventId)?.title ?? ""} sub={[`${b.start}–${b.end}`, titles.get(b.eventId)?.location].filter(Boolean).join(" · ")} onPress={() => router.push(`/study/event?id=${b.eventId}&date=${b.date}`)} />,
    })),
    ...reminders.filter((r) => sameDay(new Date(r.at), selected)).map((r) => ({
      at: r.at,
      node: (
        <Row
          key={r.id}
          icon="notifications-outline"
          title={r.text}
          sub={timeLabel(new Date(r.at))}
          right={
            <TouchableOpacity onPress={async () => { await cancelLocalReminder(r.id); setReminders(listReminders().upcoming); }} accessibilityRole="button" accessibilityLabel={tr(`Cancel reminder ${r.text}`, `Annulla promemoria ${r.text}`)} style={kit.iconBtn}>
              <Ionicons name="close" size={22} color={colors.textMuted} />
            </TouchableOpacity>
          }
        />
      ),
    })),
    ...tasksOnDay(tasks, selected).map((t) => ({ at: t.dueAt!, node: row(t) })),
  ].sort((a, b) => a.at - b.at);

  const inbox = inboxTasks(tasks);
  const [showInbox, setShowInbox] = useState(false);
  const goToday = () => {
    const t = startOfDay(new Date());
    setSelected(t);
    setMonth(new Date(t.getFullYear(), t.getMonth(), 1));
  };
  const day = (
    <>
      <SectionTitle action={sameDay(selected, new Date()) ? undefined : { label: tr("Today", "Oggi"), onPress: goToday }}>{longDay(selected)}</SectionTitle>
      {dayRows.length === 0 && <Text style={kit.muted}>{tr("Nothing planned. That's okay.", "Niente in programma. Va bene così.")}</Text>}
      {dayRows.map((r) => r.node)}
    </>
  );

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md, paddingTop: insets.top + spacing.md, paddingBottom: barSpace + spacing.xxl }]}>
        <TopBar title={tr("Plan", "Piano")} />
        <Segment
          value={span}
          onChange={setSpan}
          options={[
            { key: "week", label: tr("Week", "Settimana") },
            { key: "month", label: tr("Month", "Mese") },
            { key: "year", label: tr("Year", "Anno") },
          ]}
        />

        {span === "week" && (
          <>
            <Card style={styles.pad}>
              <View style={styles.nav}>
                <TouchableOpacity onPress={() => setSelected(addDays(selected, -7))} accessibilityRole="button" accessibilityLabel={tr("Previous week", "Settimana precedente")} style={kit.iconBtn}>
                  <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
                <Text style={kit.rowTitle}>{selected.toLocaleDateString(locale(), { month: "long", year: "numeric" })}</Text>
                <TouchableOpacity onPress={() => setSelected(addDays(selected, 7))} accessibilityRole="button" accessibilityLabel={tr("Next week", "Settimana successiva")} style={kit.iconBtn}>
                  <Ionicons name="chevron-forward" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
              <WeekStrip selected={selected} onSelect={setSelected} marks={(d) => dots(d).length > 0} />
            </Card>
            {day}
            <Button label={tr("Plan my week with me", "Pianifica la settimana con me")} onPress={() => router.push("/weekly-plan")} style={{ marginTop: spacing.sm }} />
            {inbox.length > 0 && (
              <>
                <Row
                  icon="file-tray-outline"
                  title={inbox.length === 1 ? tr("1 thing has no time yet", "1 cosa è senza orario") : tr(`${inbox.length} things have no time yet`, `${inbox.length} cose sono senza orario`)}
                  onPress={() => setShowInbox((v) => !v)}
                  right={<Ionicons name={showInbox ? "chevron-up" : "chevron-down"} size={20} color={colors.textMuted} />}
                />
                {showInbox && inbox.map(row)}
              </>
            )}
            <Row icon="repeat-outline" title={tr("Routines", "Routine")} sub={tr("Short steps with a timer each", "Passi brevi, ognuno con il suo timer")} onPress={() => router.push("/routines")} />
            <Row icon="list-outline" title={tr("All tasks", "Tutte le attività")} onPress={() => router.push("/task/all")} />
          </>
        )}

        {span === "month" && (
          <>
            <Card style={styles.pad}>
              <MonthGrid month={month} selected={selected} onMonth={setMonth} onSelect={setSelected} marks={dots} />
              <View style={styles.legend}>
                {[[DOT.class, tr("Class", "Lezione")], [DOT.task, tr("Task", "Attività")], [DOT.exam, tr("Exam", "Esame")]].map(([c, name]) => (
                  <View key={name} style={styles.key}><View style={[styles.dot, { backgroundColor: c }]} /><Text style={kit.muted}>{name}</Text></View>
                ))}
              </View>
            </Card>
            {day}
          </>
        )}

        {span === "year" && (
          <>
            <Text style={kit.h1} accessibilityRole="header">{tr("My goals", "I miei obiettivi")}</Text>
            {goals.length === 0 && <Text style={kit.body}>{tr("One goal is enough. Split it into a few milestones, and each one becomes a stone.", "Un obiettivo basta. Dividilo in poche tappe: ognuna diventa un sasso.")}</Text>}
            {goals.map((g) => {
              const done = g.milestones.filter((m) => m.done).length;
              const next = g.milestones.find((m) => !m.done);
              const progress = tr(`${done} of ${g.milestones.length} milestones`, `${done} tappe su ${g.milestones.length}`);
              return (
                <TouchableOpacity key={g.id} onPress={() => router.push({ pathname: "/goal", params: { id: g.id } })} accessibilityRole="button" accessibilityLabel={`${g.title}. ${progress}`} activeOpacity={0.85}>
                  <Card style={{ gap: spacing.sm }}>
                    <Text style={kit.rowTitle}>{g.title}</Text>
                    {g.milestones.length > 0 && <StoneRow done={done} total={g.milestones.length} label={progress} />}
                    <Text style={kit.muted}>{next ? `${tr("Next", "Prossima")}: ${next.title}` : g.milestones.length ? tr("All stones laid.", "Tutti i sassi sono posati.") : tr("Add the first milestone", "Aggiungi la prima tappa")}</Text>
                  </Card>
                </TouchableOpacity>
              );
            })}
            <Button label={tr("Add a goal", "Aggiungi un obiettivo")} icon="add" kind={goals.length ? "secondary" : "primary"} onPress={() => router.push("/goal")} />
            {courses.some((c) => c.examAt !== null) && <SectionTitle>{tr("Exams ahead", "Prossimi esami")}</SectionTitle>}
            {courses
              .filter((c) => c.examAt !== null && c.examAt >= startOfDay(new Date()).getTime())
              .sort((a, b) => a.examAt! - b.examAt!)
              .map((c) => <Row key={c.id} icon="school-outline" title={c.code} sub={longDay(new Date(c.examAt!))} onPress={() => router.push(`/study/course?id=${c.id}`)} />)}
            <Row icon="options-outline" title={tr("My words, projects and weekly check-in", "Le mie parole, progetti e check-in settimanale")} onPress={() => router.push("/goals")} />
          </>
        )}
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 14 },
  nav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.sm },
  legend: { flexDirection: "row", gap: spacing.lg, justifyContent: "center", marginTop: spacing.sm },
  key: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
