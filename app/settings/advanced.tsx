// For people who want to tune things. Nothing here is needed to use Beginora.

import { useCallback, useEffect, useState } from "react";
import { Alert, Platform, ScrollView, Text, TextInput, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { useRouter } from "expo-router";
import { Button, Card, Chip, Row, SectionTitle, ToggleRow, kit } from "../../components/Kit";
import { fileSize } from "../../components/FileList";
import { GlassScreen } from "../../components/GlassSurface";
import { DEFAULT_PERF, getPerfSettings, setPerfSettings, type PerfSettings } from "../../lib/llm/perf-config";
import { runSpeedTest } from "../../lib/llm/speed-test";
import { startBeginoraService, stopBeginoraService } from "../../lib/native/vesta-service";
import { importKnowledgeFile, listKnowledgeFiles, removeKnowledgeFile } from "../../lib/orchestrator/knowledge-manager";
import type { KnowledgeFile } from "../../lib/storage/database";
import { useChatStore } from "../../lib/store/chat-store";
import { useModelStore } from "../../lib/store/model-store";
import { prefs } from "../../lib/store/prefs";
import { startTelegramBot, stopTelegramBot } from "../../lib/telegram/telegram-runner";
import { findChatId, getTelegramConfig, saveTelegramConfig, sendTelegramMessage, type TelegramConfig } from "../../lib/telegram/telegram-service";
import { applyDownloadedAppUpdate, checkForAppUpdate } from "../../lib/updates/update-service";
import { askNotifications } from "../../lib/ui/ask-notifications";
import { tr } from "../../lib/ui/tr";
import { colors, spacing } from "../../lib/theme";

const NO_BOT: TelegramConfig = { botToken: "", chatId: "", enabled: false };
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Speed() {
  const loaded = useChatStore((s) => s.modelLoaded);
  const reload = useModelStore((s) => s.reloadActive);
  const [perf, setPerf] = useState<PerfSettings>(DEFAULT_PERF);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [background, setBackground] = useState(prefs.keepModelInBackground);
  useEffect(() => { void getPerfSettings().then(setPerf); }, []);

  const change = async (next: PerfSettings) => {
    const before = perf;
    setPerf(next);
    setBusy(true);
    setNote(tr("Reloading the model…", "Ricarico il modello…"));
    try {
      await setPerfSettings(next);
      await reload();
      setNote("");
    } catch (e) {
      setPerf(before);
      await setPerfSettings(before);
      await reload().catch(() => {});
      setNote(why(e));
    }
    setBusy(false);
  };
  const test = async () => {
    setBusy(true);
    try {
      const r = await runSpeedTest(reload, (n) => setNote(tr(`Trying ${n} threads…`, `Provo ${n} thread…`)));
      setPerf({ ...perf, threads: r.chosen });
      setNote(`${r.results.map((x) => `${x.threads}: ${x.perSecond.toFixed(1)}`).join(" · ")} ${tr("words or so a second. Using", "parole circa al secondo. Uso")} ${r.chosen}.`);
    } catch (e) {
      setNote(why(e));
    }
    setBusy(false);
  };
  const changeBackground = async (on: boolean) => {
    setBusy(true);
    try {
      if (on && !(await askNotifications())) return;
      if (!on) await stopBeginoraService();
      else if (loaded) await startBeginoraService();
      prefs.keepModelInBackground = on;
      setBackground(on);
    } catch (e) {
      setNote(why(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ gap: spacing.sm }}>
      <Text style={kit.rowTitle}>{tr("Processor threads", "Thread del processore")}</Text>
      <View style={kit.chips}>{[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <Chip key={n} label={String(n)} selected={perf.threads === n} onPress={() => { if (!busy && n !== perf.threads) void change({ ...perf, threads: n }); }} />)}</View>
      <Button label={tr("Find the fastest for this phone", "Trova il più veloce per questo telefono")} kind="secondary" disabled={busy || !loaded} onPress={() => void test()} />
      <Text style={kit.muted} accessibilityLiveRegion="polite">{note || (loaded ? tr("Takes a minute or so. Keep Beginora open.", "Richiede circa un minuto. Tieni aperta Beginora.") : tr("Load a model first, in Assistant.", "Prima carica un modello, in Assistente."))}</Text>
      <ToggleRow title={tr("Save memory", "Risparmia memoria")} hint={tr("Halves what long chats need. A little slower.", "Dimezza la memoria delle chat lunghe. Un po' più lento.")} value={perf.kvQuant} disabled={busy} onChange={(kvQuant) => void change({ ...perf, kvQuant })} />
      <ToggleRow title={tr("Keep the model loaded", "Tieni il modello in memoria")} hint={tr("Faster, but other apps get less memory.", "Più veloce, ma le altre app hanno meno memoria.")} value={perf.useMlock} disabled={busy} onChange={(useMlock) => void change({ ...perf, useMlock })} />
      {Platform.OS === "android" && <ToggleRow title={tr("Keep working in the background", "Continua in background")} hint={tr("Shows a notification and uses more battery.", "Mostra una notifica e usa più batteria.")} value={background} disabled={busy} onChange={(v) => void changeBackground(v)} />}
    </Card>
  );
}

function OwnBot() {
  const [bot, setBot] = useState(NO_BOT);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [replies, setReplies] = useState(prefs.telegramTwoWay);
  useEffect(() => { getTelegramConfig().then((c) => { setBot(c); setSaved(true); }).catch(() => {}); }, []);

  const edit = (patch: Partial<TelegramConfig>) => { setBot((b) => ({ ...b, ...patch })); setSaved(false); };
  const run = async (job: () => Promise<string>) => {
    setBusy(true);
    setNote(await job().catch(why));
    setBusy(false);
  };
  const store = (next: TelegramConfig) => run(async () => {
    await saveTelegramConfig(next);
    // Replies restart so the bot uses what was just saved.
    stopTelegramBot();
    if (!next.botToken) { prefs.telegramTwoWay = false; setReplies(false); }
    if (prefs.telegramTwoWay) void startTelegramBot().catch(() => {});
    setBot(next);
    setSaved(true);
    return next.botToken ? tr("Saved in the phone's secure storage.", "Salvato nella memoria sicura del telefono.") : tr("Removed.", "Rimosso.");
  });
  const complete = saved && bot.enabled && !!bot.botToken && !!bot.chatId;
  const changeReplies = (on: boolean) => {
    if (on && !complete) return setNote(tr("Turn the bot on, fill in both fields and save first.", "Prima attiva il bot, compila i due campi e salva."));
    prefs.telegramTwoWay = on;
    setReplies(on);
    if (on) void startTelegramBot().catch(() => false).then((ok) => { if (!ok) setNote(tr("Replies did not start. Check the token and chat ID.", "Le risposte non sono partite. Controlla token e ID chat.")); });
    else stopTelegramBot();
  };

  return (
    <Card style={{ gap: spacing.sm }}>
      <Text style={kit.muted}>{tr("Only if you don't want the shared Beginora bot. Telegram can read bot chats; they are not end-to-end encrypted.", "Solo se non vuoi il bot condiviso di Beginora. Telegram può leggere le chat con i bot; non sono cifrate end-to-end.")}</Text>
      <ToggleRow title={tr("Use my own bot", "Usa il mio bot")} value={bot.enabled} onChange={(enabled) => edit({ enabled })} />
      <TextInput style={kit.input} value={bot.botToken} onChangeText={(botToken) => edit({ botToken })} placeholder={tr("Bot token", "Token del bot")} placeholderTextColor={colors.textPlaceholder} autoCapitalize="none" autoCorrect={false} secureTextEntry accessibilityLabel={tr("Bot token", "Token del bot")} />
      <TextInput style={kit.input} value={bot.chatId} onChangeText={(chatId) => edit({ chatId })} placeholder={tr("Chat ID", "ID chat")} placeholderTextColor={colors.textPlaceholder} keyboardType="numbers-and-punctuation" accessibilityLabel={tr("Chat ID", "ID chat")} />
      <Button label={tr("Find my chat ID", "Trova il mio ID chat")} kind="quiet" disabled={busy || !bot.botToken.trim()} onPress={() => void run(async () => {
        const r = await findChatId(bot.botToken);
        if (!r.ok) return r.error;
        edit({ chatId: r.chatId });
        return tr(`Found ${r.name || "your chat"}. Tap Save to keep it.`, `Trovato ${r.name || "la tua chat"}. Tocca Salva.`);
      })} />
      <Button label={tr("Save", "Salva")} kind="secondary" disabled={busy || saved} onPress={() => void store(bot)} />
      <Button label={tr("Send a test message", "Invia un messaggio di prova")} kind="quiet" disabled={busy || !complete} onPress={() => void run(async () => {
        const r = await sendTelegramMessage(tr("Beginora is connected.", "Beginora è collegata."));
        return r.ok ? tr("Sent. Check Telegram.", "Inviato. Controlla Telegram.") : r.error ?? tr("Not sent.", "Non inviato.");
      })} />
      <ToggleRow title={tr("Answer my Telegram messages", "Rispondi ai miei messaggi Telegram")} hint="/add, /next, /stuck, /done" value={replies} disabled={busy} onChange={changeReplies} />
      {!!bot.botToken && <Button label={tr("Remove my bot", "Rimuovi il mio bot")} kind="danger" disabled={busy} onPress={() => Alert.alert(tr("Remove your bot?", "Rimuovere il tuo bot?"), tr("The saved token is deleted from this phone.", "Il token salvato viene eliminato da questo telefono."), [{ text: tr("Cancel", "Annulla"), style: "cancel" }, { text: tr("Remove", "Rimuovi"), style: "destructive", onPress: () => void store(NO_BOT) }])} />}
      {!!note && <Text style={kit.muted} accessibilityLiveRegion="polite">{note}</Text>}
    </Card>
  );
}

function AboutMe() {
  const [files, setFiles] = useState<KnowledgeFile[]>([]);
  const load = useCallback(() => { listKnowledgeFiles().then(setFiles).catch(() => {}); }, []);
  useEffect(load, [load]);
  const add = async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: "text/*", copyToCacheDirectory: true });
      if (r.canceled) return;
      if (!/\.(md|txt)$/i.test(r.assets[0].name)) return Alert.alert(tr("Choose a .txt or .md file", "Scegli un file .txt o .md"));
      await importKnowledgeFile(r.assets[0].uri, r.assets[0].name);
      load();
    } catch (e) {
      Alert.alert(tr("The file was not added", "Il file non è stato aggiunto"), why(e));
    }
  };
  return (
    <Card style={{ gap: spacing.sm }}>
      <Text style={kit.muted}>{tr("A short text about you (routines, preferences) that Beginora keeps in mind in Talk.", "Un breve testo su di te (abitudini, preferenze) che Beginora tiene a mente in Parla.")}</Text>
      {files.map((f) => (
        <View key={f.id} style={{ flexDirection: "row", alignItems: "center" }}>
          <Text style={[kit.body, { flex: 1 }]} numberOfLines={1}>{f.filename} · {fileSize(f.fileSize)}</Text>
          <Button label={tr("Remove", "Rimuovi")} kind="danger" onPress={() => void removeKnowledgeFile(f.id).then(load)} />
        </View>
      ))}
      <Button label={tr("Add a text file", "Aggiungi un file di testo")} kind="secondary" onPress={() => void add()} />
    </Card>
  );
}

