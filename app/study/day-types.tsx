// Day types (Lecture day, Free day, Weekend deep work ...) with their blocks,
// the default type for each weekday, and a different type for any one date.
// The exam plan fills these blocks.

import { useCallback, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { v4 as uuid } from "uuid";
import { Button, Card, Chip, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { deleteDayType, getDayAssignments, getDayTypes, saveDayType, setDayAssignment } from "../../lib/study/db";
import { WEEKDAYS, type BlockKind, type DayType } from "../../lib/study/types";
import { blocksToText, textToBlocks } from "../../lib/study/parse";
import { colors, spacing, typography } from "../../lib/theme";
import { tx } from "../../lib/ui/tr";
import { nowMs } from "../../lib/study/recurrence";

const KINDS: BlockKind[] = ["study", "review", "mock", "errors", "weekly", "free"];
export default function DayTypesScreen() {
  const [types, setTypes] = useState<DayType[]>([]);
  const [assign, setAssign] = useState<Record<string, string>>({});
  const [date, setDate] = useState("");

  const load = useCallback(() => {
    void (async () => {
      setTypes(await getDayTypes());
      setAssign(await getDayAssignments());
    })().catch(() => {});
  }, []);
  useFocusEffect(load);

  const setKey = async (key: string, id: string | null) => {
    await setDayAssignment(key, id);
    load();
  };

  const overrides = Object.entries(assign).filter(([k]) => /^\d{4}-/.test(k)).sort();

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <Text style={kit.sub}>{tx("Each block is one line: start-end, kind, then an optional label. Kinds:")} {KINDS.join(", ")}.</Text>

        <SectionTitle>{tx("Each weekday")}</SectionTitle>
        {WEEKDAYS.map((w, d) => (
          <View key={w} style={styles.weekRow}>
            <Text style={styles.day}>{w}</Text>
            <View style={[kit.chips, { flex: 1 }]}>
              {types.map((t) => (
                <Chip key={t.id} label={t.name} selected={assign[`w${d}`] === t.id} onPress={() => void setKey(`w${d}`, t.id)} />
              ))}
              <Chip label={tx("None")} selected={!assign[`w${d}`]} onPress={() => void setKey(`w${d}`, null)} />
            </View>
          </View>
        ))}

        <SectionTitle>{tx("One date")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <TextInput value={date} onChangeText={setDate} placeholder="2026-12-24" placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel={tx("Date to change")} />
          <View style={kit.chips}>
            {types.map((t) => (
              <Chip key={t.id} label={t.name} onPress={() => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? void setKey(date, t.id) : Alert.alert(tx("Date"), tx("Use the form 2026-12-24.")))} />
            ))}
          </View>
          {overrides.map(([k, id]) => (
            <View key={k} style={styles.weekRow}>
              <Text style={[styles.text, { flex: 1 }]}>{k}: {types.find((t) => t.id === id)?.name ?? "?"}</Text>
              <Button label={tx("Remove")} kind="quiet" onPress={() => void setKey(k, null)} />
            </View>
          ))}
        </Card>

        <SectionTitle action={{ label: tx("New type"), onPress: () => void saveDayType({ id: uuid(), name: tx("New day type"), blocks: [], createdAt: nowMs() }).then(load) }}>{tx("Day types")}</SectionTitle>
        {types.map((t) => (
          <DayTypeCard key={t.id} type={t} onChanged={load} />
        ))}
      </ScrollView>
    </GlassScreen>
  );
}

function DayTypeCard({ type, onChanged }: { type: DayType; onChanged: () => void }) {
  const [name, setName] = useState(type.name);
  const [text, setText] = useState(blocksToText(type.blocks));
  const blocks = textToBlocks(text);
  const save = async () => {
    if (!blocks) return Alert.alert(tx("Blocks"), tx("Each line needs a start-end time and a kind, for example: 09:00-11:00 study"));
    await saveDayType({ ...type, name: name.trim() || type.name, blocks });
    onChanged();
  };
  return (
    <Card style={{ gap: spacing.sm }}>
      <TextInput value={name} onChangeText={setName} style={[kit.input, styles.name]} accessibilityLabel={tx("Day type name")} maxLength={40} />
      <TextInput value={text} onChangeText={setText} style={[kit.input, { minHeight: 90, textAlignVertical: "top", fontFamily: "monospace" }]} multiline accessibilityLabel={tx("{0} blocks", type.name)} placeholder="09:00-11:00 study" placeholderTextColor={colors.textPlaceholder} />
      {!blocks && <Text style={{ color: colors.error }}>{tx("A line is not in the form 09:00-11:00 study.")}</Text>}
      <View style={styles.weekRow}>
        <Button label={tx("Save")} kind="secondary" onPress={() => void save()} style={{ flex: 1 }} />
        <Button
          label={tx("Delete")}
          kind="danger"
          onPress={() => Alert.alert(tx("Delete {0}?", type.name), undefined, [{ text: tx("Cancel"), style: "cancel" }, { text: tx("Delete"), style: "destructive", onPress: () => void deleteDayType(type.id).then(onChanged) }])}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  weekRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  day: { ...typography.headline, color: colors.textPrimary, width: 40 },
  text: { ...typography.body, color: colors.textPrimary },
  name: { ...typography.headline },
});
