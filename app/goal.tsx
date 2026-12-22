// One goal and its milestones: say or type it, split it, tick stones off.

import { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { v4 as uuid } from "uuid";
import { nowMs } from "../lib/study/recurrence";
import { Button, Card, Row, SectionTitle, kit } from "../components/Kit";
import { StoneRow } from "../components/Water";
import { VoiceButton } from "../components/VoiceButton";
import { GlassScreen } from "../components/GlassSurface";
import { crisisReply, decompose } from "../lib/ai/decomposer";
import { deleteGoal, getGoals, logFinished, saveGoal, unlogFinished, type Goal } from "../lib/storage/database";
import { useTaskStore } from "../lib/store/task-store";
import { tr } from "../lib/ui/tr";
import { colors, spacing } from "../lib/theme";

export default function GoalScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const addTask = useTaskStore((s) => s.addTask);
  const [goal, setGoal] = useState<Goal>(() => ({ id: uuid(), title: "", milestones: [], createdAt: Date.now() }));
  const [step, setStep] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (id) void getGoals().then((all) => { const g = all.find((x) => x.id === id); if (g) setGoal(g); }).catch(() => {});
  }, [id]);

  const save = (g: Goal) => {
    setGoal(g);
    if (g.title.trim()) saveGoal({ ...g, title: g.title.trim() }).catch(() => Alert.alert(tr("That didn't save", "Non salvato"), tr("Please try again.", "Riprova.")));
  };
  const add = () => {
    if (!step.trim()) return;
    save({ ...goal, milestones: [...goal.milestones, { title: step.trim(), done: false }] });
    setStep("");
  };
  const toggle = (i: number) => {
    const m = goal.milestones[i];
    save({ ...goal, milestones: goal.milestones.map((x, j) => (j === i ? { ...x, done: !x.done } : x)) });
    const stone = `milestone:${goal.id}:${m.title}`;
    void (m.done ? unlogFinished(stone) : logFinished({ id: stone, kind: "milestone", title: m.title, at: nowMs() })).catch(() => {});
  };
  const suggest = async () => {
    const support = crisisReply(goal.title);
    if (support) return Alert.alert("", support);
    setBusy(true);
    try {
      const r = await decompose(goal.title);
      const steps = [...new Set([...r.steps, r.firstAction])].filter((s) => s && !goal.milestones.some((m) => m.title === s)).slice(0, 5);
      save({ ...goal, milestones: [...goal.milestones, ...steps.map((title) => ({ title, done: false }))] });
    } catch {
      Alert.alert(tr("No suggestion this time", "Nessun suggerimento"), tr("Write one milestone yourself. A rough one is fine.", "Scrivi tu una tappa. Va bene anche approssimativa."));
    } finally {
      setBusy(false);
    }
  };

  const done = goal.milestones.filter((m) => m.done).length;
  const next = goal.milestones.find((m) => !m.done);
  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]} keyboardShouldPersistTaps="handled">
        <View style={styles.row}>
          <TextInput
            value={goal.title}
            onChangeText={(title) => setGoal({ ...goal, title })}
            onEndEditing={() => save(goal)}
            placeholder={tr("What would you like to reach?", "Cosa vorresti raggiungere?")}
            placeholderTextColor={colors.textPlaceholder}
            style={[kit.input, styles.flex]}
            multiline
            maxLength={120}
            accessibilityLabel={tr("Goal", "Obiettivo")}
          />
          <VoiceButton onTranscript={(title) => save({ ...goal, title: title.slice(0, 120) })} />
        </View>
        {goal.milestones.length > 0 && <StoneRow done={done} total={goal.milestones.length} label={tr(`${done} of ${goal.milestones.length} milestones`, `${done} tappe su ${goal.milestones.length}`)} />}

        <SectionTitle>{tr("Milestones", "Tappe")}</SectionTitle>
        {goal.milestones.map((m, i) => (
          <Row
            key={`${i}${m.title}`}
            title={m.title}
            left={
              <TouchableOpacity onPress={() => toggle(i)} accessibilityRole="checkbox" accessibilityState={{ checked: m.done }} accessibilityLabel={m.title} style={[kit.iconBtn, { marginLeft: -8 }]}>
                <Ionicons name={m.done ? "checkmark-circle" : "ellipse-outline"} size={26} color={m.done ? colors.success : colors.accent} />
              </TouchableOpacity>
            }
            right={
              <TouchableOpacity onPress={() => save({ ...goal, milestones: goal.milestones.filter((_, j) => j !== i) })} accessibilityRole="button" accessibilityLabel={tr(`Remove ${m.title}`, `Rimuovi ${m.title}`)} style={kit.iconBtn}>
                <Ionicons name="close" size={20} color={colors.textMuted} />
              </TouchableOpacity>
            }
          />
        ))}
        <Card style={{ gap: spacing.sm }}>
          <TextInput value={step} onChangeText={setStep} onSubmitEditing={add} placeholder={tr("Next milestone", "Prossima tappa")} placeholderTextColor={colors.textPlaceholder} style={kit.input} maxLength={120} accessibilityLabel={tr("Next milestone", "Prossima tappa")} />
          <Button label={tr("Add milestone", "Aggiungi tappa")} kind="secondary" onPress={add} disabled={!step.trim() || !goal.title.trim()} />
          {!goal.milestones.length && <Button label={busy ? tr("Thinking…", "Ci penso…") : tr("Suggest some", "Suggeriscine alcune")} kind="quiet" onPress={() => void suggest()} disabled={busy || goal.title.trim().length < 4} />}
        </Card>
        {next && (
          <Button
            label={tr("Start on the next one", "Inizia dalla prossima")}
            onPress={() => void addTask(next.title, { project: goal.title.slice(0, 40) }).then((t) => router.replace(`/task/${t.id}`)).catch(() => {})}
          />
        )}
        {!!id && (
          <Button
            label={tr("Delete this goal", "Elimina obiettivo")}
            kind="danger"
            onPress={() => Alert.alert(tr("Delete this goal?", "Eliminare questo obiettivo?"), tr("Its milestones go too. Stones already in your pond stay.", "Anche le tappe vengono eliminate. I sassi nello stagno restano."), [
              { text: tr("Cancel", "Annulla"), style: "cancel" },
              { text: tr("Delete", "Elimina"), style: "destructive", onPress: () => void deleteGoal(goal.id).then(() => router.back()).catch(() => {}) },
            ])}
          />
        )}
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" }, flex: { flex: 1 } });
