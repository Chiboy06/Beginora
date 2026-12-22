// Phone access: each Android permission, what it is for, and one button.

import { useCallback, useEffect, useState } from "react";
import { Alert, AppState, Linking, Platform, ScrollView, Text } from "react-native";
import { useFocusEffect } from "expo-router";
import type { Ionicons } from "@expo/vector-icons";
import { Row, kit } from "../components/Kit";
import { GlassScreen } from "../components/GlassSurface";
import { readConnectorPermissionStates, requestConnectorPermission } from "../lib/connectors/permission-service";
import { hasUsageAccess, openUsageAccessSettings } from "../lib/native/usage-access";
import { allowOnTimeReminders, onTimeRemindersAllowed } from "../lib/native/reminders";
import { tr } from "../lib/ui/tr";
import { colors, spacing } from "../lib/theme";

type Icon = React.ComponentProps<typeof Ionicons>["name"];

const ASKS: { id: string; icon: Icon; title: () => string; about: () => string }[] = [
  { id: "android-voice-input", icon: "mic-outline", title: () => tr("Microphone", "Microfono"), about: () => tr("To talk instead of typing.", "Per parlare invece di scrivere.") },
  { id: "local-reminders", icon: "notifications-outline", title: () => tr("Notifications", "Notifiche"), about: () => tr("For the reminders you set.", "Per i promemoria che imposti.") },
  { id: "device-calendar", icon: "calendar-outline", title: () => tr("Calendar", "Calendario"), about: () => tr("Shows your events, and adds classes if you link one.", "Mostra i tuoi eventi e aggiunge le lezioni se ne colleghi uno.") },
  { id: "device-contacts", icon: "people-outline", title: () => tr("Contacts", "Contatti"), about: () => tr("Finds a number when you ask to call or text someone.", "Trova un numero quando chiedi di chiamare o scrivere.") },
];

export default function PhoneAccessScreen() {
  const [on, setOn] = useState<Record<string, boolean>>({});

  const refresh = useCallback(() => {
    void Promise.all([readConnectorPermissionStates().catch(() => ({}) as Record<string, string>), hasUsageAccess(), onTimeRemindersAllowed().catch(() => false)])
      .then(([s, usage, exact]) => setOn({ ...Object.fromEntries(ASKS.map((a) => [a.id, s[a.id] === "granted"])), usage, exact }));
  }, []);
  useFocusEffect(refresh);
  // Changes made in Android's own settings show as soon as the user comes back.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") refresh(); });
    return () => sub.remove();
  }, [refresh]);

  const allow = async (id: string) => {
    if ((await requestConnectorPermission(id).catch(() => null)) === "denied") {
      Alert.alert(tr("Turn it on in Android's settings", "Attivalo nelle impostazioni di Android"), tr("Android won't ask again here. Tap Permissions there and allow it.", "Android non lo chiederà più qui. Tocca Autorizzazioni e consentilo."), [
        { text: tr("Not now", "Non ora"), style: "cancel" },
        { text: tr("Open settings", "Apri impostazioni"), onPress: () => void Linking.openSettings() },
      ]);
    }
    refresh();
  };

  const row = (id: string, icon: Icon, title: string, about: string, ask: () => void) => (
    <Row
      key={id}
      icon={icon}
      title={title}
      sub={about}
      onPress={on[id] ? undefined : ask}
      label={`${title}. ${about} ${tr("Tap to allow.", "Tocca per consentire.")}`}
      right={<Text style={[kit.link, on[id] && { color: colors.success }]}>{on[id] ? tr("On", "Attivo") : tr("Allow", "Consenti")}</Text>}
    />
  );

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]}>
        <Text style={kit.body}>{tr("All optional. Beginora works with every one of these off.", "Tutto facoltativo. Beginora funziona anche con tutto spento.")}</Text>
        {ASKS.map((a) => row(a.id, a.icon, a.title(), a.about(), () => void allow(a.id)))}
        {Platform.OS === "android" && (
          <>
            {row("exact", "alarm-outline", tr("On-time reminders", "Promemoria puntuali"), tr("Without it, Android may ring late to save battery.", "Senza, Android può suonare in ritardo per risparmiare batteria."), () => void allowOnTimeReminders().then(refresh, refresh))}
            {row("usage", "phone-portrait-outline", tr("Phone use", "Uso del telefono"), tr("App names and times only, kept on this phone.", "Solo nomi e orari delle app, restano sul telefono."), () => void openUsageAccessSettings().catch(() => {}))}
            <Row icon="battery-half-outline" title={tr("Run in the background", "Esegui in background")} sub={tr("If reminders come late, allow Beginora in the battery list.", "Se i promemoria tardano, consenti Beginora nell'elenco batteria.")} onPress={() => void Linking.sendIntent("android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS").catch(() => Linking.openSettings())} />
          </>
        )}
        <Text style={kit.muted}>{tr("Beginora never sends a message, email or call by itself. It opens your app and you press send.", "Beginora non invia mai messaggi, email o chiamate da sola. Apre la tua app e sei tu a inviare.")}</Text>
      </ScrollView>
    </GlassScreen>
  );
}
