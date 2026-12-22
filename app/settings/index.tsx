// Settings: name, language and look here; everything else one page away.

import { useState } from "react";
import { Alert, ScrollView, Text, TextInput } from "react-native";
import { useRouter } from "expo-router";
import Constants from "expo-constants";
import { Card, Row, SectionTitle, Segment, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { useChatStore } from "../../lib/store/chat-store";
import { prefs } from "../../lib/store/prefs";
import { restartApp } from "../../lib/updates/update-service";
import { tr } from "../../lib/ui/tr";
import { colors, spacing } from "../../lib/theme";

// Colours and mounted screens are set at start-up, so a restart applies the change everywhere.
const askRestart = () =>
  Alert.alert(tr("Apply it now?", "Applicare adesso?"), tr("Beginora restarts in a second. Your tasks and chats are kept.", "Beginora si riavvia in un secondo. Attività e chat restano."), [
    { text: tr("Later", "Più tardi"), style: "cancel" },
    {
      text: tr("Restart now", "Riavvia ora"),
      onPress: async () => {
        if (!(await restartApp())) Alert.alert(tr("Almost done", "Quasi fatto"), tr("Close Beginora and open it again.", "Chiudi Beginora e riaprila."));
      },
    },
  ]);

export default function SettingsScreen() {
  const router = useRouter();
  const language = useChatStore((s) => s.language);
  const setLanguage = useChatStore((s) => s.setLanguage);
  const [name, setName] = useState(prefs.userName);
  const [look, setLook] = useState(prefs.appearance);

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: spacing.md }}>
          <Text style={kit.rowTitle}>{tr("What should I call you?", "Come ti chiamo?")}</Text>
          <TextInput
            style={kit.input}
            value={name}
            onChangeText={setName}
            onEndEditing={() => { prefs.userName = name; setName(prefs.userName); }}
            placeholder={tr("Your name (optional)", "Il tuo nome (facoltativo)")}
            placeholderTextColor={colors.textPlaceholder}
            maxLength={40}
            returnKeyType="done"
            accessibilityLabel={tr("Your name", "Il tuo nome")}
          />
          <Segment options={[{ key: "en", label: "English" }, { key: "it", label: "Italiano" }]} value={language} onChange={(l) => { if (l !== language) void setLanguage(l).then(askRestart); }} />
          <Segment
            options={[{ key: "system", label: tr("Like phone", "Come telefono") }, { key: "light", label: tr("Light", "Chiaro") }, { key: "dark", label: tr("Dark", "Scuro") }]}
            value={look}
            onChange={(a) => { if (a === look) return; prefs.appearance = a; setLook(a); askRestart(); }}
          />
        </Card>
        <Row icon="checkbox-outline" title={tr("How to use Beginora", "Come usare Beginora")} sub={tr("Set-up checklist and short answers", "Elenco per iniziare e risposte brevi")} onPress={() => router.push("/guide")} />
        <Row icon="sparkles-outline" title={tr("Assistant", "Assistente")} sub={tr("The model on your phone, pictures, online help", "Il modello sul telefono, immagini, aiuto online")} onPress={() => router.push("/settings/assistant")} />
        <Row icon="document-text-outline" title={tr("Documents", "Documenti")} sub={tr("Your files and what state each is in", "I tuoi file e il loro stato")} onPress={() => router.push("/documents")} />
        <Row icon="link-outline" title={tr("Connections", "Collegamenti")} sub={tr("Telegram, calendar, phone access", "Telegram, calendario, accesso al telefono")} onPress={() => router.push("/settings/connections")} />
        <Row icon="notifications-outline" title={tr("Reminders and nudges", "Promemoria e avvisi")} onPress={() => router.push("/settings/nudges")} />
        <Row icon="school-outline" title={tr("Study", "Studio")} onPress={() => router.push("/study/settings")} />
        <Row icon="lock-closed-outline" title={tr("Privacy and backup", "Privacy e backup")} onPress={() => router.push("/settings/privacy")} />
        <Row icon="options-outline" title={tr("Advanced", "Avanzate")} sub={tr("Speed, memory, own bot, updates", "Velocità, memoria, bot personale, aggiornamenti")} onPress={() => router.push("/settings/advanced")} />
        <SectionTitle>{tr("About", "Informazioni")}</SectionTitle>
        <Text style={kit.muted}>
          {tr("Beginora is a planning aid, not medical care. It does not diagnose or treat anything and does not replace professional support.", "Beginora aiuta a pianificare, non è assistenza medica. Non diagnostica né cura e non sostituisce un professionista.")}
        </Text>
        <Text style={kit.muted}>{tr("Version", "Versione")} {Constants.expoConfig?.version}</Text>
      </ScrollView>
    </GlassScreen>
  );
}
