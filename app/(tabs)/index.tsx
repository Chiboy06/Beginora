// Today: the one next step as stepping stones, one button to start it, and how
// you feel. Everything else on the screen is quieter and further down.

import { useCallback, useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTabBarSpace } from "../../lib/ui/tab-bar";
import { GlassScreen } from "../../components/GlassSurface";
import { Button, Card, Hero, MoodPicker, RoundButton, Row, SectionTitle, TopBar, kit } from "../../components/Kit";
import { Face, StonePath } from "../../components/Water";
import { useTaskStore } from "../../lib/store/task-store";
import { prefs } from "../../lib/store/prefs";
import { listReminders, cancelLocalReminder } from "../../lib/native/reminders";
import { makeSmaller } from "../../lib/planner/smaller";
import { getJournalEntries, type JournalEntry } from "../../lib/storage/database";
import { dayLabel, daysBetween, doneToday, sameDay, startOfDay, timeLabel } from "../../lib/planner/schedule";
import { stepsOf } from "../../lib/planner/pond";
import { moodLabel } from "../../lib/planner/moods";
import { GUIDE, guideDone, type GuideId } from "../../lib/ui/guide";
import { longDay, tr } from "../../lib/ui/tr";
import { colors, spacing } from "../../lib/theme";

const AWAY_DAYS = 3;

