// What stays, what can leave, and a copy of everything.

import { useEffect, useState } from "react";
import { Alert, ScrollView, Text } from "react-native";
import { useRouter } from "expo-router";
import { Button, Card, Row, SectionTitle, ToggleRow, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { getConfig, setConfig } from "../../lib/storage/database";
import { backupStudy, restoreStudy } from "../../lib/study/backup";
import { tr } from "../../lib/ui/tr";
import { spacing } from "../../lib/theme";

export default function PrivacyScreen() {
  const router = useRouter();
  const [ask, setAsk] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => { getConfig("confirm_destructive_actions").then((v) => setAsk(v !== "false")).catch(() => {}); }, []);

  const run = async (job: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setMessage(await job().catch((e: unknown) => (e instanceof Error ? e.message : String(e))));
    setBusy(false);
  };
  const changeAsk = (v: boolean) => {
    setAsk(v);
    setConfig("confirm_destructive_actions", String(v)).catch(() => setAsk(!v));
  };

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]}>
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.rowTitle}>{tr("Stays on this phone", "Resta su questo telefono")}</Text>
          <Text style={kit.body}>{tr("Tasks, journal, moods, notes, files and chats. No account.", "Attività, diario, umore, appunti, file e chat. Nessun account.")}</Text>
          <Text style={kit.rowTitle}>{tr("Leaves only when you use it", "Esce solo quando lo usi")}</Text>
          <Text style={kit.body}>{tr("Voice typing (your phone's speech service), the online helper, Telegram, email and a linked Google calendar.", "Dettatura (il servizio vocale del telefono), aiuto online, Telegram, email e un calendario Google collegato.")}</Text>
        </Card>
        <Card><ToggleRow title={tr("Ask before acting", "Chiedi prima di agire")} hint={tr("Before setting alarms, adding events or preparing messages.", "Prima di impostare sveglie, aggiungere eventi o preparare messaggi.")} value={ask} onChange={changeAsk} /></Card>
        <SectionTitle>{tr("Backup", "Backup")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.body}>{tr("One file with everything except downloaded models. It is not locked with a password, so keep it somewhere private.", "Un file con tutto, tranne i modelli scaricati. Non è protetto da password: tienilo in un posto privato.")}</Text>
          <Button label={busy ? tr("Working…", "In corso…") : tr("Save a backup", "Salva un backup")} kind="secondary" disabled={busy} onPress={() => void run(backupStudy)} />
          <Button
            label={tr("Restore from a backup", "Ripristina da un backup")}
            kind="quiet"
            disabled={busy}
            onPress={() => Alert.alert(tr("Restore a backup?", "Ripristinare un backup?"), tr("This replaces everything in Beginora on this phone. A copy of today's data is kept first. The app restarts.", "Sostituisce tutto in Beginora su questo telefono. Prima viene tenuta una copia dei dati di oggi. L'app si riavvia."), [
              { text: tr("Cancel", "Annulla"), style: "cancel" },
              { text: tr("Restore", "Ripristina"), style: "destructive", onPress: () => void run(restoreStudy) },
            ])}
          />
          {!!message && <Text style={kit.muted} accessibilityLiveRegion="polite">{message}</Text>}
        </Card>
        <Row icon="bookmark-outline" title={tr("What it remembers about me", "Cosa ricorda di me")} onPress={() => router.push("/memory")} />
        <Row icon="shield-checkmark-outline" title={tr("Privacy policy", "Informativa sulla privacy")} onPress={() => router.push("/settings/policy")} />
        <Row icon="code-slash-outline" title={tr("Open source licences", "Licenze open source")} onPress={() => router.push("/settings/licences")} />
      </ScrollView>
    </GlassScreen>
  );
}
