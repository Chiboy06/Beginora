// One task: its next step in front, the path below, everything else under "More".

import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Hero, Row, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { useTaskStore } from "../../lib/store/task-store";
import { prefs } from "../../lib/store/prefs";
import { decompose } from "../../lib/ai/decomposer";
import { getTaskOutcomes, type TaskOutcomeRecord } from "../../lib/storage/database";
import { cancelLocalReminder, scheduleLocalReminder } from "../../lib/native/reminders";
import { sendTaskSummary } from "../../lib/telegram/telegram-service";
import { stepsOf } from "../../lib/planner/pond";
import { makeSmaller } from "../../lib/planner/smaller";
import { dayLabel, repeatLabel, timeLabel } from "../../lib/planner/schedule";
import { tr, tx } from "../../lib/ui/tr";
import { colors, spacing } from "../../lib/theme";

function outcomeLabel(outcome: TaskOutcomeRecord["outcome"]): string {
  const labels: Record<TaskOutcomeRecord["outcome"], string> = {
    started: tr("Started a focus session", "Hai iniziato"),
    completed: tr("Marked the first step done", "Passo finito"),
    snoozed: tr("Snoozed for another time", "Rimandata"),
    wrong_moment: tr("This step wasn’t the right fit", "Il passo non andava bene"),
    stopped: tr("Stopped the focus session", "Ti sei fermato"),
    retried: tr("Asked for another first step", "Hai chiesto un passo più piccolo"),
  };
  return labels[outcome];
}