export default function TodayScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const barSpace = useTabBarSpace();
  const tasks = useTaskStore((s) => s.tasks);
  const loadTasks = useTaskStore((s) => s.loadTasks);
  const setStatus = useTaskStore((s) => s.setStatus);
  const [now, setNow] = useState(new Date());
  const [reminders, setReminders] = useState(() => listReminders().upcoming);
  const [todayMood, setTodayMood] = useState<JournalEntry | null>(null);
  const [setUp, setSetUp] = useState<GuideId[] | null>(null);
  const [shrinking, setShrinking] = useState(false);
  // Read once per launch, before it is updated below.
  const [awayDays] = useState(() => (prefs.lastOpenedAt ? daysBetween(prefs.lastOpenedAt, Date.now()) : 0));
  const [welcomeDismissed, setWelcomeDismissed] = useState(false);

  useEffect(() => {
    prefs.lastOpenedAt = Date.now();
  }, []);

  useFocusEffect(
    useCallback(() => {
      setNow(new Date());
      void loadTasks();
      setReminders(listReminders().upcoming);
      if (!prefs.guideHidden) void guideDone().then(setSetUp).catch(() => {});
      getJournalEntries(startOfDay(new Date()).getTime())
        .then((entries) => setTodayMood(entries.find((e) => e.mood) ?? null))
        .catch(() => setTodayMood(null));
    }, [loadTasks]),
  );

  // A repeating task that already moved to a later day waits for that day.
  const open = tasks.filter((t) => t.status !== "done" && !(t.dueAt !== null && t.dueAt > now.getTime() && !sameDay(new Date(t.dueAt), now) && (t.repeat ?? "never") !== "never"));
  const due = (at: number | null) => (at === null ? Infinity : at);
  const isToday = (at: number | null) => at !== null && at < startOfDay(now).getTime() + 86_400_000;
  // Already started first, then today's by time, then the rest.
  const ordered = [...open].sort((a, b) =>
    Number(b.status === "active") - Number(a.status === "active") || Number(isToday(b.dueAt)) - Number(isToday(a.dueAt)) || due(a.dueAt) - due(b.dueAt) || Number(!!b.firstAction) - Number(!!a.firstAction));
  const next = ordered[0];
  const steps = next ? stepsOf(next) : { all: [], at: 0 };
  const rest = ordered.slice(1, 4);
  const soon = reminders.filter((r) => sameDay(new Date(r.at), now)).slice(0, 2);
  const done = doneToday(tasks, now);

  const shrink = async () => {
    if (!next?.firstAction || shrinking) return;
    setShrinking(true);
    try {
      if (!(await makeSmaller(next))) Alert.alert(tr("It is already small", "È già piccolo"), tr("Try just the first ten seconds of it.", "Prova solo i primi dieci secondi."));
    } catch {
      Alert.alert(tr("That didn't work", "Non ha funzionato"), tr("Your step is unchanged. Please try again.", "Il tuo passo non è cambiato. Riprova."));
    } finally {
      setShrinking(false);
    }
  };

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.lg, paddingTop: insets.top + spacing.md, paddingBottom: barSpace + spacing.xxl }]}>
        <TopBar
          title={longDay(now)}
          right={
            <RoundButton label={tr("You: pond, journal and settings", "Tu: stagno, diario e impostazioni")} onPress={() => router.push("/you")}>
              <Face mood={todayMood?.mood ?? "good"} size={36} />
            </RoundButton>
          }
        />

        <Text style={kit.h1} accessibilityRole="header">
          {next ? tr("One stone at a time", "Un sasso alla volta") : done > 0 ? tr("The water is still", "L'acqua è calma") : tr("What have you been putting off?", "Cosa stai rimandando?")}
        </Text>

        {awayDays >= AWAY_DAYS && !welcomeDismissed && (
          <Card style={{ gap: spacing.sm }}>
            <Text style={kit.rowTitle}>{tr("Welcome back.", "Eccoti di nuovo.")}</Text>
            <Text style={kit.muted}>{tr("Your tasks and your pond are as you left them. Nothing was lost.", "Le tue attività e il tuo stagno sono come li hai lasciati. Non hai perso nulla.")}</Text>
            <View style={styles.row}>
              <Button label={tr("Reset my day", "Riparti da oggi")} kind="secondary" onPress={() => router.push("/reset")} style={styles.flex} />
              <Button label={tr("Got it", "Ok")} kind="quiet" onPress={() => setWelcomeDismissed(true)} />
            </View>
          </Card>
        )}

        {next ? (
          <>
            {steps.all.length > 0 && (
              <StonePath
                done={steps.at}
                total={steps.all.length}
                nowLabel={tr("Now", "Ora")}
                label={tr(`Step ${steps.at + 1} of ${steps.all.length}. ${steps.at} done.`, `Passo ${steps.at + 1} di ${steps.all.length}. ${steps.at} fatti.`)}
              />
            )}
            <Hero style={{ paddingBottom: 10 }}>
              <Text style={kit.heroEyebrow}>
                {next.title}{steps.all.length > 1 ? tr(`, step ${steps.at + 1} of ${steps.all.length}`, `, passo ${steps.at + 1} di ${steps.all.length}`) : ""}
                {next.dueAt !== null && isToday(next.dueAt) && next.dueAt > now.getTime() ? ` · ${timeLabel(new Date(next.dueAt))}` : ""}
              </Text>
              <Text style={kit.heroTitle}>{next.firstAction ?? next.title}</Text>
              {next.firstAction ? (
                <>
                  <Button label={tr("Start 10 minutes", "Inizia 10 minuti")} kind="sun" onPress={() => router.push({ pathname: "/task/focus", params: { id: next.id, minutes: "10" } })} />
                  <Button label={shrinking ? tr("Finding a smaller step…", "Cerco un passo più piccolo…") : tr("Make it smaller", "Rendilo più piccolo")} kind="quiet" light onPress={() => void shrink()} disabled={shrinking} />
                </>
              ) : (
                <Button label={tr("Find my first step", "Trova il primo passo")} kind="sun" onPress={() => router.push(`/task/${next.id}`)} style={{ marginBottom: spacing.md }} />
              )}
            </Hero>
          </>
        ) : (
          <Hero>
            <Text style={kit.heroTitle}>{done > 0 ? tr("Nothing is waiting. Rest, or add one more thing.", "Non c'è nulla in attesa. Riposa, o aggiungi una cosa.") : tr("Say it in your own words. You get one small step back.", "Dillo a parole tue. Ricevi un piccolo passo.")}</Text>
            <Button label={tr("Add something", "Aggiungi qualcosa")} kind="sun" icon="add" onPress={() => router.push("/quick")} />
          </Hero>
        )}

        {setUp && setUp.length < GUIDE.length && (
          <Row
            icon="checkbox-outline"
            title={tr("Finish setting up", "Completa la configurazione")}
            sub={`${tr(`${setUp.length} of ${GUIDE.length}`, `${setUp.length} di ${GUIDE.length}`)} · ${GUIDE.find((g) => !setUp.includes(g.id))!.title()}`}
            onPress={() => router.push("/guide")}
            right={
              <TouchableOpacity onPress={() => { prefs.guideHidden = true; setSetUp(null); }} accessibilityRole="button" accessibilityLabel={tr("Hide. It stays in Settings.", "Nascondi. Resta nelle Impostazioni.")} style={kit.iconBtn}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            }
          />
        )}

        {todayMood ? (
          <Row left={<Face mood={todayMood.mood ?? "okay"} size={40} />} title={moodLabel(todayMood.mood ?? "okay")} sub={todayMood.title ?? tr("Saved for today", "Salvato per oggi")} onPress={() => router.push({ pathname: "/journal/new", params: { id: todayMood.id } })} />
        ) : (
          <Card style={styles.mood}>
            <Text style={styles.moodTitle}>{tr("How are you right now?", "Come stai adesso?")}</Text>
            <MoodPicker value={null} keys={["great", "good", "okay", "tired", "stressed"]} onChange={(mood) => router.push({ pathname: "/journal/new", params: { mood } })} />
          </Card>
        )}

        {(rest.length > 0 || soon.length > 0) && (
          <View style={{ gap: spacing.sm }}>
            <SectionTitle action={{ label: tr("See all", "Vedi tutto"), onPress: () => router.push("/tasks") }}>{tr("After that", "Dopo")}</SectionTitle>
            {soon.map((r) => (
              <Row
                key={r.id}
                icon="notifications-outline"
                title={r.text}
                sub={timeLabel(new Date(r.at))}
                right={
                  <TouchableOpacity
                    onPress={async () => { await cancelLocalReminder(r.id); setReminders(listReminders().upcoming); }}
                    accessibilityRole="button"
                    accessibilityLabel={tr(`Cancel reminder ${r.text}`, `Annulla promemoria ${r.text}`)}
                    style={kit.iconBtn}
                  >
                    <Ionicons name="close" size={22} color={colors.textMuted} />
                  </TouchableOpacity>
                }
              />
            ))}
            {rest.map((t) => (
              <Row
                key={t.id}
                title={t.title}
                sub={t.dueAt !== null ? `${dayLabel(new Date(t.dueAt), now)} · ${timeLabel(new Date(t.dueAt))}` : undefined}
                onPress={() => router.push(`/task/${t.id}`)}
                left={
                  <TouchableOpacity onPress={() => void setStatus(t.id, "done").catch(() => {})} accessibilityRole="checkbox" accessibilityState={{ checked: false }} accessibilityLabel={tr(`Mark ${t.title} as done`, `Segna ${t.title} come fatto`)} style={[kit.iconBtn, { marginLeft: -8 }]}>
                    <Ionicons name="ellipse-outline" size={26} color={colors.accent} />
                  </TouchableOpacity>
                }
              />
            ))}
          </View>
        )}
        {done > 0 && <Text style={styles.done}>{done === 1 ? tr("1 thing finished today.", "1 cosa finita oggi.") : tr(`${done} things finished today.`, `${done} cose finite oggi.`)}</Text>}
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  mood: { paddingHorizontal: 14, paddingVertical: 14, gap: spacing.sm },
  moodTitle: { ...kit.rowTitle, fontSize: 15 },
  done: { ...kit.muted, color: colors.success, textAlign: "center", fontWeight: "600" },
});
