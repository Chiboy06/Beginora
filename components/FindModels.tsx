// Finds chat models on Hugging Face that fit this phone: suggestions, a search
// by name, or an exact repo. The internet is used only on a tap.

import { useState } from "react";
import { ActivityIndicator, Linking, StyleSheet, Text, TextInput, View } from "react-native";
import { listGgufFiles, searchModels, suggestions, type HfFile, type HfModel } from "../lib/models/hf-client";
import { bestFile, fitLabel, formatBytes, isReasoningModel, isTinyModel, isWholeModel, maxParamsFor, minRamFor, q4Bytes, REASONING_MODEL_NOTE, TINY_MODEL_NOTE } from "../lib/models/format";
import { useModelStore } from "../lib/store/model-store";
import { tx } from "../lib/ui/tr";
import { colors, spacing } from "../lib/theme";
import { ProgressBar } from "./FileList";
import { Button, Card, kit } from "./Kit";

const shortName = (repo: string) => repo.split("/").pop()!.replace(/-GGUF$/i, "");
const baseName = (path: string) => path.split("/").pop()!;

export function FindModels() {
  const { caps, freeBytes, installed, progress, downloadFromRepo } = useModelStore();
  const [text, setText] = useState("");
  const [models, setModels] = useState<HfModel[] | null>(null);
  const [repo, setRepo] = useState<string | null>(null);
  const [files, setFiles] = useState<HfFile[]>([]);
  const [all, setAll] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ram = caps?.totalRamMb ?? null;

  const run = async (job: () => Promise<void>) => {
    setLoading(true);
    setErr(null);
    try {
      await job();
    } catch (e) {
      const ex = e as Error & { code?: string };
      setErr(
        ex.code === "GATED" ? tx("This repo is gated (login required) — not supported yet.")
          : /network|fetch/i.test(ex.message) ? tx("Could not reach Hugging Face. Check the internet and try again.")
          : ex.message,
      );
    } finally {
      setLoading(false);
    }
  };

  const open = (name: string) =>
    run(async () => {
      const found = (await listGgufFiles(name)).filter((f) => isWholeModel(f.path));
      setRepo(name);
      setFiles(found);
      setAll(false);
      if (!found.length) setErr(tx("No .gguf files in this repo."));
    });
  const find = (query: string | null) =>
    run(async () => {
      setRepo(null);
      const found = await searchModels(query ?? "", maxParamsFor(ram));
      const list = query === null ? suggestions(found, maxParamsFor(ram && ram / 1.5)) : found.slice(0, 15);
      setModels(list);
      if (!list.length) setErr(tx("Nothing found that this phone can run. Try another name."));
    });
  const search = () => (/^[\w.-]+\/[\w.-]+$/.test(text.trim()) ? open(text.trim()) : find(text));

  const fitText = (bytes: number) => {
    const fit = fitLabel(minRamFor(bytes), ram, bytes, freeBytes);
    return fit.text ? <Text style={[kit.muted, { color: fit.level === "ok" ? colors.success : fit.level === "tight" ? colors.accent : colors.error }]}>{tx(fit.text)}</Text> : null;
  };

  const best = bestFile(files, ram);
  const shown = best && !all ? [best] : best ? [best, ...files.filter((f) => f !== best)] : files;

  return (
    <Card style={{ gap: spacing.sm }}>
      <Text style={kit.body}>{tx("Models are listed by the memory of this phone. New here? Tap Suggest.")}</Text>
      <Button label={tx("Suggest for this phone")} icon="sparkles-outline" onPress={() => void find(null)} disabled={loading} />
      <TextInput value={text} onChangeText={setText} onSubmitEditing={() => text.trim() && void search()} placeholder={tx("Search by name, e.g. Qwen3 or Llama")} placeholderTextColor={colors.textPlaceholder} style={kit.input} autoCapitalize="none" autoCorrect={false} returnKeyType="search" accessibilityLabel={tx("Search Hugging Face")} />
      <Button label={tx("Search Hugging Face")} kind="secondary" icon="search-outline" onPress={() => void search()} disabled={loading || !text.trim()} />
      {loading && <ActivityIndicator color={colors.accent} />}
      {err && <Text style={[kit.body, { color: colors.error }]} accessibilityLiveRegion="polite">{err}</Text>}

      {!repo && models?.map((m) => (
        <View key={m.repo} style={styles.item}>
          <Text style={kit.rowTitle}>{shortName(m.repo)}</Text>
          <Text style={kit.muted}>{m.repo.split("/")[0]} · {tx("about {0}", formatBytes(q4Bytes(m.params)))} · {tx("licence: {0}", m.license ?? tx("not stated"))}</Text>
          {fitText(q4Bytes(m.params))}
          {isReasoningModel(m.repo) ? <Text style={kit.muted}>{tx(REASONING_MODEL_NOTE)}</Text> : isTinyModel(m.repo) ? <Text style={kit.muted}>{tx(TINY_MODEL_NOTE)}</Text> : null}
          <Button label={tx("Choose")} kind="secondary" onPress={() => void open(m.repo)} disabled={loading} />
        </View>
      ))}

      {repo && (
        <>
          <Text style={kit.rowTitle}>{shortName(repo)}</Text>
          {isReasoningModel(repo) && <Text style={kit.muted}>{tx(REASONING_MODEL_NOTE)}</Text>}
          {!!files.length && !best && <Text style={kit.body}>{tx("No file here is a safe fit for this phone. A smaller model will work better.")}</Text>}
          {shown.map((f) => {
            const mine = installed.find((m) => m.hfRepo === repo && m.hfFile && baseName(m.hfFile) === baseName(f.path));
            const p = mine && progress[mine.id];
            return (
              <View key={f.path} style={styles.item}>
                {f === best && <Text style={[kit.fieldLabel, { color: colors.success }]}>{tx("Best file for this phone")}</Text>}
                <Text style={kit.body}>{baseName(f.path)} · {formatBytes(f.sizeBytes)}</Text>
                {fitText(f.sizeBytes)}
                {p?.status === "downloading" ? <ProgressBar value={p.bytesTotal ? p.bytesWritten / p.bytesTotal : 0} label={tx("Downloading")} />
                  : mine ? <Text style={kit.muted}>{mine.state === "ready" ? tx("On this phone. Choose it under Installed above.") : tx("Not finished. Carry on under Installed above.")}</Text>
                  : <Button label={tx("Download")} kind={f === best ? "primary" : "secondary"} onPress={() => void downloadFromRepo(repo, f, shortName(repo))} />}
              </View>
            );
          })}
          {best && !all && files.length > 1 && <Button label={tx("Show all {0} files", files.length)} kind="quiet" onPress={() => setAll(true)} />}
          <Button label={tx("Read about it on Hugging Face")} kind="quiet" icon="open-outline" onPress={() => void Linking.openURL(`https://huggingface.co/${repo}`).catch(() => {})} />
          {models && <Button label={tx("Back to the list")} kind="quiet" onPress={() => setRepo(null)} />}
        </>
      )}
      <Text style={kit.muted}>{tx("Anyone can publish on Hugging Face. Check the licence, and prefer publishers you know.")}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  item: { gap: spacing.xs, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
