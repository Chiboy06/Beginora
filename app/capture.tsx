// The "+" button: a sheet with one big way in (say it) and four plain ones.

import { Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, RoundButton, Row, kit } from "../components/Kit";
import { tr } from "../lib/ui/tr";
import { colors, gradients, shadow, spacing } from "../lib/theme";

export default function AddSheet() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const go = (to: Href) => router.replace(to);
  return (
    <View style={styles.fill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={tr("Close", "Chiudi")} />
      <View style={[styles.sheet, { marginBottom: insets.bottom + 10 }]} accessibilityViewIsModal>
        <LinearGradient colors={gradients.glass} style={[StyleSheet.absoluteFill, { borderRadius: 38 }]} />
        <View style={styles.head}>
          <Text style={[kit.h1, { flex: 1, fontSize: 26 }]} accessibilityRole="header">{tr("Add something", "Aggiungi qualcosa")}</Text>
          <RoundButton icon="close" label={tr("Close", "Chiudi")} onPress={() => router.back()} />
        </View>
        <Button label={tr("Say it, I will sort it", "Dillo, ci penso io")} kind="sun" icon="mic" onPress={() => go("/quick?voice=1")} />
        <Row icon="checkmark" title={tr("A task", "Un'attività")} sub={tr("Get a small first step", "Ricevi un piccolo primo passo")} onPress={() => go("/quick")} />
        <Row icon="chatbubble-outline" title={tr("A journal entry", "Una pagina di diario")} sub={tr("Talk, and it is written for you", "Parla, e viene scritta per te")} onPress={() => go("/journal/talk")} />
        <Row icon="document-text-outline" title={tr("A file", "Un file")} sub={tr("PDF, Word, slides or text", "PDF, Word, diapositive o testo")} onPress={() => go("/documents?add=1")} />
        <Row icon="calendar-outline" title={tr("A class or study block", "Una lezione o un blocco di studio")} sub={tr("Goes on your timetable", "Va nel tuo orario")} onPress={() => go("/study/event")} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.overlay },
  sheet: { marginHorizontal: 10, padding: 18, paddingTop: 22, gap: spacing.md, borderRadius: 38, borderWidth: 1, borderColor: colors.glassBorder, ...shadow.lg },
  head: { flexDirection: "row", alignItems: "center" },
});
