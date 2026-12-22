// What I noticed: a few plain observations, each with one thing to do.

import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, Text, View } from "react-native";
import { useFocusEffect, useRouter, type Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, kit } from "../components/Kit";
import { GlassScreen } from "../components/GlassSurface";
import { feedMinutes } from "../lib/focus/usage-signals";
import { getAppEvents, hasUsageAccess } from "../lib/native/usage-access";
import { noticed, type Note } from "../lib/planner/noticed";
import { makeSmaller } from "../lib/planner/smaller";
import { startOfDay } from "../lib/planner/schedule";
import { getFinished, getJournalEntries, getOutcomesSince, getTasks } from "../lib/storage/database";
import { prefs } from "../lib/store/prefs";
import { useTaskStore } from "../lib/store/task-store";
import { tr } from "../lib/ui/tr";
import { colors, spacing } from "../lib/theme";

const DAY = 86_400_000;

async function look(): Promise<Note[]> {
  const now = Date.now();
  const today = startOfDay(new Date()).getTime();
  const [finished, tasks, outcomes, journal] = await Promise.all([getFinished(now - 28 * DAY), getTasks(), getOutcomesSince(now - 14 * DAY), getJournalEntries(now - 60 * DAY)]);
  let feeds = null;
  if (prefs.usageSignalsEnabled && (await hasUsageAccess())) {
    const events = await getAppEvents(today - 7 * DAY).catch(() => []);
    // Android keeps these events for only a few days, so empty days are left out.
    const before = [2, 3, 4, 5, 6, 7].map((n) => feedMinutes(events, today - n * DAY, today - (n - 1) * DAY)).filter((m) => m > 0);
    if (before.length >= 2) feeds = { yesterday: feedMinutes(events, today - DAY, today), usual: Math.round(before.reduce((a, b) => a + b, 0) / before.length) };
  }
  return noticed({ now, finished, tasks, outcomes, journal, feeds });
}

export default function NoticedScreen() {
  const router = useRouter();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [busy, setBusy] = useState(false);
  useFocusEffect(useCallback(() => {
    look().then(setNotes).catch(() => setNotes([]));
  }, []));

  const act = async (n: Note) => {
    const task = n.smaller ? useTaskStore.getState().tasks.find((t) => t.id === n.smaller) : undefined;
    if (task) {
      setBusy(true);
      await makeSmaller(task).catch(() => Alert.alert(tr("That didn't work", "Non ha funzionato"), tr("Your step is unchanged.", "Il tuo passo non è cambiato.")));
      setBusy(false);
    }
    router.push(n.route as Href);
  };

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]}>
        <Text style={kit.h1} accessibilityRole="header">{tr("What I noticed", "Cosa ho notato")}</Text>
        {!notes && <ActivityIndicator color={colors.accent} />}
        {notes?.length === 0 && <Text style={kit.body}>{tr("Nothing yet. After about a week of finished steps, patterns show up here.", "Ancora niente. Dopo circa una settimana di passi finiti, qui appaiono delle abitudini.")}</Text>}
        {notes?.map((n) => (
          <Card key={n.key} style={{ gap: spacing.sm }}>
            <View style={{ flexDirection: "row", gap: spacing.md, alignItems: "center" }}>
              <View style={kit.bubble}><Ionicons name={n.icon} size={22} color={colors.accent} /></View>
              <Text style={[kit.rowTitle, { flex: 1 }]}>{n.title}</Text>
            </View>
            <Text style={kit.body}>{n.body}</Text>
            <Button label={n.action} kind="secondary" onPress={() => void act(n)} disabled={busy} />
          </Card>
        ))}
        <Text style={kit.muted}>{tr("Worked out on this phone from what you finished and saved. Nothing is sent.", "Calcolato su questo telefono da ciò che hai finito e salvato. Non viene inviato nulla.")}</Text>
        {!prefs.usageSignalsEnabled && <Button label={tr("Also notice phone use", "Nota anche l'uso del telefono")} kind="quiet" onPress={() => router.push("/settings/nudges")} />}
      </ScrollView>
    </GlassScreen>
  );
}
