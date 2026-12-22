// Files with what is happening to each one right now: waiting, reading page by
// page, indexing, ready, paused or failed, with the one action that helps.

import { useEffect, useState } from "react";
import { Alert, AccessibilityInfo, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { Button, Card, kit } from "./Kit";
import { addDocument, continueImport, pauseImport, useImports } from "../lib/documents/importer";
import { classifyDocument } from "../lib/documents/parsers";
import { tr } from "../lib/ui/tr";
import type { DocumentRecord } from "../lib/storage/database";
import { colors, radii, spacing, typography } from "../lib/theme";

export function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Opens the file picker and adds what was chosen. Resolves true when a file
// was added; problems are explained here.
export async function pickAndAdd(courseId: string | null): Promise<boolean> {
  try {
    const r = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: true });
    if (r.canceled) return false;
    let added = false;
    for (const a of r.assets) {
      const name = a.name || "file";
      if (/\.ppt$/i.test(name)) {
        Alert.alert(name, tr("This is the old PowerPoint format. Save it as .pptx, then add it again.", "Questo è il vecchio formato PowerPoint. Salvalo come .pptx e aggiungilo di nuovo."));
      } else if (!classifyDocument(name, a.mimeType)) {
        Alert.alert(name, tr("Choose a PDF, Word (.docx), PowerPoint (.pptx) or text file.", "Scegli un file PDF, Word (.docx), PowerPoint (.pptx) o di testo."));
      } else {
        const { duplicate } = await addDocument({ uri: a.uri, name, mimeType: a.mimeType ?? null, size: a.size ?? 0 }, courseId);
        if (duplicate) Alert.alert(name, tr("This file is already here.", "Questo file è già presente."));
        else added = true;
      }
    }
    return added;
  } catch (e) {
    Alert.alert(tr("The file was not added", "Il file non è stato aggiunto"), e instanceof Error ? e.message : String(e));
    return false;
  }
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <View style={styles.track} accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: percent }}>
      <View style={[styles.fill, { width: `${percent}%` }]} />
    </View>
  );
}

export function FileRow({ doc, note, onOpen, onRemove }: { doc: DocumentRecord; note?: string; onOpen?: () => void; onRemove: () => void }) {
  const mine = useImports((s) => (s.active?.id === doc.id ? s.active : null));
  const state = doc.state ?? "ready";
  const slides = /\.pptx$/i.test(doc.filename);
  const pages = (n: number) => (slides ? tr(n === 1 ? "slide" : "slides", n === 1 ? "diapositiva" : "diapositive") : tr(n === 1 ? "page" : "pages", n === 1 ? "pagina" : "pagine"));
  const total = mine?.phase === "reading" ? mine.total : doc.pagesTotal ?? 0;
  const done = mine?.phase === "reading" ? mine.done : doc.pagesDone ?? 0;
  const busy = state === "waiting" || state === "reading";

  let status: string;
  if (state === "failed") status = doc.error ?? tr("This file could not be read.", "Impossibile leggere questo file.");
  else if (state === "waiting") status = done ? tr(`Waiting. ${done} of ${total} ${pages(total)} read.`, `In attesa. Lette ${done} di ${total} ${pages(total)}.`) : tr("Saved. Waiting to be read.", "Salvato. In attesa di lettura.");
  else if (state === "paused") status = tr(`Paused at ${done} of ${total || "?"} ${pages(2)}.`, `In pausa: ${done} di ${total || "?"} ${pages(2)}.`);
  else if (state === "reading") status = total ? tr(`Reading ${pages(1)} ${Math.min(done + 1, total)} of ${total}`, `Lettura ${pages(1)} ${Math.min(done + 1, total)} di ${total}`) : tr("Opening the file…", "Apertura del file…");
  else {
    const size = total > 1 ? `${total} ${pages(total)}` : fileSize(doc.sizeBytes);
    status = mine?.phase === "indexing"
      ? tr(`Ready. Improving search: ${Math.round((100 * mine.done) / Math.max(1, mine.total))}%`, `Pronto. Miglioro la ricerca: ${Math.round((100 * mine.done) / Math.max(1, mine.total))}%`)
      : [tr("Ready", "Pronto"), size, note].filter(Boolean).join(" · ");
  }

  // Tell screen readers when a file they are waiting for finishes.
  const [was, setWas] = useState(state);
  useEffect(() => {
    if (was === state) return;
    if (state === "ready" || state === "failed") AccessibilityInfo.announceForAccessibility(`${doc.filename}: ${status}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWas(state);
  }, [state, was, doc.filename, status]);

  return (
    <Card style={styles.card}>
      <TouchableOpacity
        style={styles.row}
        onPress={onOpen}
        disabled={!onOpen || state !== "ready"}
        accessibilityRole="button"
        accessibilityLabel={`${doc.filename}. ${status}`}
        accessibilityHint={onOpen && state === "ready" ? tr("Opens the file", "Apre il file") : undefined}
      >
        <View style={styles.icon}>
          <Ionicons name={state === "failed" ? "alert-circle-outline" : slides ? "easel-outline" : "document-text-outline"} size={22} color={state === "failed" ? colors.error : colors.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.name} numberOfLines={2}>{doc.filename}</Text>
          <Text style={[kit.muted, state === "failed" && { color: colors.error }]}>{status}</Text>
        </View>
        {!busy && (
          <TouchableOpacity onPress={onRemove} style={styles.remove} accessibilityRole="button" accessibilityLabel={tr(`Remove ${doc.filename}`, `Rimuovi ${doc.filename}`)}>
            <Ionicons name="trash-outline" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </TouchableOpacity>
      {(busy || state === "paused") && <ProgressBar value={total ? done / total : 0} label={status} />}
      {busy && (
        <View style={styles.actions}>
          <Button label={tr("Pause", "Pausa")} kind="quiet" icon="pause" onPress={() => void pauseImport(doc.id)} />
          <Button label={tr("Remove", "Rimuovi")} kind="quiet" onPress={onRemove} />
        </View>
      )}
      {(state === "paused" || (state === "failed" && !!doc.fileUri)) && (
        <Button label={state === "paused" ? tr("Continue", "Continua") : tr("Try again", "Riprova")} kind="secondary" onPress={() => void continueImport(doc.id)} />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 48 },
  icon: { width: 44, height: 44, borderRadius: radii.lg, backgroundColor: colors.accentMuted, alignItems: "center", justifyContent: "center" },
  name: { ...typography.headline, color: colors.textPrimary },
  remove: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  actions: { flexDirection: "row", justifyContent: "flex-end" },
  track: { height: 10, borderRadius: 5, backgroundColor: colors.border, overflow: "hidden" },
  fill: { height: 10, borderRadius: 5, backgroundColor: colors.accent },
});
