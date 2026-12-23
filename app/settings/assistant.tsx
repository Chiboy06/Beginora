// The assistant: one of three sizes on the phone, reading pictures, online help.

import { useCallback, useEffect, useState } from "react";
import { Alert, ScrollView, Text } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Button, Card, Row, SectionTitle, kit } from "../../components/Kit";
import { ProgressBar } from "../../components/FileList";
import { GlassScreen } from "../../components/GlassSurface";
import { deleteVisionModel, downloadVisionModel, hasVisionModel, VISION_MODEL } from "../../lib/llm/vision-engine";
import { getCatalogModel } from "../../lib/models/catalog";
import { fitLabel, formatBytes, ramFit } from "../../lib/models/format";
import { prefs } from "../../lib/store/prefs";
import { useModelStore } from "../../lib/store/model-store";
import { tr } from "../../lib/ui/tr";
import { colors, spacing } from "../../lib/theme";

const SIZES = [
  { id: "qwen3-0.6b-q4", name: () => tr("Light", "Leggero"), about: () => tr("Quick on any phone. Can be wrong on facts.", "Veloce su ogni telefono. Può sbagliare i fatti.") },
  { id: "qwen3-1.7b-q4", name: () => tr("Balanced", "Bilanciato"), about: () => tr("Better answers. For 6 GB of memory or more.", "Risposte migliori. Da 6 GB di memoria in su.") },
  { id: "qwen3-4b-instruct-2507", name: () => tr("Strong", "Potente"), about: () => tr("Best for studying. For 8 GB of memory or more.", "Il migliore per studiare. Da 8 GB di memoria in su.") },
];