export default function TaskDetailScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const task = useTaskStore((s) => s.tasks.find((item) => item.id === id));
  const setPlan = useTaskStore((s) => s.setPlan);
  const finishStep = useTaskStore((s) => s.finishStep);
  const setStatusWithOutcome = useTaskStore((s) => s.setStatusWithOutcome);
  const setReminderId = useTaskStore((s) => s.setReminderId);
  const cancelReminder = useTaskStore((s) => s.cancelReminder);
  const recordOutcome = useTaskStore((s) => s.recordOutcome);
  const removeTask = useTaskStore((s) => s.removeTask);
  const [decomposing, setDecomposing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [outcomes, setOutcomes] = useState<TaskOutcomeRecord[]>([]);

  useEffect(() => {
    if (!id) return;
    getTaskOutcomes(id).then(setOutcomes).catch(() => setOutcomes([]));
  }, [id]);

  const taskId = task?.id;
  const taskTitle = task?.title;
  const hasFirstAction = Boolean(task?.firstAction);

  useEffect(() => {
    if (!taskId || !taskTitle || hasFirstAction) return;
    const timer = setTimeout(() => {
      setDecomposing(true);
      void decompose(taskTitle)
        .then((result) => setPlan(taskId, result.firstAction, result.steps))
        .catch(() => {})
        .finally(() => setDecomposing(false));
    }, 0);
    return () => clearTimeout(timer);
  }, [taskId, taskTitle, hasFirstAction, setPlan]);

  const refreshOutcomes = async () => {
    if (!id) return;
    setOutcomes(await getTaskOutcomes(id));
  };

  const handleDone = async () => {
    if (!task) return;
    setBusy(true);
    try {
      const last = await finishStep(task.id);
      if (prefs.celebrate) router.push({ pathname: "/task/done", params: { id: task.id, last: last ? "1" : "0" } });
      await refreshOutcomes();
    } catch {
      Alert.alert(tr("That didn't save", "Non salvato"), tr("Please try again in a moment.", "Riprova tra un momento."));
    } finally {
      setBusy(false);
    }
  };

  const handleSnooze = async () => {
    if (!task) return;
    setBusy(true);
    try {
      await setStatusWithOutcome(task.id, "snoozed", "snoozed");
      router.back();
    } catch {
      Alert.alert(tr("Couldn’t snooze this task", "Non è stato possibile rimandarla"), tr("Please try again in a moment.", "Riprova tra un momento."));
    } finally {
      setBusy(false);
    }
  };

  const handleRetry = async () => {
    if (!task) return;
    setBusy(true);
    try {
      await recordOutcome(task.id, "wrong_moment");
      if (await makeSmaller(task)) await recordOutcome(task.id, "retried");
      else Alert.alert(tr("It is already small", "È già piccolo"), tr("Try just the first ten seconds of it.", "Prova solo i primi dieci secondi."));
      await refreshOutcomes();
    } catch {
      Alert.alert(tr("Couldn’t find another step", "Nessun altro passo trovato"), tr("Your task is still saved. Please try again.", "La tua attività è salva. Riprova."));
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async () => {
    if (!task) return;
    setBusy(true);
    try {
      await setStatusWithOutcome(task.id, "active", "started");
      router.push({ pathname: "/task/focus", params: { id: task.id, minutes: "10" } });
    } catch {
      Alert.alert(tr("Couldn’t start the focus session", "Non è stato possibile iniziare"), tr("Please try again in a moment.", "Riprova tra un momento."));
    } finally {
      setBusy(false);
    }
  };

  const handleReminder = async () => {
    if (!task || task.reminderId) return;
    setBusy(true);
    let unpersistedReminderId: string | null = null;
    try {
      const result = await scheduleLocalReminder(
        tr("A gentle task reminder is ready when you are.", "Quando vuoi, la tua attività ti aspetta."),
        new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        null,
        { kind: "task", taskId: task.id },
      );
      if (!result.success || !result.identifier) {
        Alert.alert(tr("Reminder not set", "Promemoria non impostato"), result.message);
        return;
      }
      unpersistedReminderId = result.identifier;
      await setReminderId(task.id, result.identifier);
      unpersistedReminderId = null;
      Alert.alert(tr("One reminder set", "Promemoria impostato"), tr("I’ll give you a quiet reminder in about 15 minutes.", "Ti avviso tra circa 15 minuti."));
    } catch {
      Alert.alert(tr("Reminder not set", "Promemoria non impostato"), tr("You can still return to this task whenever you’re ready.", "Puoi tornare a questa attività quando vuoi."));
    } finally {
      if (unpersistedReminderId) await cancelLocalReminder(unpersistedReminderId);
      setBusy(false);
    }
  };

  const handleCancelReminder = async () => {
    if (!task?.reminderId) return;
    setBusy(true);
    try {
      await cancelReminder(task.id);
      Alert.alert(tr("Reminder cancelled", "Promemoria annullato"), tr("The local notification was cancelled on this device.", "La notifica è stata annullata."));
    } catch {
      Alert.alert(tr("Reminder status", "Promemoria"), useTaskStore.getState().error ?? tx("I couldn’t update this reminder. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const handleSendTelegram = async () => {
    if (!task) return;
    setBusy(true);
    try {
      const result = await sendTaskSummary(task.title, task.firstAction);
      if (result.ok) {
        Alert.alert(tr("Sent", "Inviato"), tr("Task summary sent to your Telegram.", "Riepilogo inviato a Telegram."));
      } else {
        Alert.alert(tr("Not sent", "Non inviato"), result.error ?? tx("Check your Telegram settings."));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = () => {
    Alert.alert(tr("Remove task", "Rimuovi attività"), tr("Remove this task and its local activity? This can’t be undone.", "Rimuovere questa attività? Non si può annullare."), [
      { text: tr("Cancel", "Annulla"), style: "cancel" },
      {
        text: tr("Remove", "Rimuovi"),
        style: "destructive",
        onPress: async () => {
          try {
            if (task) await removeTask(task.id);
            router.back();
          } catch {
            Alert.alert(tr("Couldn’t remove task", "Non è stato possibile rimuoverla"), tr("Please try again in a moment.", "Riprova tra un momento."));
          }
        },
      },
    ]);
  };

  if (!task) {
    return (
      <GlassScreen>
        <View style={styles.center}>
          <Text style={kit.body}>{tr("This task isn't here any more.", "Questa attività non c'è più.")}</Text>
          <Button label={tr("Go back", "Indietro")} kind="quiet" onPress={() => router.back()} />
        </View>
      </GlassScreen>
    );
  }

  const isDone = task.status === "done";
  const isEmailTask = /\b(e-?mail|reply|respond|mail|message|rispondere|messaggio)\b/i.test(`${task.title} ${task.firstAction ?? ""}`);
  const { all, at } = stepsOf(task);
  const when = task.dueAt !== null
    ? `${dayLabel(new Date(task.dueAt))} · ${timeLabel(new Date(task.dueAt))}${task.repeat && task.repeat !== "never" ? ` · ${repeatLabel(task.repeat)}` : ""}`
    : tr("No time yet", "Ancora senza orario");

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]}>
        <Text style={kit.h1} accessibilityRole="header">{task.title}</Text>
        {!!task.notes && <Text style={kit.body}>{task.notes}</Text>}

        {isDone ? (
          <Card><Text style={kit.body}>{tr("Finished. The stone is in your pond.", "Finita. Il sasso è nel tuo stagno.")}</Text></Card>
        ) : (
          <Hero style={{ paddingBottom: 10 }}>
            <Text style={kit.heroEyebrow}>{all.length > 1 ? tr(`Step ${at + 1} of ${all.length}`, `Passo ${at + 1} di ${all.length}`) : tr("Start here", "Inizia da qui")}</Text>
            {decomposing ? (
              <View style={styles.row}><ActivityIndicator color="#FFFFFF" /><Text style={kit.heroEyebrow}>{tr("Finding one small step…", "Cerco un piccolo passo…")}</Text></View>
            ) : (
              <Text style={kit.heroTitle}>{task.firstAction ?? tr("Your first step will appear here.", "Il primo passo apparirà qui.")}</Text>
            )}
            <Button label={tr("Start 10 minutes", "Inizia 10 minuti")} kind="sun" onPress={() => void handleStart()} disabled={busy || !task.firstAction} />
            <Button label={tr("Make it smaller", "Rendilo più piccolo")} kind="quiet" light onPress={() => void handleRetry()} disabled={busy || decomposing || !task.firstAction} />
          </Hero>
        )}
        {!isDone && <Button label={tr("This step is done", "Questo passo è fatto")} kind="secondary" onPress={() => void handleDone()} disabled={busy || decomposing} />}

        {all.length > 1 && (
          <>
            <SectionTitle>{tr("The path", "Il percorso")}</SectionTitle>
            {all.map((step, i) => {
              const past = isDone || i < at;
              return (
                <View key={`${i}${step}`} style={styles.step} accessible accessibilityLabel={`${i + 1}. ${step}${past ? tr(", done", ", fatto") : ""}`}>
                  <Ionicons name={past ? "checkmark-circle" : i === at ? "ellipse" : "ellipse-outline"} size={24} color={past ? colors.success : i === at ? colors.sun : colors.textMuted} />
                  <Text style={[kit.body, { flex: 1 }, past && { color: colors.textMuted }]}>{step}</Text>
                </View>
              );
            })}
          </>
        )}

        <Row icon="time-outline" title={when} sub={tr("Change time, repeat or notes", "Cambia orario, ripetizione o note")} onPress={() => router.push({ pathname: "/task/edit", params: { id: task.id } })} />
        <Row icon="ellipsis-horizontal" title={tr("More", "Altro")} onPress={() => setShowMore((v) => !v)} right={<Ionicons name={showMore ? "chevron-up" : "chevron-down"} size={20} color={colors.textMuted} />} />
        {showMore && (
          <>
            {!isDone && (task.reminderId
              ? <Row icon="notifications-off-outline" title={tr("Cancel the reminder", "Annulla il promemoria")} onPress={() => void handleCancelReminder()} />
              : <Row icon="notifications-outline" title={tr("Remind me in 15 minutes", "Ricordamelo tra 15 minuti")} onPress={() => void handleReminder()} />)}
            {!isDone && <Row icon="moon-outline" title={tr("Not now, put it aside", "Non ora, mettila da parte")} onPress={() => void handleSnooze()} />}
            {isEmailTask && (
              <Row
                icon="mail-outline"
                title={tr("Draft an email", "Scrivi una bozza di email")}
                onPress={() => router.push({ pathname: "/email", params: { subject: task.title.slice(0, 200), body: `${task.title}\n\n${task.firstAction ?? ""}\n\n` } })}
              />
            )}
            <Row icon="paper-plane-outline" title={tr("Send to Telegram", "Invia a Telegram")} onPress={() => void handleSendTelegram()} />
            {outcomes.length > 0 && (
              <Card style={{ gap: spacing.sm }}>
                {outcomes.slice(0, 4).map((entry) => <Text key={entry.id} style={kit.muted}>{outcomeLabel(entry.outcome)} · {dayLabel(new Date(entry.createdAt))} {timeLabel(new Date(entry.createdAt))}</Text>)}
              </Card>
            )}
            <Button label={tr("Remove this task", "Rimuovi questa attività")} kind="danger" onPress={handleDelete} />
          </>
        )}
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.xxl },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  step: { flexDirection: "row", gap: spacing.md, alignItems: "center", minHeight: 40 },
});
