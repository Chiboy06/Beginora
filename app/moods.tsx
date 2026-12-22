// The month as faces. A picture of the days, never a score.

import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Card, RoundButton, kit } from "../components/Kit";
import { Face } from "../components/Water";
import { GlassScreen } from "../components/GlassSurface";
import { getJournalEntries, type JournalEntry } from "../lib/storage/database";
import { helpedLabel, moodLabel, MOODS } from "../lib/planner/moods";
import { monthGrid, sameDay, weekDays } from "../lib/planner/schedule";
import { locale, longDay, tr } from "../lib/ui/tr";
import { spacing } from "../lib/theme";

export default function MoodsScreen() {
  const router = useRouter();
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  useFocusEffect(useCallback(() => {
    getJournalEntries(month.getTime()).then((all) => setEntries(all.filter((e) => e.createdAt < new Date(month.getFullYear(), month.getMonth() + 1, 1).getTime()))).catch(() => setEntries([]));
  }, [month]));

  const days = monthGrid(month.getFullYear(), month.getMonth());
  const shown = days.filter((_, i) => days.slice(i - (i % 7), i - (i % 7) + 7).some((d) => d.getMonth() === month.getMonth()));
  const move = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const counts = MOODS.map((m) => ({ key: m.key, n: entries.filter((e) => e.mood === m.key).length })).filter((c) => c.n).sort((a, b) => b.n - a.n);
  const helped = new Map<string, number>();
  for (const e of entries) if (["great", "good", "calm"].includes(e.mood ?? "")) for (const t of e.tags) if (t !== "Routine") helped.set(t, (helped.get(t) ?? 0) + 1);
  const top = [...helped].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => helpedLabel(t));

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]}>
        <View style={styles.head}>
          <RoundButton icon="chevron-back" label={tr("Previous month", "Mese precedente")} onPress={() => move(-1)} />
          <Text style={kit.rowTitle} accessibilityRole="header">{month.toLocaleDateString(locale(), { month: "long", year: "numeric" })}</Text>
          <RoundButton icon="chevron-forward" label={tr("Next month", "Mese successivo")} onPress={() => move(1)} />
        </View>
        <Card style={{ padding: 12 }}>
          <View style={kit.gridRow}>
            {weekDays(new Date()).map((d) => <Text key={d.getDay()} style={kit.gridHead}>{d.toLocaleDateString(locale(), { weekday: "narrow" })}</Text>)}
          </View>
          <View style={kit.grid}>
            {shown.map((d) => {
              if (d.getMonth() !== month.getMonth()) return <View key={d.getTime()} style={kit.cell} />;
              const e = entries.find((x) => x.mood && sameDay(new Date(x.createdAt), d));
              return (
                <TouchableOpacity
                  key={d.getTime()}
                  disabled={!e}
                  onPress={() => e && router.push({ pathname: "/journal/new", params: { id: e.id } })}
                  accessibilityRole="button"
                  accessibilityLabel={`${longDay(d)}: ${e ? moodLabel(e.mood!) : tr("nothing saved", "niente salvato")}`}
                  style={kit.cell}
                >
                  {e ? <Face mood={e.mood!} size={38} /> : <Text style={kit.muted}>{d.getDate()}</Text>}
                </TouchableOpacity>
              );
            })}
          </View>
        </Card>
        {counts.length === 0 ? (
          <Text style={kit.body}>{tr("No faces yet this month. One word about today is enough.", "Ancora nessuna faccina questo mese. Basta una parola su oggi.")}</Text>
        ) : (
          <Card style={{ gap: spacing.sm }}>
            {counts.slice(0, 4).map((c) => (
              <View key={c.key} style={styles.count}>
                <Face mood={c.key} size={32} />
                <Text style={[kit.body, { flex: 1 }]}>{moodLabel(c.key)}</Text>
                <Text style={kit.muted}>{c.n === 1 ? tr("1 time", "1 volta") : tr(`${c.n} times`, `${c.n} volte`)}</Text>
              </View>
            ))}
            {top.length > 0 && <Text style={kit.muted}>{tr("On better days you noted: ", "Nei giorni migliori hai segnato: ")}{top.join(", ")}.</Text>}
          </Card>
        )}
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  count: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 40 },
});
