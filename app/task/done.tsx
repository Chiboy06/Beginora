// A finished step: the stone drops in, then rest or go on.

import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassScreen } from "../../components/GlassSurface";
import { Button, kit } from "../../components/Kit";
import { LaidStone } from "../../components/Water";
import { useTaskStore } from "../../lib/store/task-store";
import { prefs } from "../../lib/store/prefs";
import { stepsOf } from "../../lib/planner/pond";
import { tr } from "../../lib/ui/tr";
import { spacing } from "../../lib/theme";

export default function StepDoneScreen() {
  const { id = "", last } = useLocalSearchParams<{ id?: string; last?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const task = useTaskStore((s) => s.tasks.find((t) => t.id === id));
  const more = task && last !== "1" ? stepsOf(task) : null;
  const goOn = () => (more ? router.replace({ pathname: "/task/focus", params: { id, minutes: "10" } }) : router.dismissTo("/"));
  const goOnLabel = more ? tr(`Go to step ${more.at + 1}`, `Vai al passo ${more.at + 1}`) : tr("Back to Today", "Torna a Oggi");
  return (
    <GlassScreen>
      <View style={[styles.body, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
        <View style={styles.middle}>
          <LaidStone />
          <Text style={[kit.h1, styles.text]} accessibilityRole="header">{more || !id ? tr("That is one stone laid.", "Un sasso è posato.") : tr("You finished it.", "L'hai finito.")}</Text>
          <Text style={[kit.body, styles.text]}>{tr("You started, and you got there. It is in your pond now.", "Hai iniziato, e ci sei arrivato. Ora è nel tuo stagno.")}</Text>
        </View>
        {prefs.offerRest && <Button label={tr("Rest for 30 seconds", "Pausa di 30 secondi")} onPress={() => router.push("/rest")} />}
        <Button label={goOnLabel} kind={prefs.offerRest ? "quiet" : "primary"} onPress={goOn} />
        {more && <Button label={tr("That's enough for now", "Per ora basta così")} kind="quiet" onPress={() => router.dismissTo("/")} />}
      </View>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, paddingHorizontal: spacing.xxl, gap: spacing.sm },
  middle: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md },
  text: { textAlign: "center" },
});