function AppUpdates() {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const check = async () => {
    setBusy(true);
    const r = await checkForAppUpdate();
    setNote(r.message);
    setBusy(false);
    if (r.status === "update_ready") {
      Alert.alert(tr("Update downloaded", "Aggiornamento scaricato"), tr("Restart to use it? Your data stays.", "Riavviare per usarlo? I tuoi dati restano."), [
        { text: tr("Later", "Più tardi"), style: "cancel" },
        { text: tr("Restart now", "Riavvia ora"), onPress: () => void applyDownloadedAppUpdate().catch((e) => setNote(why(e))) },
      ]);
    }
  };
  return (
    <Card style={{ gap: spacing.sm }}>
      <Button label={busy ? tr("Checking…", "Controllo…") : tr("Check for updates", "Cerca aggiornamenti")} kind="secondary" disabled={busy} onPress={() => void check()} />
      {!!note && <Text style={kit.muted} accessibilityLiveRegion="polite">{note}</Text>}
    </Card>
  );
}

export default function AdvancedScreen() {
  const router = useRouter();
  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <SectionTitle>{tr("Speed and memory", "Velocità e memoria")}</SectionTitle>
        <Speed />
        <SectionTitle>{tr("Notes about me", "Note su di me")}</SectionTitle>
        <AboutMe />
        <SectionTitle>{tr("My own Telegram bot", "Il mio bot Telegram")}</SectionTitle>
        <OwnBot />
        <SectionTitle>{tr("App updates", "Aggiornamenti")}</SectionTitle>
        <AppUpdates />
        <Row icon="pulse-outline" title={tr("Diagnostics", "Diagnostica")} onPress={() => router.push("/diagnostics")} />
      </ScrollView>
    </GlassScreen>
  );
}
