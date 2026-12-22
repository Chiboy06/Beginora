// Plan my week: talk through a rough plan, see what doesn't match your goals,
// fix the tables (project, task, due date), then create everything at once.

import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, Share, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Chip, SectionTitle, kit } from "../components/Kit";
import { GlassScreen } from "../components/GlassSurface";
import { VoiceButton } from "../components/VoiceButton";
import { prefs } from "../lib/store/prefs";
import { useTaskStore } from "../lib/store/task-store";
import { reviewWeek } from "../lib/planner/weekly-ai";
import { carryOverTasks, dueToMs, isoDay, planAsText, type PlannedTask, type WeeklyReview } from "../lib/planner/weekly";
import { addDays, startOfDay } from "../lib/planner/schedule";
import { locale, tx } from "../lib/ui/tr";
import { colors, spacing, typography } from "../lib/theme";

type Step = "draft" | "review" | "done";
type CarryChoice = "keep" | "done" | "drop";

const SOURCE_TEXT: Record<WeeklyReview["source"], string> = {
  online: "Checked against your goals by your online model.",
  phone: "Checked against your goals by the model on your phone.",
  rules: "No AI model was available, so your plan was split into tasks as written. The goal check needs a phone model or an online model.",
};

const dayChip = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale(), { weekday: "short", day: "numeric" });

