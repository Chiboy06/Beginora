// When Beginora may speak up, and when it stays quiet.

import { useEffect, useState } from "react";
import { Alert, AppState, Platform, ScrollView, Text, View } from "react-native";
import { Card, Chip, ToggleRow, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { setCheckInsScheduled } from "../../lib/focus/background-check-ins";
import { hasUsageAccess, openUsageAccessSettings } from "../../lib/native/usage-access";
import { prefs } from "../../lib/store/prefs";
import { askNotifications } from "../../lib/ui/ask-notifications";
import { tr } from "../../lib/ui/tr";
import { spacing } from "../../lib/theme";

const hour = (h: number) => `${String(h).padStart(2, "0")}:00`;

export default function NudgesScreen() {
  const [checkIns, setCheckIns] = useState(prefs.checkInsEnabled);
  const [usage, setUsage] = useState(prefs.usageSignalsEnabled);
  const [granted, setGranted] = useState(true);
  const [quiet, setQuiet] = useState(prefs.quietHours);
  const [hide, setHide] = useState(prefs.hideReminderText);
  const [celebrate, setCelebrate] = useState(prefs.celebrate);
  const [rest, setRest] = useState(prefs.offerRest);

  // Usage access is given in Android's own settings, so look again on return.
  useEffect(() => {
    const check = () => void hasUsageAccess().then(setGranted);
    check();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") check(); });
    return () => sub.remove();
  }, []);

  const changeCheckIns = async (on: boolean) => {
    try {
      if (on && !(await askNotifications())) return;
      await setCheckInsScheduled(on);
      prefs.checkInsEnabled = on;
      setCheckIns(on);
    } catch {
      Alert.alert(tr("That didn't change", "Non è cambiato"), tr("Please try again.", "Riprova."));
    }
  };
  const saveUsage = (on: boolean) => { prefs.usageSignalsEnabled = on; setUsage(on); };
  const changeUsage = (on: boolean) => {
    saveUsage(on);
    if (!on || granted) return;
    Alert.alert(
      tr("Allow usage access?", "Consentire l'accesso all'utilizzo?"),
      tr("Beginora reads which apps were open and when, never what is in them. It is used for check-ins and for What I noticed, and stays on this phone.", "Beginora legge quali app erano aperte e quando, mai il contenuto. Serve per gli avvisi e per Cosa ho notato, e resta su questo telefono."),
      [
        { text: tr("Not now", "Non ora"), style: "cancel", onPress: () => saveUsage(false) },
        { text: tr("Open settings", "Apri impostazioni"), onPress: () => void openUsageAccessSettings().catch(() => saveUsage(false)) },
      ],
    );
  };
  const changeQuiet = (next: typeof quiet) => { prefs.quietHours = next; setQuiet(next); };

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]}>
        <Card>
          <ToggleRow title={tr("Gentle check-ins", "Avvisi gentili")} hint={tr("At most one calm note a day for a task that seems stuck.", "Al massimo una nota al giorno per un'attività ferma.")} value={checkIns} onChange={(v) => void changeCheckIns(v)} />
          {Platform.OS === "android" && <ToggleRow title={tr("Notice phone use", "Nota l'uso del telefono")} hint={usage && !granted ? tr("Waiting: allow Beginora in Android's usage access list.", "In attesa: consenti Beginora nell'elenco di accesso all'utilizzo.") : tr("Spots long scrolling while a task waits. Stays on this phone.", "Nota lo scorrimento lungo mentre un'attività aspetta. Resta sul telefono.")} value={usage} onChange={changeUsage} />}
          <ToggleRow title={tr("My quiet hours", "Le mie ore di silenzio")} hint={tr("No check-ins then. Reminders you set still ring. Off means 22:00 to 08:00.", "Niente avvisi. I promemoria che imposti suonano comunque. Spento vale 22:00-08:00.")} value={quiet.enabled} onChange={(enabled) => changeQuiet({ ...quiet, enabled })} />
          {quiet.enabled && (
            <View style={{ gap: spacing.sm }}>
              <Text style={kit.muted}>{tr("From", "Dalle")}</Text>
              <View style={kit.chips}>{[20, 21, 22, 23].map((h) => <Chip key={h} label={hour(h)} selected={quiet.start === h} onPress={() => changeQuiet({ ...quiet, start: h })} />)}</View>
              <Text style={kit.muted}>{tr("Until", "Alle")}</Text>
              <View style={kit.chips}>{[6, 7, 8, 9].map((h) => <Chip key={h} label={hour(h)} selected={quiet.end === h} onPress={() => changeQuiet({ ...quiet, end: h })} />)}</View>
            </View>
          )}
        </Card>
        <Card>
          <ToggleRow title={tr("Show a stone when I finish", "Mostra un sasso quando finisco")} value={celebrate} onChange={(v) => { prefs.celebrate = v; setCelebrate(v); }} />
          <ToggleRow title={tr("Offer a 30-second rest", "Proponi 30 secondi di pausa")} value={rest} onChange={(v) => { prefs.offerRest = v; setRest(v); }} />
          <ToggleRow title={tr("Hide text on the lock screen", "Nascondi il testo sul blocco schermo")} hint={tr("Shows \"You have a reminder\" only. For reminders set from now on.", "Mostra solo \"Hai un promemoria\". Per i promemoria impostati da ora.")} value={hide} onChange={(v) => { prefs.hideReminderText = v; setHide(v); }} />
        </Card>
      </ScrollView>
    </GlassScreen>
  );
}
