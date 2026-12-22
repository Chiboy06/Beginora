// What Beginora is connected to.

import { useCallback, useState } from "react";
import { ScrollView, Text } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Button, Hero, Row, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { prefs } from "../../lib/store/prefs";
import { tr } from "../../lib/ui/tr";
import { spacing } from "../../lib/theme";

export default function ConnectionsScreen() {
  const router = useRouter();
  const read = () => ({ telegram: prefs.telegramRelayLinked, calendar: !!prefs.studyCalendarId });
  const [on, setOn] = useState(read);
  useFocusEffect(useCallback(() => setOn(read()), []));
  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]}>
        <Hero>
          <Text style={kit.heroEyebrow}>Telegram</Text>
          <Text style={kit.heroTitle}>{on.telegram ? tr("Connected", "Collegato") : tr("Add tasks from a chat", "Aggiungi attività da una chat")}</Text>
          <Button label={on.telegram ? tr("Manage", "Gestisci") : tr("Connect", "Collega")} kind="sun" onPress={() => router.push("/telegram")} />
        </Hero>
        <Row icon="calendar-outline" title={tr("Phone and Google calendar", "Calendario del telefono e Google")} sub={on.calendar ? tr("Linked", "Collegato") : tr("Not linked", "Non collegato")} onPress={() => router.push("/study/settings")} />
        <Row icon="phone-portrait-outline" title={tr("Phone access", "Accesso al telefono")} sub={tr("Microphone, contacts, notifications and more", "Microfono, contatti, notifiche e altro")} onPress={() => router.push("/connectors")} />
      </ScrollView>
    </GlassScreen>
  );
}
