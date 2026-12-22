// Study settings: how reviews are spaced, the default session checklist, the
// study alerts and the phone/Google calendar link.

import { useState } from "react";
import { Alert, ScrollView, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { Button, Card, Chip, Row, SectionTitle, ToggleRow, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { prefs } from "../../lib/store/prefs";
import { askForStudyAlerts, refreshStudyAlerts } from "../../lib/study/alerts";
import { deviceTimeZone } from "../../lib/study/recurrence";
import { createLocalCalendar, startCalendarSync, stopCalendarSync, syncCalendar, writableCalendars, type CalendarChoice } from "../../lib/study/calendar-sync";
import { tr } from "../../lib/ui/tr";
import { colors, spacing } from "../../lib/theme";

const synced = (n: number) => `${tr("Events added or updated", "Eventi aggiunti o aggiornati")}: ${n}`;

export default function StudySettingsScreen() {
  const [mode, setMode] = useState(prefs.studyReviewMode);
  const [checklist, setChecklist] = useState(prefs.studyChecklist.join("\n"));
  const [alerts, setAlerts] = useState<string>("");
  const router = useRouter();
  const [calId, setCalId] = useState(prefs.studyCalendarId);
  const [cals, setCals] = useState<CalendarChoice[] | null>(null);
  const [calAlarms, setCalAlarms] = useState(prefs.studyCalendarAlarms);
  const [calMsg, setCalMsg] = useState("");

  const listCalendars = async () => {
    const list = await writableCalendars();
    if (!list) return setCalMsg(tr("Calendar access is off for Beginora. Allow it in the phone's settings.", "Il calendario non è accessibile. Consentilo nelle impostazioni del telefono."));
    setCals(list);
    if (!list.length) setCalMsg(tr("No calendar on this phone accepts new events.", "Nessun calendario su questo telefono accetta nuovi eventi."));
  };

  const choose = async (id: string) => {
    if (calId && calId !== id) await stopCalendarSync();
    setCalId(id);
    setCals(null);
    setCalMsg(synced(await startCalendarSync(id)));
  };

  const local = async () => {
    try {
      await choose(await createLocalCalendar());
    } catch (e) {
      setCalMsg(e instanceof Error ? e.message : String(e));
    }
  };

  const stop = () =>
    Alert.alert(tr("Stop calendar link?", "Scollegare il calendario?"), tr("Classes and exams Beginora added to your calendar are removed. Your own events are not touched.", "Le lezioni e gli esami aggiunti da Beginora vengono rimossi. I tuoi eventi restano."), [
      { text: tr("Cancel", "Annulla"), style: "cancel" },
      { text: tr("Stop", "Scollega"), style: "destructive", onPress: () => void stopCalendarSync().then(() => (setCalId(null), setCalMsg(tr("Calendar link stopped.", "Calendario scollegato.")))) },
    ]);

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <SectionTitle>{tr("Spaced review", "Ripasso distanziato")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <View style={kit.chips}>
            <Chip label={tr("Fixed", "Fisso")} selected={mode === "fixed"} onPress={() => ((prefs.studyReviewMode = "fixed"), setMode("fixed"))} />
            <Chip label={tr("Adaptive", "Adattivo")} selected={mode === "adaptive"} onPress={() => ((prefs.studyReviewMode = "adaptive"), setMode("adaptive"))} />
          </View>
          <Text style={kit.muted}>
            {mode === "fixed"
              ? tr("Mistakes and cards come back after 1, 3, 7, 14 and 30 days. A miss starts again.", "Errori e schede tornano dopo 1, 3, 7, 14 e 30 giorni. Se sbagli si ricomincia.")
              : tr("Easy ones come back less often, hard ones sooner.", "Quelle facili tornano meno spesso, quelle difficili prima.")}
          </Text>
        </Card>

        <Row icon="sunny-outline" title={tr("Day types", "Tipi di giornata")} onPress={() => router.push("/study/day-types")} />

        <SectionTitle>{tr("Session checklist", "Elenco della sessione")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <TextInput value={checklist} onChangeText={setChecklist} style={[kit.input, { minHeight: 70, textAlignVertical: "top" }]} multiline accessibilityLabel={tr("Default checklist, one step per line", "Elenco predefinito, un passo per riga")} />
          <Button label={tr("Save checklist", "Salva elenco")} kind="secondary" onPress={() => (prefs.studyChecklist = checklist.split("\n").map((s) => s.trim()).filter(Boolean))} />
          <Text style={kit.muted}>{tr("New study blocks start with these steps.", "I nuovi blocchi di studio iniziano con questi passi.")}</Text>
        </Card>

        <SectionTitle>{tr("Alerts", "Avvisi")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.muted}>{tr("Set for the next 14 days and topped up when you open Study. Time zone:", "Impostati per i prossimi 14 giorni e aggiornati quando apri Studio. Fuso orario:")} {deviceTimeZone()}.</Text>
          <Button
            label={tr("Refresh alerts now", "Aggiorna gli avvisi")}
            kind="secondary"
            onPress={() =>
              void (async () => {
                if (!(await askForStudyAlerts())) return setAlerts(tr("Notifications are off for Beginora.", "Le notifiche di Beginora sono disattivate."));
                setAlerts(`${tr("Alerts set", "Avvisi impostati")}: ${await refreshStudyAlerts()}`);
              })()
            }
          />
          {alerts ? <Text style={{ color: colors.textSecondary }}>{alerts}</Text> : null}
        </Card>

        <SectionTitle>{tr("Phone and Google calendar", "Calendario del telefono e Google")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.muted}>
            {tr("Your classes and exams go into a calendar on this phone. Pick your Google one and the phone sends them to Google when online. Your own events show as busy time.", "Lezioni ed esami vanno in un calendario su questo telefono. Scegli quello Google e il telefono li invia a Google quando è online. I tuoi eventi appaiono come tempo occupato.")}
          </Text>
          {calId ? (
            <>
              <ToggleRow title={tr("Calendar alarms on classes", "Avvisi del calendario per le lezioni")} hint={tr("Beginora's own alerts ring anyway.", "Gli avvisi di Beginora suonano comunque.")} value={calAlarms} onChange={(v) => { prefs.studyCalendarAlarms = v; setCalAlarms(v); void syncCalendar(); }} />
              <Button label={tr("Sync now", "Sincronizza ora")} kind="secondary" onPress={() => void syncCalendar().then((n) => setCalMsg(synced(n)))} />
              <Button label={tr("Use another calendar", "Usa un altro calendario")} kind="quiet" onPress={() => void listCalendars()} />
              <Button label={tr("Stop calendar link", "Scollega il calendario")} kind="danger" onPress={stop} />
            </>
          ) : (
            <Button label={tr("Link a calendar", "Collega un calendario")} kind="secondary" icon="calendar-outline" onPress={() => void listCalendars()} />
          )}
          {cals && (
            <View style={kit.chips}>
              {cals.map((c) => (
                <Chip key={c.id} label={`${c.title}${c.google ? " · Google" : ""}${c.account && c.account !== c.title ? ` (${c.account})` : ""}`} selected={c.id === calId} onPress={() => void choose(c.id)} />
              ))}
              <Chip label={tr("New calendar on this phone only", "Nuovo calendario solo su questo telefono")} onPress={() => void local()} />
            </View>
          )}
          <Button label={tr("Import events from my calendar", "Importa eventi dal mio calendario")} kind="quiet" icon="download-outline" onPress={() => router.push("/study/calendar-import")} />
          {calMsg ? <Text style={{ color: colors.textSecondary }}>{calMsg}</Text> : null}
        </Card>

      </ScrollView>
    </GlassScreen>
  );
}
