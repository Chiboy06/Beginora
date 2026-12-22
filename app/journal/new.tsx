// A journal entry: a mood, a few words, and what helped. Everything optional
// except picking a mood or writing something.

import { useEffect, useState } from "react";
import { Alert, ScrollView, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { v4 as uuid } from "uuid";
import { Button, Card, Chip, MoodPicker, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { deleteJournalEntry, getJournalEntries, saveJournalEntry } from "../../lib/storage/database";
import { helpedLabel, HELPED_TAGS } from "../../lib/planner/moods";
import { crisisReply } from "../../lib/ai/decomposer";
import { tr } from "../../lib/ui/tr";
import { colors, spacing } from "../../lib/theme";

export default function JournalEntryScreen() {
  const params = useLocalSearchParams<{ id?: string; mood?: string }>();
  const router = useRouter();
  const [mood, setMood] = useState<string | null>(params.mood ?? null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [custom, setCustom] = useState("");
  const [createdAt, setCreatedAt] = useState(() => Date.now());
  const editing = !!params.id;

  useEffect(() => {
    if (!params.id) return;
    getJournalEntries().then((all) => {
      const e = all.find((x) => x.id === params.id);
      if (!e) return;
      setMood(e.mood);
      setTitle(e.title ?? "");
      setBody(e.body ?? "");
      setTags(e.tags);
      setCreatedAt(e.createdAt);
    }).catch(() => {});
  }, [params.id]);

  const toggle = (t: string) => setTags((all) => (all.includes(t) ? all.filter((x) => x !== t) : [...all, t]));
  const canSave = !!mood || !!body.trim() || !!title.trim();

  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await saveJournalEntry({
        id: params.id ?? uuid(),
        mood,
        title: title.trim() || null,
        body: body.trim() || null,
        tags,
        createdAt,
      });
      router.back();
      const support = crisisReply(`${title} ${body}`);
      if (support) Alert.alert("", support);
    } catch {
      setSaving(false);
      Alert.alert(tr("That didn't save", "Non salvato"), tr("Your words are still here. Please try again.", "Le tue parole sono ancora qui. Riprova."));
    }
  };

  const remove = () =>
    Alert.alert(tr("Delete this entry?", "Eliminare questa pagina?"), undefined, [
      { text: tr("Cancel", "Annulla"), style: "cancel" },
      { text: tr("Delete", "Elimina"), style: "destructive", onPress: async () => { await deleteJournalEntry(params.id!).catch(() => {}); router.back(); } },
    ]);

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]} keyboardShouldPersistTaps="handled">
        <Text style={kit.h1} accessibilityRole="header">{params.mood && !editing ? tr("Want to add a word?", "Vuoi aggiungere una parola?") : tr("How was your day?", "Com'è andata oggi?")}</Text>
        <Text style={kit.sub}>{tr("Pick what fits. There are no wrong answers.", "Scegli quello che va bene. Non ci sono risposte sbagliate.")}</Text>
        <MoodPicker value={mood} onChange={setMood} />

        <SectionTitle>{tr("A few words (optional)", "Due parole (facoltativo)")}</SectionTitle>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder={tr("Title, e.g. A slow start", "Titolo, es. Una partenza lenta")}
          placeholderTextColor={colors.textPlaceholder}
          style={kit.input}
          maxLength={80}
          accessibilityLabel={tr("Title", "Titolo")}
        />
        <TextInput
          value={body}
          onChangeText={setBody}
          placeholder={tr("How did it go? A few words are enough.", "Com'è andata? Bastano due parole.")}
          placeholderTextColor={colors.textPlaceholder}
          style={[kit.input, { minHeight: 120, textAlignVertical: "top" }]}
          multiline
          maxLength={4000}
          accessibilityLabel={tr("How did it go", "Com'è andata")}
        />

        <SectionTitle>{tr("What helped", "Cosa ha aiutato")}</SectionTitle>
        <Card style={{ gap: spacing.md }}>
          <View style={kit.chips}>
            {[...HELPED_TAGS, ...tags.filter((t) => !HELPED_TAGS.includes(t))].map((t) => (
              <Chip key={t} label={helpedLabel(t)} selected={tags.includes(t)} onPress={() => toggle(t)} />
            ))}
          </View>
          <TextInput
            value={custom}
            onChangeText={setCustom}
            placeholder={tr("Add your own", "Aggiungi il tuo")}
            placeholderTextColor={colors.textPlaceholder}
            style={kit.input}
            maxLength={30}
            onSubmitEditing={() => { if (custom.trim()) { toggle(custom.trim()); setCustom(""); } }}
            returnKeyType="done"
            accessibilityLabel={tr("Add your own", "Aggiungi il tuo")}
          />
        </Card>

        <Button label={tr("Save to my journal", "Salva nel diario")} onPress={save} disabled={!canSave || saving} style={{ marginTop: spacing.md }} />
        {editing && <Button label={tr("Delete entry", "Elimina pagina")} kind="danger" icon="trash-outline" onPress={remove} />}
      </ScrollView>
    </GlassScreen>
  );
}