export default function AssistantScreen() {
  const router = useRouter();
  const { installed, progress, caps, freeBytes, error, busy, refresh, downloadFromCatalog, activate, cancel, resume, clearError } = useModelStore();
  const [pictures, setPictures] = useState<boolean | null>(null);
  const [part, setPart] = useState<number | null>(null);
  const [online, setOnline] = useState(prefs.onlineMode);

  useEffect(() => { void refresh(); void hasVisionModel().then(setPictures); }, [refresh]);
  useFocusEffect(useCallback(() => setOnline(prefs.onlineMode), []));

  const getPictures = async () => {
    setPart(0);
    const r = await downloadVisionModel(setPart).catch((e: unknown) => ({ ok: false, error: String(e) }));
    setPart(null);
    if (!r.ok) Alert.alert(tr("The download stopped", "Il download si è fermato"), tr("Tap download again to carry on from here.", "Tocca di nuovo per continuare da qui."));
    setPictures(await hasVisionModel());
  };
  const chat = installed.filter((m) => m.role === "primary");
  const others = chat.filter((m) => m.state === "ready" && !SIZES.some((s) => getCatalogModel(s.id)!.hfRepo === m.hfRepo));
  // The largest size that runs with room to spare; the lightest when none does.
  const ram = caps?.totalRamMb ?? null;
  const bestId = ram === null ? null : [...SIZES].reverse().find((s) => ramFit(getCatalogModel(s.id)!.minRamMb, ram) === "ok")?.id ?? SIZES[0].id;
  const pictureBytes = VISION_MODEL.model.bytes + VISION_MODEL.mmproj.bytes;

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]}>
        <Text style={kit.body}>{tr("It runs on this phone and works offline. Pick one size; you can change it later.", "Funziona su questo telefono, anche offline. Scegli una misura; puoi cambiarla dopo.")}</Text>
        {error && <Card style={{ gap: spacing.sm }}><Text style={kit.body} accessibilityLiveRegion="polite">{error}</Text><Button label={tr("OK", "OK")} kind="quiet" onPress={clearError} /></Card>}
        {!chat.some((m) => m.isActive) && (
          <Card><Text style={kit.body}>{tr("No chat model is in use. Questions, cards and answers need one: choose one here.", "Nessun modello di chat in uso. Domande, schede e risposte ne richiedono uno: scegline uno qui.")}</Text></Card>
        )}
        {others.map((m) => (
          <Card key={m.id} style={[{ gap: spacing.sm }, m.isActive && { borderWidth: 2, borderColor: colors.accent }]}>
            <Text style={kit.rowTitle}>{m.displayName} · {formatBytes(m.sizeBytes)}</Text>
            <Text style={kit.muted}>{tr("Added by you.", "Aggiunto da te.")}</Text>
            {m.isActive ? <Text style={[kit.rowTitle, { color: colors.success }]}>{tr("In use", "In uso")}</Text>
              : <Button label={tr("Use this one", "Usa questo")} kind="secondary" disabled={busy} onPress={() => void activate(m.id)} />}
          </Card>
        ))}
        {SIZES.map((s) => {
          const model = getCatalogModel(s.id)!;
          const mine = installed.find((m) => m.hfRepo === model.hfRepo);
          const p = mine && progress[mine.id];
          const loading = p?.status === "downloading";
          const fit = fitLabel(model.minRamMb, caps?.totalRamMb ?? null, model.sizeBytesApprox, freeBytes);
          return (
            <Card key={s.id} style={[{ gap: spacing.sm }, mine?.isActive && { borderWidth: 2, borderColor: colors.accent }]}>
              <Text style={kit.rowTitle}>{s.name()} · {formatBytes(model.sizeBytesApprox)}</Text>
              <Text style={kit.muted}>{s.about()}{fit.level === "insufficient" ? ` ${tr("Too big for this phone.", "Troppo grande per questo telefono.")}` : ""}</Text>
              {s.id === bestId && <Text style={[kit.fieldLabel, { color: colors.success }]}>{tr("Best for this phone", "Il migliore per questo telefono")}</Text>}
              {loading && p && <ProgressBar value={p.bytesTotal ? p.bytesWritten / p.bytesTotal : 0} label={tr("Downloading", "Download in corso")} />}
              {loading && p && <Text style={kit.muted}>{formatBytes(p.bytesWritten)} / {formatBytes(p.bytesTotal)}</Text>}
              {!mine ? <Button label={tr("Download", "Scarica")} kind="secondary" onPress={() => void downloadFromCatalog(model)} />
                : loading ? <Button label={tr("Stop", "Ferma")} kind="quiet" onPress={() => void cancel(mine.id)} />
                : mine.state !== "ready" ? <Button label={tr("Carry on downloading", "Continua il download")} kind="secondary" onPress={() => void resume(mine.id)} />
                : mine.isActive ? <Text style={[kit.rowTitle, { color: colors.success }]}>{tr("In use", "In uso")}</Text>
                : <Button label={tr("Use this one", "Usa questo")} kind="secondary" disabled={busy} onPress={() => void activate(mine.id)} />}
            </Card>
          );
        })}
        <SectionTitle>{tr("Pictures", "Immagini")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.body}>{tr("Printed text in photos is read on the phone without any download. To also describe diagrams, add this model. It only reads pictures: it cannot chat or write questions.", "Il testo stampato nelle foto si legge sul telefono senza scaricare nulla. Per descrivere anche i diagrammi, aggiungi questo modello. Legge solo immagini: non può chattare né scrivere domande.")}</Text>
          {part !== null ? <ProgressBar value={part} label={tr("Downloading", "Download in corso")} />
            : pictures ? <Button label={tr("Delete the picture model", "Elimina il modello per immagini")} kind="danger" onPress={() => void deleteVisionModel().then(() => setPictures(false))} />
            : <Button label={`${tr("Download", "Scarica")} (${formatBytes(pictureBytes)})`} kind="secondary" disabled={pictures === null} onPress={() => void getPictures()} />}
        </Card>
        <Row icon="cloud-outline" title={tr("Online helper", "Aiuto online")} sub={online === "off" ? tr("Off. Nothing leaves the phone.", "Spento. Nulla esce dal telefono.") : online === "always" ? tr("On for every question", "Attivo per ogni domanda") : tr("Only when the phone can't answer", "Solo quando il telefono non può rispondere")} onPress={() => router.push("/online-ai")} />
        <Row icon="albums-outline" title={tr("More models", "Altri modelli")} sub={tr("Find one that fits on Hugging Face, document search, your own file", "Trovane uno adatto su Hugging Face, ricerca nei documenti, un tuo file")} onPress={() => router.push("/models")} />
      </ScrollView>
    </GlassScreen>
  );
}
