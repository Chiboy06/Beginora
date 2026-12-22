// You: the pond, where every finished thing is a stone that stays, and the way
// to the journal, moods, what was noticed, goals and settings.

import { useCallback, useState } from "react";
import { ScrollView, Text } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RoundButton, Row, TopBar, kit } from "../components/Kit";
import { Pond } from "../components/Water";
import { GlassScreen } from "../components/GlassSurface";
import { getFinished, getJournalEntries } from "../lib/storage/database";
import { prefs } from "../lib/store/prefs";
import { tr } from "../lib/ui/tr";
import { spacing } from "../lib/theme";

export default function YouScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [month, setMonth] = useState({ stones: 0, pages: 0, milestones: 0 });
  useFocusEffect(useCallback(() => {
    const now = new Date();
    const since = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    void Promise.all([getFinished(since), getJournalEntries(since)])
      .then(([done, pages]) => setMonth({ stones: done.length, pages: pages.length, milestones: done.filter((d) => d.kind === "milestone").length }))
      .catch(() => {});
  }, []));

  const count = month.stones === 1 ? tr("1 stone this month.", "1 sasso questo mese.") : tr(`${month.stones} stones this month.`, `${month.stones} sassi questo mese.`);
  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md, paddingTop: insets.top + spacing.md }]}>
        <TopBar title={prefs.userName || tr("You", "Tu")} onBack={() => router.back()} right={<RoundButton icon="settings-outline" label={tr("Settings", "Impostazioni")} onPress={() => router.push("/settings")} />} />
        <Text style={kit.h1} accessibilityRole="header">{tr("Your pond", "Il tuo stagno")}</Text>
        <Pond stones={month.stones} lilies={month.pages + month.milestones} flowers={month.milestones} label={count} />
        <Text style={kit.body}>
          {month.stones === 0
            ? tr("Finish one small step and the first stone lands here.", "Finisci un piccolo passo e qui cade il primo sasso.")
            : `${count} ${tr("A quiet day takes nothing away: the water just rests.", "Un giorno di pausa non toglie nulla: l'acqua riposa.")}`}
        </Text>
        <Row icon="chatbubble-outline" title={tr("Journal", "Diario")} sub={tr("Talk about your day", "Racconta la tua giornata")} onPress={() => router.push("/journal")} />
        <Row icon="happy-outline" title={tr("My month in faces", "Il mio mese in faccine")} onPress={() => router.push("/moods")} />
        <Row icon="bulb-outline" title={tr("What I noticed", "Cosa ho notato")} sub={tr("What works, what keeps waiting", "Cosa funziona, cosa resta in attesa")} onPress={() => router.push("/noticed")} />
        <Row icon="flag-outline" title={tr("Goals", "Obiettivi")} onPress={() => router.dismissTo({ pathname: "/tasks", params: { view: "year" } })} />
        <Row icon="repeat-outline" title={tr("Routines", "Routine")} onPress={() => router.push("/routines")} />
      </ScrollView>
    </GlassScreen>
  );
}
