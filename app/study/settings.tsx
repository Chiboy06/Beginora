// Study settings: how reviews are spaced, the default session checklist, the
// optional on-phone vision model that reads diagrams and timetable photos,
// and the study alerts.

import { useEffect, useState } from "react";
import { Alert, ScrollView, Text, TextInput, View } from "react-native";
import { Button, Card, Chip, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { prefs } from "../../lib/store/prefs";
import { deleteVisionModel, downloadVisionModel, hasVisionModel, VISION_MODEL } from "../../lib/llm/vision-engine";
import { askForStudyAlerts, refreshStudyAlerts } from "../../lib/study/alerts";
import { deviceTimeZone } from "../../lib/study/recurrence";
import { colors, spacing } from "../../lib/theme";

export default function StudySettingsScreen() {
  const [mode, setMode] = useState(prefs.studyReviewMode);
  const [checklist, setChecklist] = useState(prefs.studyChecklist.join("\n"));
  const [vision, setVision] = useState<boolean | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [alerts, setAlerts] = useState<string>("");

  useEffect(() => {
    void hasVisionModel().then(setVision);
  }, []);

  const download = async () => {
    setProgress(0);
    const r = await downloadVisionModel(setProgress);
    setProgress(null);
    if (!r.ok) Alert.alert("Download", `${r.error} Tap download again to carry on.`);
    setVision(await hasVisionModel());
  };

  const sizeMb = Math.round((VISION_MODEL.model.bytes + VISION_MODEL.mmproj.bytes) / 1_000_000);

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <SectionTitle>Spaced review</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <View style={kit.chips}>
            <Chip label="Fixed" selected={mode === "fixed"} onPress={() => ((prefs.studyReviewMode = "fixed"), setMode("fixed"))} />
            <Chip label="Adaptive" selected={mode === "adaptive"} onPress={() => ((prefs.studyReviewMode = "adaptive"), setMode("adaptive"))} />
          </View>
          <Text style={kit.muted}>
            {mode === "fixed"
              ? "Errors and flashcards come back after 1, 3, 7, 14 and 30 days. A miss starts again."
              : "Adaptive (SM-2): each mark moves the next review earlier or later, so easy items come back less often."}
          </Text>
        </Card>

        <SectionTitle>Session checklist</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <TextInput value={checklist} onChangeText={setChecklist} style={[kit.input, { minHeight: 70, textAlignVertical: "top" }]} multiline accessibilityLabel="Default checklist, one step per line" />
          <Button label="Save checklist" kind="secondary" onPress={() => (prefs.studyChecklist = checklist.split("\n").map((s) => s.trim()).filter(Boolean))} />
          <Text style={kit.muted}>New study blocks start with these steps.</Text>
        </Card>

        <SectionTitle>Reading pictures</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.muted}>
            {VISION_MODEL.name} reads your diagrams and timetable photos on the phone, offline (about {sizeMb} MB). Without it, pictures go to your online model if it accepts images.
          </Text>
          {progress !== null ? (
            <Text style={kit.summary}>Downloading… {Math.round(progress * 100)}%</Text>
          ) : vision ? (
            <Button label="Delete vision model" kind="danger" onPress={() => void deleteVisionModel().then(() => setVision(false))} />
          ) : (
            <Button label={`Download (${sizeMb} MB)`} kind="secondary" icon="download-outline" onPress={() => void download()} disabled={vision === null} />
          )}
        </Card>

        <SectionTitle>Alerts</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.muted}>Alerts are set for the next 14 days and topped up each time you open Study. Time zone: {deviceTimeZone()}.</Text>
          <Button
            label="Refresh alerts now"
            kind="secondary"
            onPress={() =>
              void (async () => {
                if (!(await askForStudyAlerts())) return setAlerts("Notifications are off for Beginora.");
                setAlerts(`${await refreshStudyAlerts()} alerts set.`);
              })()
            }
          />
          {alerts ? <Text style={{ color: colors.textSecondary }}>{alerts}</Text> : null}
        </Card>
      </ScrollView>
    </GlassScreen>
  );
}
