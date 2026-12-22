// How to use Beginora: a set-up checklist that ticks itself, then short answers.

import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Row, SectionTitle, kit } from "../components/Kit";
import { GlassScreen } from "../components/GlassSurface";
import { prefs } from "../lib/store/prefs";
import { GUIDE, seenDone, type GuideId } from "../lib/ui/guide";
import { tr } from "../lib/ui/tr";
import { colors, radii, spacing } from "../lib/theme";

type Icon = React.ComponentProps<typeof Ionicons>["name"];

const MANUAL: { id: string; icon: Icon; route: string; title: () => string; text: () => string }[] = [
  { id: "start", icon: "play-outline", route: "/quick", title: () => tr("Start something you keep putting off", "Inizia ciò che rimandi"), text: () => tr("Tap + and say it in your own words. Beginora gives you one small step. Tap Start 10 minutes. Still too big? Tap Make it smaller.", "Tocca + e dillo a parole tue. Beginora ti dà un piccolo passo. Tocca Inizia 10 minuti. È ancora troppo? Tocca Rendilo più piccolo.") },
  { id: "talk", icon: "mic-outline", route: "/talk", title: () => tr("Talk to it", "Parla con Beginora"), text: () => tr("In Talk, tap the orb and speak. Try: “Remind me to call mum at 6 pm”, or “Set an alarm for 7”. It asks before it does anything.", "In Parla, tocca la sfera e parla. Prova: “Ricordami di chiamare mamma alle 18”. Chiede sempre prima di agire.") },
  { id: "plan", icon: "calendar-outline", route: "/tasks", title: () => tr("Plan your week, month or year", "Pianifica settimana, mese o anno"), text: () => tr("Open Plan and choose Week, Month or Year. Goals and routines are there too.", "Apri Piano e scegli Settimana, Mese o Anno. Ci sono anche obiettivi e routine.") },
  { id: "study", icon: "school-outline", route: "/study/courses", title: () => tr("Learn from your lecture files", "Studia dai tuoi file"), text: () => tr("Open a course, tap Files and add a PDF, Word or PowerPoint. Wait until it says Ready. Then add the topics it found, and make flashcards or a quiz, or ask it questions.", "Apri un corso, tocca File e aggiungi un PDF, Word o PowerPoint. Aspetta che sia pronto. Poi aggiungi gli argomenti trovati e crea schede o quiz, o fai domande.") },
  { id: "timetable", icon: "time-outline", route: "/study/import", title: () => tr("Add your timetable", "Aggiungi il tuo orario"), text: () => tr("Type it, say it, or take a photo of it. Check each class before you save.", "Scrivilo, dillo o fotografalo. Controlla ogni lezione prima di salvare.") },
  { id: "journal", icon: "book-outline", route: "/journal/talk", title: () => tr("Keep a journal without typing", "Tieni un diario senza scrivere"), text: () => tr("Talk about your day. It is written down and given a face; you can change both.", "Racconta la giornata. Viene scritta e riceve una faccina; puoi cambiare entrambe.") },
  { id: "telegram", icon: "paper-plane-outline", route: "/settings/connections", title: () => tr("Connect Telegram or a calendar", "Collega Telegram o un calendario"), text: () => tr("Both are optional and live in Settings, Connections.", "Sono facoltativi e si trovano in Impostazioni, Collegamenti.") },
  { id: "backup", icon: "cloud-download-outline", route: "/settings/privacy", title: () => tr("Keep a copy of everything", "Tieni una copia di tutto"), text: () => tr("Save a backup before you change phones or reinstall. The file has no password, so keep it private.", "Salva un backup prima di cambiare telefono o reinstallare. Il file non ha password: tienilo privato.") },
  { id: "slow", icon: "speedometer-outline", route: "/settings/advanced", title: () => tr("If answers are slow", "Se le risposte sono lente"), text: () => tr("Run the speed test in Settings, Advanced. If it is still slow, choose a smaller model.", "Fai la prova di velocità in Impostazioni, Avanzate. Se è ancora lento, scegli un modello più piccolo.") },
];

const saveTicks = (ids: string[]) => { prefs.guideTicks = ids; };

export default function GuideScreen() {
  const router = useRouter();
  const [seen, setSeen] = useState<GuideId[]>([]);
  const [ticks, setTicks] = useState(prefs.guideTicks);
  const [open, setOpen] = useState<string | null>(null);
  useFocusEffect(useCallback(() => { void seenDone().then(setSeen).catch(() => {}); }, []));

  const isDone = (id: GuideId) => seen.includes(id) || ticks.includes(id);
  const count = GUIDE.filter((g) => isDone(g.id)).length;
  const toggle = (id: GuideId) => {
    const next = ticks.includes(id) ? ticks.filter((t) => t !== id) : [...ticks, id];
    saveTicks(next);
    setTicks(next);
  };

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]}>
        <SectionTitle>{tr("Set up", "Per iniziare")}</SectionTitle>
        <Text style={kit.body} accessibilityLiveRegion="polite">
          {count === GUIDE.length ? tr("All set. Nothing else is needed.", "Tutto pronto. Non serve altro.") : tr(`${count} of ${GUIDE.length} done. All of it is optional, in any order.`, `${count} di ${GUIDE.length} fatti. Tutto è facoltativo, in qualsiasi ordine.`)}
        </Text>
        <View style={styles.track}><View style={[styles.fill, { width: `${(count / GUIDE.length) * 100}%` }]} /></View>
        {GUIDE.map((g) => {
          const done = isDone(g.id);
          return (
            <Row
              key={g.id}
              title={g.title()}
              sub={g.about()}
              onPress={() => router.push(g.route)}
              left={
                <TouchableOpacity
                  onPress={() => toggle(g.id)}
                  disabled={seen.includes(g.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: done, disabled: seen.includes(g.id) }}
                  accessibilityLabel={g.title()}
                  style={[kit.iconBtn, { marginLeft: -8 }]}
                >
                  <Ionicons name={done ? "checkmark-circle" : "ellipse-outline"} size={26} color={done ? colors.success : colors.accent} />
                </TouchableOpacity>
              }
            />
          );
        })}
        <Text style={kit.muted}>{tr("Steps tick themselves when they are done. Tap a circle to tick one yourself.", "I passi si spuntano da soli quando sono fatti. Tocca un cerchio per spuntarne uno tu.")}</Text>

        <SectionTitle>{tr("How to", "Come si fa")}</SectionTitle>
        {MANUAL.map((m) => (
          <View key={m.id} style={{ gap: spacing.xs }}>
            <Row
              icon={m.icon}
              title={m.title()}
              onPress={() => setOpen(open === m.id ? null : m.id)}
              right={<Ionicons name={open === m.id ? "chevron-up" : "chevron-down"} size={20} color={colors.textMuted} />}
            />
            {open === m.id && (
              <Card style={{ gap: spacing.sm }}>
                <Text style={kit.body}>{m.text()}</Text>
                <Button label={tr("Take me there", "Portami lì")} kind="secondary" onPress={() => router.push(m.route as never)} />
              </Card>
            )}
          </View>
        ))}
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  track: { height: 8, borderRadius: radii.full, backgroundColor: colors.border, overflow: "hidden" },
  fill: { height: 8, borderRadius: radii.full, backgroundColor: colors.accent },
});
