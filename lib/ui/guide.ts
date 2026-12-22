// The set-up checklist: what each step is, where it is done, and whether it is
// done already. The user can also tick a step by hand, or untick that.

import { readConnectorPermissionStates } from "../connectors/permission-service";
import { getDocuments, getFinished, getJournalEntries, getTasks } from "../storage/database";
import { prefs } from "../store/prefs";
import { aiReady } from "../study/ai";
import { tr } from "./tr";

export const GUIDE = [
  { id: "voice", route: "/connectors", title: () => tr("Allow the microphone", "Consenti il microfono"), about: () => tr("Then you can talk instead of typing.", "Così puoi parlare invece di scrivere.") },
  { id: "alerts", route: "/connectors", title: () => tr("Allow notifications", "Consenti le notifiche"), about: () => tr("Reminders can't ring without this.", "Senza, i promemoria non suonano.") },
  { id: "model", route: "/settings/assistant", title: () => tr("Add an assistant model", "Aggiungi un modello"), about: () => tr("One download, best on Wi-Fi. Then it works offline.", "Un solo download, meglio in Wi-Fi. Poi funziona offline.") },
  { id: "task", route: "/quick", title: () => tr("Add your first task", "Aggiungi la prima attività"), about: () => tr("Say it your way. You get one small step back.", "Dillo a modo tuo. Ricevi un piccolo passo.") },
  { id: "finish", route: "/", title: () => tr("Finish one small step", "Finisci un piccolo passo"), about: () => tr("Tap Start 10 minutes on Today.", "Tocca Inizia 10 minuti in Oggi.") },
  { id: "file", route: "/study/courses", title: () => tr("Add a course and a file", "Aggiungi un corso e un file"), about: () => tr("Open the course, then Files. Skip it if you don't study.", "Apri il corso, poi File. Salta se non studi.") },
  { id: "journal", route: "/journal/talk", title: () => tr("Say how your day was", "Racconta la tua giornata"), about: () => tr("Beginora writes it down for you.", "Beginora lo scrive per te.") },
] as const;

export type GuideId = (typeof GUIDE)[number]["id"];

// What Beginora can see is done. A check that fails counts as not done yet.
export async function seenDone(): Promise<GuideId[]> {
  const access = readConnectorPermissionStates();
  const checks: Record<GuideId, Promise<boolean>> = {
    voice: access.then((s) => s["android-voice-input"] === "granted"),
    alerts: access.then((s) => s["local-reminders"] === "granted"),
    model: aiReady(),
    task: getTasks().then((t) => t.length > 0),
    finish: getFinished().then((f) => f.length > 0),
    file: getDocuments().then((d) => d.some((x) => x.courseId)),
    journal: getJournalEntries().then((j) => j.length > 0),
  };
  const done = await Promise.all(GUIDE.map((g) => checks[g.id].catch(() => false)));
  return GUIDE.filter((_, i) => done[i]).map((g) => g.id);
}

export async function guideDone(): Promise<GuideId[]> {
  const seen = await seenDone();
  return GUIDE.map((g) => g.id).filter((id) => seen.includes(id) || prefs.guideTicks.includes(id));
}
