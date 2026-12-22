// First launch: one question, and a first step to walk away with.

import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassScreen } from "../components/GlassSurface";
import { Button, Chip, kit } from "../components/Kit";
import { VoiceButton } from "../components/VoiceButton";
import { crisisReply, decompose } from "../lib/ai/decomposer";
import { useChatStore } from "../lib/store/chat-store";
import { useOnboardingStore } from "../lib/store/onboarding-store";
import { useTaskStore } from "../lib/store/task-store";
import { tr } from "../lib/ui/tr";
import { colors, fonts, spacing } from "../lib/theme";

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const complete = useOnboardingStore((s) => s.complete);
  // Read so the screen redraws in the language just picked.
  const language = useChatStore((s) => s.language);
  const setLanguage = useChatStore((s) => s.setLanguage);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const enter = () => {
    complete();
    router.replace("/(tabs)");
  };

  const find = async () => {
    const title = text.trim();
    if (!title || busy) return;
    const support = crisisReply(title);
    if (support) return Alert.alert("", support);
    setBusy(true);
    try {
      const plan = await decompose(title);
      await useTaskStore.getState().createTaskWithPlan(title.slice(0, 200), plan.firstAction, plan.steps);
      enter();
    } catch {
      setBusy(false);
      Alert.alert(tr("That didn't save", "Non salvato"), tr("Your words are still here. Please try again.", "Le tue parole sono ancora qui. Riprova."));
    }
  };

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[styles.body, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.lg }]} keyboardShouldPersistTaps="handled">
        <View style={kit.chips}>
          <Text style={styles.name}>Beginora</Text>
          <Chip label="English" selected={language === "en"} onPress={() => setLanguage("en")} />
          <Chip label="Italiano" selected={language === "it"} onPress={() => setLanguage("it")} />
        </View>
        <View style={styles.middle}>
          <Text style={[kit.h1, { fontSize: 34, lineHeight: 40 }]} accessibilityRole="header">{tr("What have you been putting off?", "Cosa stai rimandando?")}</Text>
          <Text style={kit.body}>{tr("Say it in your own words. You get one small step back.", "Dillo a parole tue. Ricevi un piccolo passo.")}</Text>
          <View style={styles.row}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={tr("e.g. My history essay", "es. Il tema di storia")}
              placeholderTextColor={colors.textPlaceholder}
              style={[kit.input, { flex: 1, minHeight: 72 }]}
              multiline
              maxLength={200}
              accessibilityLabel={tr("What you have been putting off", "Cosa stai rimandando")}
            />
            <VoiceButton size={28} onPartial={setText} onTranscript={setText} />
          </View>
          <Button label={busy ? tr("Finding one small step…", "Cerco un piccolo passo…") : tr("Find my first step", "Trova il primo passo")} kind="sun" onPress={() => void find()} disabled={busy || !text.trim()} />
          <Button label={tr("Just look around", "Dai solo un'occhiata")} kind="quiet" onPress={enter} />
        </View>
        <Text style={kit.muted}>
          {tr(
            "Your tasks stay on this phone. Voice uses your phone's own speech service, which may go online. Beginora is a planning aid, not medical care.",
            "Le tue attività restano su questo telefono. La voce usa il servizio vocale del telefono, che può andare online. Beginora aiuta a pianificare, non è assistenza medica.",
          )}
        </Text>
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, paddingHorizontal: spacing.xxl, gap: spacing.lg },
  name: { fontFamily: fonts.display, fontWeight: "700", fontSize: 22, color: colors.accent, flex: 1 },
  middle: { flex: 1, justifyContent: "center", gap: spacing.md },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
});
