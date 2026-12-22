// The privacy policy, in the app and offline. docs/PRIVACY.md is the same text for the web.

import { Linking, ScrollView, Text } from "react-native";
import { Card, Row, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { ISSUES_URL } from "../../lib/ui/report";
import { tr } from "../../lib/ui/tr";
import { spacing } from "../../lib/theme";

const PARTS: [en: string, it: string, enText: string, itText: string][] = [
  ["The short version", "In breve", "Beginora has no account, no ads and no analytics of its own. What you write stays on your phone unless you use one of the features below.", "Beginora non ha account, pubblicità o statistiche proprie. Ciò che scrivi resta sul telefono, a meno che tu non usi una delle funzioni qui sotto."],
  ["On your phone", "Sul telefono", "Tasks, goals, journal, moods, notes, files, chats and what Beginora remembers are in the app's private storage. Android keeps other apps out, but Beginora does not add its own encryption. Uninstalling the app deletes them.", "Attività, obiettivi, diario, umore, appunti, file, chat e ricordi sono nella memoria privata dell'app. Android tiene fuori le altre app, ma Beginora non aggiunge una propria cifratura. Disinstallando l'app si eliminano."],
  ["Voice", "Voce", "Talking uses your phone's speech service. Depending on the phone, that service (often Google's) may send the sound to its servers. Beginora keeps only the words, never a recording.", "Quando parli si usa il servizio vocale del telefono. Secondo il telefono, il servizio (spesso di Google) può inviare l'audio ai propri server. Beginora tiene solo le parole, mai una registrazione."],
  ["Online helper", "Aiuto online", "Off until you add your own key. Then your question, and any file passages or memories needed to answer it, go to the provider you chose, under that provider's terms.", "Spento finché non aggiungi una tua chiave. Poi la domanda, e i brani o ricordi che servono per rispondere, vanno al fornitore che hai scelto, secondo i suoi termini."],
  ["Telegram", "Telegram", "If you connect it, the messages go through Telegram and, with the shared bot, a small Beginora server. That server keeps your messages until your phone collects them, 24 hours at most, with your Telegram chat number and first name until you disconnect.", "Se lo colleghi, i messaggi passano da Telegram e, con il bot condiviso, da un piccolo server di Beginora. Il server li tiene finché il telefono li ritira, al massimo 24 ore, con il numero della chat e il tuo nome finché non scolleghi."],
  ["Calendar, contacts, phone use", "Calendario, contatti, uso del telefono", "Read on the phone, only after you allow it. Classes written to a Google calendar are synced by Google. App names and times are never sent anywhere.", "Letti sul telefono, solo dopo il tuo permesso. Le lezioni scritte in un calendario Google vengono sincronizzate da Google. Nomi e orari delle app non vengono mai inviati."],
  ["Photos and downloads", "Foto e download", "Text in photos is read on the phone by Google ML Kit, which may send Google technical data about its own performance, not your photo. Downloading a model contacts Hugging Face.", "Il testo nelle foto è letto sul telefono da Google ML Kit, che può inviare a Google dati tecnici sul proprio funzionamento, non la foto. Scaricare un modello contatta Hugging Face."],
  ["Backups", "Backup", "A backup file is not password protected. Anyone who has it can read it.", "Il file di backup non ha password. Chi lo ha può leggerlo."],
  ["Your control", "Il tuo controllo", "Delete any item in the app, disconnect a service in Settings, or clear Beginora's data in Android's settings to remove everything.", "Elimina ciò che vuoi nell'app, scollega un servizio nelle Impostazioni, o cancella i dati di Beginora nelle impostazioni di Android per rimuovere tutto."],
  ["Not medical care", "Non è assistenza medica", "Beginora is a planning aid. It does not diagnose or treat anything, and its answers can be wrong.", "Beginora aiuta a organizzarsi. Non diagnostica né cura nulla, e le sue risposte possono essere sbagliate."],
];

export default function PolicyScreen() {
  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]}>
        {PARTS.map(([en, it, enText, itText]) => (
          <Card key={en} style={{ gap: spacing.xs }}>
            <Text style={kit.rowTitle} accessibilityRole="header">{tr(en, it)}</Text>
            <Text style={kit.body}>{tr(enText, itText)}</Text>
          </Card>
        ))}
        <Row icon="chatbox-outline" title={tr("Ask a privacy question", "Fai una domanda sulla privacy")} sub={tr("Opens a public page on GitHub.", "Apre una pagina pubblica su GitHub.")} onPress={() => void Linking.openURL(ISSUES_URL).catch(() => {})} />
        <Text style={kit.muted}>{tr("Last changed 22 December 2026", "Ultima modifica: 22 dicembre 2026")}</Text>
      </ScrollView>
    </GlassScreen>
  );
}
