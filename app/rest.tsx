// A 30-second rest: tap the glowing lily pad. It ends by itself, keeps no
// score between rests, and leads back to the work.

import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassScreen } from "../components/GlassSurface";
import { Button, TopBar, kit } from "../components/Kit";
import { tr } from "../lib/ui/tr";
import { gradients, shadow, spacing } from "../lib/theme";

const SECONDS = 30;
const PADS = [[14, 20], [126, 4], [238, 26], [36, 122], [200, 130], [110, 214], [8, 236], [236, 240]];
const nextPad = (i: number) => (i + 1 + Math.floor(Math.random() * (PADS.length - 1))) % PADS.length;
const LEAF = ["#9ED6B4", "#4C9C78"] as const;

export default function RestScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [endAt, setEndAt] = useState<number | null>(null);
  const [left, setLeft] = useState(SECONDS);
  const [lit, setLit] = useState(4);
  const [caught, setCaught] = useState(0);
  const over = left === 0;
  const on = endAt !== null && !over;

  useEffect(() => {
    if (endAt === null) return;
    const t = setInterval(() => {
      const s = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) clearInterval(t);
    }, 250);
    return () => clearInterval(t);
  }, [endAt]);

  const tap = (i: number) => {
    if (!on || i !== lit) return;
    setCaught((n) => n + 1);
    // Always another pad, never the same one twice.
    setLit(nextPad(i));
  };

  return (
    <GlassScreen>
      <View style={[styles.body, { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.lg }]}>
        <TopBar title={tr("Rest", "Pausa")} onBack={() => router.back()} />
        <Text style={kit.h1} accessibilityRole="header" accessibilityLiveRegion="polite">{over ? tr("Rested. Ready?", "Riposato. Pronto?") : tr("Tap the glowing pad", "Tocca la foglia che brilla")}</Text>
        <Text style={kit.body}>{over ? tr("Pick up where you stopped.", "Riprendi da dove eri.") : tr("Slow is fine. Breathe out as you tap.", "Piano va bene. Espira quando tocchi.")}</Text>
        <View style={styles.water}>
          {PADS.map(([x, y], i) => (
            <Pressable key={i} onPress={() => tap(i)} disabled={!on} accessibilityRole="button" accessibilityLabel={on && i === lit ? tr("Glowing pad", "Foglia che brilla") : tr("Pad", "Foglia")} style={[styles.pad, { left: x, top: y }]}>
              <LinearGradient colors={on && i === lit ? gradients.sun : LEAF} style={styles.leaf} />
            </Pressable>
          ))}
        </View>
        <View style={styles.counts}>
          <Text style={kit.muted}>{tr(`${left} seconds left`, `${left} secondi`)}</Text>
          <Text style={kit.muted}>{tr(`${caught} caught`, `${caught} prese`)}</Text>
        </View>
        <View style={{ flex: 1 }} />
        {endAt === null && <Button label={tr("Start", "Inizia")} kind="sun" onPress={() => setEndAt(Date.now() + SECONDS * 1000)} />}
        <Button label={tr("Back to my work", "Torna al lavoro")} kind={over ? "primary" : "quiet"} onPress={() => router.back()} />
        <Text style={[kit.muted, { textAlign: "center" }]}>{tr("No high score. It ends by itself, so rest stays short.", "Nessun punteggio. Finisce da sola, così la pausa resta breve.")}</Text>
      </View>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, paddingHorizontal: spacing.xxl, gap: spacing.md },
  water: { width: 326, height: 330, alignSelf: "center" },
  pad: { position: "absolute", width: 84, height: 72, ...shadow.md },
  leaf: { flex: 1, borderRadius: 42 },
  counts: { flexDirection: "row", justifyContent: "space-between" },
});
