import { Alert, Linking } from "react-native";
import { tr } from "./tr";

export const ISSUES_URL = "https://github.com/Chiboy06/Beginora/issues";

// Opens a blank public report. The chat text is never put in it.
export function reportAnswer(): void {
  Alert.alert(tr("Report this answer?", "Segnalare questa risposta?"), tr("This opens a public page on GitHub. Describe the problem in your own words and leave out anything private; nothing from your chat is sent.", "Apre una pagina pubblica su GitHub. Descrivi il problema a parole tue senza dati privati; nulla della chat viene inviato."), [
    { text: tr("Cancel", "Annulla"), style: "cancel" },
    { text: tr("Open", "Apri"), onPress: () => void Linking.openURL(`${ISSUES_URL}/new?title=${encodeURIComponent("Bad AI answer")}`).catch(() => {}) },
  ]);
}
