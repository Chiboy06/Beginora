// Quick capture: type it the way you would say it. A time in the words becomes
// a reminder; a day without a time asks for one; nothing at all goes to "sort later".

import { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, Card, Chip, kit } from "../components/Kit";
import { VoiceButton } from "../components/VoiceButton";
import { GlassScreen } from "../components/GlassSurface";
import { captureFrom } from "../lib/orchestrator/direct-actions";
import { useTaskStore } from "../lib/store/task-store";
import { dayLabel, timeLabel } from "../lib/planner/schedule";
import { listen, stopListening } from "../lib/voice/listen";
import { tr } from "../lib/ui/tr";
import { colors, spacing } from "../lib/theme";

const DAY_TIMES = [9, 13, 18];

export default function QuickScreen() {
  const router = useRouter();
  const addTask = useTaskStore((s) => s.addTask);
  const [text, setText] = useState("");
  const [pickedHour, setPickedHour] = useState<number | null>(null);
  const [dropTime, setDropTime] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Opened with "Say it": listen straight away.
  const { voice } = useLocalSearchParams<{ voice?: string }>();
  const [listening, setListening] = useState(voice === "1");
  useEffect(() => {
    if (voice !== "1") return;
    let here = true;
    void listen({ onPartial: (t) => here && setText(t) }).then((r) => {
      if (!here) return;
      setListening(false);
      if (r.status === "success") setText(r.text);
      else if (r.status !== "cancelled") setError(r.error);
    }, () => here && setListening(false));
    return () => { here = false; stopListening(); };
  }, [voice]);

  const parsed = useMemo(() => captureFrom(text, new Date()), [text]);
  const at = dropTime
    ? null
    : parsed.at ?? (parsed.day && pickedHour !== null
      ? new Date(parsed.day.getFullYear(), parsed.day.getMonth(), parsed.day.getDate(), pickedHour)
      : null);

  const save = async () => {
    if (!parsed.title.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const task = await addTask(parsed.title, at ? { dueAt: at.getTime(), remind: at.getTime() > Date.now() } : {});
      // With a time it is a reminder; without one, show its first small step.
      if (at) router.back();
      else router.replace(`/task/${task.id}`);
    } catch {
      setError(tr("That didn't save. Please try again.", "Non salvato. Riprova."));
      setSaving(false);
    }
  };

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.lg }]} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={kit.h1} accessibilityRole="header">{listening ? tr("Listening…", "Ti ascolto…") : tr("What's on your mind?", "Cosa hai in mente?")}</Text>
          <Text style={kit.sub}>{tr("Say or type it your way. For example: Pay the electricity bill on Friday at 6pm.", "Dillo o scrivilo come vuoi. Per esempio: Pagare la bolletta venerdì alle 18.")}</Text>
        </View>

        <View style={styles.inputRow}>
          <TextInput
            value={text}
            onChangeText={(t) => { setText(t); setDropTime(false); setPickedHour(null); }}
            placeholder={tr("e.g. Call the dentist tomorrow at 9", "es. Chiamare il dentista domani alle 9")}
            placeholderTextColor={colors.textPlaceholder}
            style={[kit.input, styles.flex]}
            autoFocus={voice !== "1"}
            multiline
            maxLength={300}
            accessibilityLabel={tr("What to remember", "Cosa ricordare")}
            onSubmitEditing={save}
          />
          <VoiceButton onTranscript={(t) => setText((prev) => (prev ? `${prev} ${t}` : t))} />
        </View>

        {text.trim().length > 0 && (
          <Card style={{ gap: spacing.md }}>
            <Text style={kit.muted}>{tr("Saving as", "Salvo come")}</Text>
            <Text style={kit.body}>{parsed.title}</Text>
            {at ? (
              <View style={kit.chips}>
                <Chip label={`${dayLabel(at)} · ${timeLabel(at)}`} selected onPress={() => {}} />
                <Chip label={tr("No time", "Senza orario")} onPress={() => setDropTime(true)} />
              </View>
            ) : parsed.day && !dropTime ? (
              <>
                <Text style={kit.muted}>{dayLabel(parsed.day)}: {tr("what time?", "a che ora?")}</Text>
                <View style={kit.chips}>
                  {DAY_TIMES.map((h) => (
                    <Chip key={h} label={timeLabel(new Date(2000, 0, 1, h))} selected={pickedHour === h} onPress={() => setPickedHour(h)} />
                  ))}
                  <Chip label={tr("No time", "Senza orario")} onPress={() => setDropTime(true)} />
                </View>
              </>
            ) : (
              <Text style={kit.muted}>{tr("Next you see one small first step for it.", "Poi vedi un piccolo primo passo.")}</Text>
            )}
            {at && <Text style={kit.muted}>{tr("A reminder will ring at this time.", "Un promemoria suonerà a quest'ora.")}</Text>}
          </Card>
        )}

        {error && <Text style={{ color: colors.error }}>{error}</Text>}
        <Button label={at ? tr("Save reminder", "Salva promemoria") : tr("Find my first step", "Trova il primo passo")} onPress={save} disabled={!parsed.title.trim() || saving} />
        <Button label={tr("Add details instead", "Aggiungi dettagli")} kind="quiet" onPress={() => router.replace({ pathname: "/task/new", params: { title: parsed.title } })} />
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  inputRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
});
