// Mood & journal: a week of moods at a glance and the entries for one day.
// A summary, never a score.

import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Button, Card, Chip, SectionTitle, WeekStrip, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { getJournalEntries, type JournalEntry } from "../../lib/storage/database";
import { helpedLabel, moodFor, moodLabel, MOODS } from "../../lib/planner/moods";
import { addDays, sameDay, startOfDay, startOfWeek, timeLabel } from "../../lib/planner/schedule";
import { longDay, tr } from "../../lib/ui/tr";
import { Face } from "../../components/Water";
import { colors, radii, spacing, typography } from "../../lib/theme";
import { prefs } from "../../lib/store/prefs";
import { setMoodCheckIn } from "../../lib/planner/mood-checkin";

export default function JournalScreen() {
  const router = useRouter();
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [selected, setSelected] = useState(startOfDay(new Date()));
  const [checkIn, setCheckIn] = useState(prefs.moodCheckIn);
  const [checkInNote, setCheckInNote] = useState<string | null>(null);
  const changeCheckIn = async (enabled: boolean, hour: number) => {
    const r = await setMoodCheckIn(enabled, hour, 0);
    setCheckIn(prefs.moodCheckIn);
    setCheckInNote(r.message);
  };

  useFocusEffect(
    useCallback(() => {
      // Ten weeks back is enough for the strip and the summary.
      getJournalEntries(addDays(startOfDay(new Date()), -70).getTime()).then(setEntries).catch(() => setEntries([]));
    }, []),
  );

  const onDay = entries.filter((e) => sameDay(new Date(e.createdAt), selected));
  const week = entries.filter((e) => e.createdAt >= startOfWeek(selected).getTime() && e.createdAt < addDays(startOfWeek(selected), 7).getTime());
  const counts = MOODS.map((m) => ({ mood: m, n: week.filter((e) => e.mood === m.key).length })).filter((c) => c.n > 0);
  const tags = [...new Set(week.flatMap((e) => e.tags).filter((t) => t !== "Routine"))].slice(0, 8);

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={kit.screenPad}>
        <Card>
          <View style={styles.nav}>
            <Button label={tr("Previous week", "Settimana prima")} kind="quiet" onPress={() => setSelected(addDays(selected, -7))} />
            <Button label={tr("Next week", "Settimana dopo")} kind="quiet" onPress={() => setSelected(addDays(selected, 7))} />
          </View>
          <WeekStrip
            selected={selected}
            onSelect={setSelected}
            marks={(d) => moodFor(entries.find((e) => e.mood && sameDay(new Date(e.createdAt), d))?.mood)?.emoji ?? false}
          />
        </Card>

        <Button label={tr("Tell me about today", "Raccontami di oggi")} kind="sun" icon="mic" onPress={() => router.push("/journal/talk")} style={{ marginTop: spacing.lg }} />
        <Button label={tr("Type instead", "Preferisco scrivere")} kind="quiet" onPress={() => router.push("/journal/new")} />

        <Card style={{ marginTop: spacing.md, gap: spacing.sm }}>
          <View style={kit.switchRow}>
            <Text style={kit.switchLabel}>{tr("Ask me how my day was, every day", "Chiedimi ogni giorno com'è andata")}</Text>
            <Switch
              value={checkIn.enabled}
              onValueChange={(v) => void changeCheckIn(v, checkIn.hour)}
              trackColor={{ true: colors.accent, false: colors.border }}
              accessibilityLabel={tr("Ask me how my day was, every day", "Chiedimi ogni giorno com'è andata")}
            />
          </View>
          {checkIn.enabled && (
            <View style={kit.chips}>
              {[18, 19, 20, 21, 22].map((h) => (
                <Chip key={h} label={`${h}:00`} selected={checkIn.hour === h} onPress={() => void changeCheckIn(true, h)} />
              ))}
            </View>
          )}
          <Text style={kit.muted}>{checkInNote ?? tr("One quiet notification, at the time you pick.", "Una sola notifica silenziosa, all'ora che scegli.")}</Text>
        </Card>

        <SectionTitle>{longDay(selected)}</SectionTitle>
        {onDay.length === 0 && <Text style={kit.muted}>{tr("Nothing written this day.", "Niente scritto in questo giorno.")}</Text>}
        <View style={{ gap: spacing.sm }}>
          {onDay.map((e) => {
            const m = moodFor(e.mood);
            return (
              <TouchableOpacity key={e.id} onPress={() => router.push({ pathname: "/journal/new", params: { id: e.id } })} accessibilityRole="button" style={styles.entry}>
                <Face mood={e.mood ?? "okay"} size={44} />
                <View style={styles.flex}>
                  <Text style={styles.title}>{e.title || (m ? moodLabel(m.key) : tr("Entry", "Pagina"))}</Text>
                  {!!e.body && <Text style={kit.muted} numberOfLines={2}>{e.body}</Text>}
                  <Text style={kit.muted}>{timeLabel(new Date(e.createdAt))}{e.tags.length ? ` · ${e.tags.map(helpedLabel).join(", ")}` : ""}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {counts.length > 0 && (
          <>
            <SectionTitle>{tr("This week", "Questa settimana")}</SectionTitle>
            <Card style={{ gap: spacing.sm }}>
              <View style={kit.chips}>
                {counts.map(({ mood, n }) => (
                  <View key={mood.key} style={styles.count}><Text style={styles.countText}>{moodLabel(mood.key)} ×{n}</Text></View>
                ))}
              </View>
              {tags.length > 0 && <Text style={kit.muted}>{tr("What helped", "Cosa ha aiutato")}: {tags.map(helpedLabel).join(", ")}</Text>}
            </Card>
          </>
        )}
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  nav: { flexDirection: "row", justifyContent: "space-between" },
  entry: { flexDirection: "row", gap: spacing.md, alignItems: "center", backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderLight },
  title: { ...typography.headline, color: colors.textPrimary },
  count: { paddingHorizontal: 12, minHeight: 34, justifyContent: "center", borderRadius: radii.full, backgroundColor: colors.accentMuted },
  countText: { ...typography.subheadline, color: colors.textPrimary, fontWeight: "600" },
});