export default function WeeklyPlanScreen() {
  const router = useRouter();
  const tasks = useTaskStore((s) => s.tasks);
  const loadTasks = useTaskStore((s) => s.loadTasks);
  const addTask = useTaskStore((s) => s.addTask);
  const setStatus = useTaskStore((s) => s.setStatus);
  const removeTask = useTaskStore((s) => s.removeTask);
  const [step, setStep] = useState<Step>("draft");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<WeeklyReview | null>(null);
  const [rows, setRows] = useState<PlannedTask[]>([]);
  const [carryChoice, setCarryChoice] = useState<Record<string, CarryChoice>>({});
  const [projects, setProjects] = useState(prefs.projects);
  const [goalSaved, setGoalSaved] = useState(false);
  const [created, setCreated] = useState(0);

  useFocusEffect(useCallback(() => { void loadTasks(); setProjects(prefs.projects); }, [loadTasks]));

  const carry = useMemo(() => carryOverTasks(tasks, new Date()), [tasks]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => isoDay(addDays(startOfDay(new Date()), i))), []);
  const goals = prefs.goalsText;

  const check = async () => {
    setBusy(true);
    try {
      const r = await reviewWeek({ goals, projects, draft, carry: carry.map((t) => t.title), guide: prefs.planningGuide });
      setReview(r);
      setRows(r.tasks);
      setCarryChoice(Object.fromEntries(carry.map((t) => [t.id, "keep" as CarryChoice])));
      setStep("review");
    } finally {
      setBusy(false);
    }
  };

  const update = (i: number, patch: Partial<PlannedTask>) => setRows((all) => all.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const removeMatching = (item: string) => setRows((all) => all.filter((r) => !r.task.toLowerCase().includes(item.toLowerCase().slice(0, 20)) && !item.toLowerCase().includes(r.task.toLowerCase())));
  const newProjects = [...new Set(rows.map((r) => r.project).filter((p): p is string => !!p && !projects.some((x) => x.toLowerCase() === p.toLowerCase())))];
  const toCreate = rows.filter((r) => r.task.trim());
  const drops = carry.filter((t) => carryChoice[t.id] === "drop");
  // Any other task app on the phone (Todoist, Google Tasks, Linear ...) can take the plan as text.
  const share = () => void Share.share({ message: planAsText(toCreate, carry.filter((t) => carryChoice[t.id] === "keep").map((t) => t.title)) }).catch(() => {});

  const approve = async () => {
    const run = async () => {
      setBusy(true);
      let n = 0;
      try {
        for (const r of toCreate) {
          await addTask(r.task.trim().slice(0, 200), { project: r.project, dueAt: dueToMs(r.due) });
          n += 1;
        }
        for (const t of carry) {
          if (carryChoice[t.id] === "done") await setStatus(t.id, "done");
          if (carryChoice[t.id] === "drop") await removeTask(t.id);
        }
        setCreated(n);
        setStep("done");
      } catch {
        Alert.alert(tx("Not everything was saved"), tx("{0} of {1} tasks were created. Please check Plan and try the rest again.", n, toCreate.length));
      } finally {
        setBusy(false);
      }
    };
    if (drops.length === 0) return run();
    Alert.alert(tx("Let go of {0} old {1}?", drops.length, drops.length === 1 ? "task" : "tasks"), tx("They will be deleted. This can't be undone."), [
      { text: tx("Cancel"), style: "cancel" },
      { text: tx("Create and let go"), style: "destructive", onPress: () => void run() },
    ]);
  };

  if (step === "done") {
    return (
      <GlassScreen>
        <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.lg }]}>
          <Text style={kit.h1} accessibilityRole="header">{tx("Your week is planned")}</Text>
          <Text style={kit.sub}>{created} {created === 1 ? "task" : "tasks"} {tx("added")}{carry.length ? tx(", {0} carried over", carry.filter((t) => carryChoice[t.id] === "keep").length) : ""}{tx(". Start with one small step.")}</Text>
          <Button label={tx("See my week in Plan")} icon="calendar" onPress={() => router.replace("/tasks")} />
          <Button label={tx("Also send to another task app")} kind="secondary" icon="share-outline" onPress={share} />
          <Button label={tx("Back to Today")} kind="quiet" onPress={() => router.replace("/")} />
        </ScrollView>
      </GlassScreen>
    );
  }

  if (step === "review" && review) {
    return (
      <GlassScreen>
        <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]} keyboardShouldPersistTaps="handled">
          <Text style={kit.muted}>{tx(SOURCE_TEXT[review.source])}</Text>

          {review.flags.length > 0 && (
            <Card style={[styles.flagCard, { gap: spacing.md }]}>
              <Text style={styles.cardTitle}>{tx("Worth a second look")}</Text>
              {review.flags.map((f) => (
                <View key={f.item} style={{ gap: 4 }}>
                  <Text style={[kit.body, { fontWeight: "600" }]}>{f.item}</Text>
                  <Text style={kit.muted}>{f.reason}</Text>
                  <View style={kit.chips}>
                    <Chip label={tx("Remove from plan")} onPress={() => removeMatching(f.item)} />
                    <Chip label={tx("Keep it")} selected onPress={() => {}} />
                  </View>
                </View>
              ))}
            </Card>
          )}

          {(review.goalUpdate || newProjects.length > 0) && !goalSaved && (
            <Card style={{ gap: spacing.sm }}>
              <Text style={styles.cardTitle}>{tx("Update your goals?")}</Text>
              {review.goalUpdate && <Text style={kit.body}>{review.goalUpdate}</Text>}
              {newProjects.length > 0 && <Text style={kit.muted}>{tx("New projects in this plan:")} {newProjects.join(", ")}</Text>}
              <View style={kit.chips}>
                <Chip
                  label={tx("Save to my goals")}
                  onPress={() => {
                    if (review.goalUpdate) prefs.goalsText = `${prefs.goalsText.trim()}\n- ${review.goalUpdate}`.trim();
                    prefs.projects = [...prefs.projects, ...newProjects];
                    setProjects(prefs.projects);
                    setGoalSaved(true);
                  }}
                />
                <Chip label={tx("Not now")} onPress={() => setGoalSaved(true)} />
              </View>
            </Card>
          )}

          <SectionTitle>{tx("New tasks ({0})", toCreate.length)}</SectionTitle>
          {rows.map((r, i) => (
            <Card key={i} style={{ gap: spacing.sm }}>
              <View style={styles.rowTop}>
                <TextInput
                  value={r.task}
                  onChangeText={(t) => update(i, { task: t })}
                  style={[kit.input, { flex: 1 }]}
                  maxLength={200}
                  accessibilityLabel={tx("Task {0}", i + 1)}
                />
                <TouchableOpacity onPress={() => setRows((all) => all.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel={tx("Remove task {0}", i + 1)} style={styles.iconBtn}>
                  <Ionicons name="close-circle-outline" size={24} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollChips}>
                <Text style={styles.label}>{tx("Project")}</Text>
                <Chip label={tx("None")} selected={!r.project} onPress={() => update(i, { project: null })} />
                {[...projects, ...(r.project && !projects.includes(r.project) ? [r.project] : [])].map((p) => (
                  <Chip key={p} label={p} selected={r.project === p} onPress={() => update(i, { project: p })} />
                ))}
              </ScrollView>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollChips}>
                <Text style={styles.label}>{tx("Due")}</Text>
                <Chip label={tx("No date")} selected={!r.due} onPress={() => update(i, { due: null })} />
                {[...days, ...(r.due && !days.includes(r.due) ? [r.due] : [])].map((d) => (
                  <Chip key={d} label={dayChip(d)} selected={r.due === d} onPress={() => update(i, { due: d })} />
                ))}
              </ScrollView>
            </Card>
          ))}
          <Button label={tx("Add a task")} kind="secondary" icon="add" onPress={() => setRows((all) => [...all, { project: null, task: "", due: null }])} />

          {carry.length > 0 && (
            <>
              <SectionTitle>{tx("Carrying over from last week ({0})", carry.length)}</SectionTitle>
              {carry.map((t) => (
                <Card key={t.id} style={{ gap: spacing.sm }}>
                  <Text style={kit.body}>{t.title}</Text>
                  {t.project && <Text style={kit.muted}>{t.project}</Text>}
                  <View style={kit.chips}>
                    {(["keep", "done", "drop"] as CarryChoice[]).map((c) => (
                      <Chip key={c} label={c === "keep" ? tx("Keep") : c === "done" ? tx("Already done") : tx("Let go")} selected={carryChoice[t.id] === c} onPress={() => setCarryChoice((all) => ({ ...all, [t.id]: c }))} />
                    ))}
                  </View>
                </Card>
              ))}
            </>
          )}

          <Button
            label={busy ? tx("Creating…") : tx("Create {0} {1}", toCreate.length, toCreate.length === 1 ? "task" : "tasks")}
            icon="checkmark-done"
            onPress={approve}
            disabled={busy || (toCreate.length === 0 && Object.values(carryChoice).every((c) => c === "keep"))}
            style={{ marginTop: spacing.lg }}
          />
          <Button label={tx("Send to another task app")} kind="secondary" icon="share-outline" onPress={share} disabled={toCreate.length === 0} />
          <Button label={tx("Change my plan")} kind="quiet" onPress={() => setStep("draft")} />
        </ScrollView>
      </GlassScreen>
    );
  }

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]} keyboardShouldPersistTaps="handled">
        <Text style={kit.h1} accessibilityRole="header">{tx("What's your plan for the week?")}</Text>
        <Text style={kit.sub}>{tx("Talk it through roughly. We'll check it against your goals and turn it into tasks you approve.")}</Text>

        {!goals.trim() && (
          <Card style={{ gap: spacing.sm }}>
            <Text style={kit.body}>{tx("You haven't written your goals yet. Without them there is nothing to check the plan against.")}</Text>
            <Button label={tx("Add my goals")} kind="secondary" onPress={() => router.push("/goals")} />
          </Card>
        )}

        <View style={styles.rowTop}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={tx("e.g. Finish the thesis literature review by Friday, call mum, run on Wednesday, fix the login bug tomorrow…")}
            placeholderTextColor={colors.textPlaceholder}
            style={[kit.input, { flex: 1, minHeight: 200, textAlignVertical: "top" }]}
            multiline
            maxLength={6000}
            accessibilityLabel={tx("My rough plan for the week")}
          />
          <VoiceButton onTranscript={(t) => setDraft((d) => (d ? `${d} ${t}` : t))} />
        </View>
        {carry.length > 0 && <Text style={kit.muted}>{carry.length} {tx("open")} {carry.length === 1 ? "task" : "tasks"} {tx("from last week will be shown separately.")}</Text>}

        <Button label={busy ? tx("Checking against your goals…") : tx("Check my plan")} icon="sparkles-outline" onPress={check} disabled={busy || draft.trim().length < 3} />
        {busy && <ActivityIndicator color={colors.accent} />}
        <Button label={tx("Edit my goals")} kind="quiet" onPress={() => router.push("/goals")} />
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  flagCard: { borderColor: colors.warning, borderWidth: 1, backgroundColor: colors.warningBg },
  cardTitle: { ...typography.headline, color: colors.textPrimary },
  rowTop: { flexDirection: "row", alignItems: "flex-start", gap: spacing.xs },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  scrollChips: { gap: spacing.sm, alignItems: "center", paddingRight: spacing.lg },
  label: { ...typography.footnote, color: colors.textSecondary, fontWeight: "600", width: 52 },
});
