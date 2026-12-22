// Every file in the app, from courses and from here: what state each is in,
// how much space they use, and removing them.

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, ScrollView, Text } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Button, SectionTitle, kit } from "../components/Kit";
import { GlassScreen } from "../components/GlassSurface";
import { FileRow, fileSize, pickAndAdd } from "../components/FileList";
import { listDocuments, reindexDocuments, staleDocuments } from "../lib/documents/document-manager";
import { useImports } from "../lib/documents/importer";
import { getCourses } from "../lib/study/db";
import { removeMaterial } from "../lib/study/materials";
import type { DocumentRecord } from "../lib/storage/database";
import { tr } from "../lib/ui/tr";
import { spacing } from "../lib/theme";

export default function DocumentsScreen() {
  const router = useRouter();
  const version = useImports((s) => s.version);
  const [docs, setDocs] = useState<DocumentRecord[] | null>(null);
  const [courses, setCourses] = useState(new Map<string, string>());
  const [stale, setStale] = useState(0);
  const [reindexing, setReindexing] = useState<string | null>(null);

  const load = useCallback(() => {
    void (async () => {
      setDocs(await listDocuments());
      setCourses(new Map((await getCourses()).map((c) => [c.id, c.code])));
      // Indexed by another search model. Files never indexed are done by themselves.
      setStale(await staleDocuments().then((d) => d.filter((x) => x.embedModel).length, () => 0));
    })().catch((e) => console.warn("Files not loaded:", e));
  }, []);
  useFocusEffect(load);
  useEffect(load, [load, version]);

  // The + sheet opens this screen with the file picker already up, once.
  const { add } = useLocalSearchParams<{ add?: string }>();
  const picked = useRef(false);
  useEffect(() => {
    if (!add || picked.current) return;
    picked.current = true;
    void pickAndAdd(null).then(load);
  }, [add, load]);

  const remove = (d: DocumentRecord) =>
    Alert.alert(tr(`Remove ${d.filename}?`, `Rimuovere ${d.filename}?`), tr("The copy in Beginora and its summary are deleted. Your original file stays.", "La copia in Beginora e il suo riassunto vengono eliminati. Il file originale resta."), [
      { text: tr("Cancel", "Annulla"), style: "cancel" },
      { text: tr("Remove", "Rimuovi"), style: "destructive", onPress: () => void removeMaterial(d).then(load) },
    ]);

  const reindex = async () => {
    setReindexing("");
    try {
      await reindexDocuments((done, total) => setReindexing(`${done} / ${total}`));
      load();
    } catch (e) {
      Alert.alert(tr("Search index", "Indice di ricerca"), e instanceof Error ? e.message : String(e));
    } finally {
      setReindexing(null);
    }
  };

  const used = (docs ?? []).reduce((n, d) => n + d.sizeBytes, 0);
  const ready = (docs ?? []).filter((d) => d.state === "ready").length;

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]}>
        <Button label={tr("Add a file", "Aggiungi un file")} icon="add" onPress={() => void pickAndAdd(null).then(load)} />
        <Text style={kit.muted}>{tr("PDF, Word, PowerPoint or text. Files stay on this phone.", "PDF, Word, PowerPoint o testo. I file restano su questo telefono.")}</Text>
        {!!docs?.length && <SectionTitle>{tr(`${ready} of ${docs.length} ready · ${fileSize(used)}`, `${ready} di ${docs.length} pronti · ${fileSize(used)}`)}</SectionTitle>}
        {docs?.length === 0 && <Text style={kit.body}>{tr("No files yet. Add one, then ask Beginora about it.", "Ancora nessun file. Aggiungine uno, poi chiedi a Beginora.")}</Text>}
        {(docs ?? []).map((d) => (
          <FileRow key={d.id} doc={d} note={d.courseId ? courses.get(d.courseId) : undefined} onOpen={() => router.push(`/study/reader?docId=${encodeURIComponent(d.id)}`)} onRemove={() => remove(d)} />
        ))}
        {(stale > 0 || reindexing !== null) && (
          <Button
            label={reindexing !== null ? tr(`Updating search ${reindexing}`, `Aggiorno la ricerca ${reindexing}`) : tr("Update search for the new search model", "Aggiorna la ricerca per il nuovo modello")}
            kind="secondary"
            onPress={() => void reindex()}
            disabled={reindexing !== null}
          />
        )}
      </ScrollView>
    </GlassScreen>
  );
}
