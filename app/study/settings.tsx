// Study settings: how reviews are spaced, the default session checklist, the
// optional on-phone vision model that reads diagrams and timetable photos,
// the study alerts, the phone/Google calendar link, and backup.

import { useEffect, useState } from "react";
import { Alert, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { Button, Card, Chip, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { prefs } from "../../lib/store/prefs";
import { deleteVisionModel, downloadVisionModel, hasVisionModel, VISION_MODEL } from "../../lib/llm/vision-engine";
import { askForStudyAlerts, refreshStudyAlerts } from "../../lib/study/alerts";
import { deviceTimeZone } from "../../lib/study/recurrence";
import { createLocalCalendar, startCalendarSync, stopCalendarSync, syncCalendar, writableCalendars, type CalendarChoice } from "../../lib/study/calendar-sync";
import { backupStudy, restoreStudy } from "../../lib/study/backup";
import { colors, spacing } from "../../lib/theme";

export default function StudySettingsScreen() {
  const [mode, setMode] = useState(prefs.studyReviewMode);
  const [checklist, setChecklist] = useState(prefs.studyChecklist.join("\n"));
  const [vision, setVision] = useState<boolean | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [alerts, setAlerts] = useState<string>("");
  const router = useRouter();
  const [calId, setCalId] = useState(prefs.studyCalendarId);
  const [cals, setCals] = useState<CalendarChoice[] | null>(null);
  const [calAlarms, setCalAlarms] = useState(prefs.studyCalendarAlarms);
  const [calMsg, setCalMsg] = useState("");
  const [backupMsg, setBackupMsg] = useState("");

  const listCalendars = async () => {
    const list = await writableCalendars();
    if (!list) return setCalMsg("Calendar access is off for Beginora. Allow it in the phone's settings.");
    setCals(list);
    if (!list.length) setCalMsg("No calendar on this phone accepts new events.");
  };

  const choose = async (id: string) => {
    if (calId && calId !== id) await stopCalendarSync();
    setCalId(id);
    setCals(null);
    setCalMsg(`${await startCalendarSync(id)} events added or updated.`);
  };

  const local = async () => {
    try {
      await choose(await createLocalCalendar());
    } catch (e) {
      setCalMsg(e instanceof Error ? e.message : String(e));
    }
  };

  const stop = () =>
    Alert.alert("Stop calendar link?", "Classes and exams Beginora added to your calendar are removed. Your own events are not touched.", [
      { text: "Cancel", style: "cancel" },
      { text: "Stop", style: "destructive", onPress: () => void stopCalendarSync().then(() => (setCalId(null), setCalMsg("Calendar link stopped."))) },
    ]);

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

        <SectionTitle>Phone and Google calendar</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.muted}>
            Beginora adds your classes and exams to a calendar on this phone. Pick your Google calendar and the phone sends them to Google when it is online. No sign-in, and it works offline. Your own events show as busy time in Study.
          </Text>
          {calId ? (
            <>
              <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                <Text style={[kit.muted, { flex: 1 }]}>Calendar alarms on classes (Beginora's own alerts ring anyway)</Text>
                <Switch value={calAlarms} onValueChange={(v) => ((prefs.studyCalendarAlarms = v), setCalAlarms(v), void syncCalendar())} accessibilityLabel="Calendar alarms on classes" />
              </View>
              <Button label="Sync now" kind="secondary" onPress={() => void syncCalendar().then((n) => setCalMsg(`${n} events added or updated.`))} />
              <Button label="Use another calendar" kind="quiet" onPress={() => void listCalendars()} />
              <Button label="Stop calendar link" kind="danger" onPress={stop} />
            </>
          ) : (
            <Button label="Link a calendar" kind="secondary" icon="calendar-outline" onPress={() => void listCalendars()} />
          )}
          {cals && (
            <View style={kit.chips}>
              {cals.map((c) => (
                <Chip key={c.id} label={`${c.title}${c.google ? " · Google" : ""}${c.account && c.account !== c.title ? ` (${c.account})` : ""}`} selected={c.id === calId} onPress={() => void choose(c.id)} />
              ))}
              <Chip label="New calendar on this phone only" onPress={() => void local()} />
            </View>
          )}
          <Button label="Import events from my calendar" kind="quiet" icon="download-outline" onPress={() => router.push("/study/calendar-import")} />
          {calMsg ? <Text style={{ color: colors.textSecondary }}>{calMsg}</Text> : null}
        </Card>

        <SectionTitle>Backup</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.muted}>Everything stays on this phone. Save a backup file (courses, notes, files, flashcards, quizzes, chats and all Beginora data) to Drive, email or a computer, and restore it on a new phone.</Text>
          <Button label="Save a backup" kind="secondary" icon="cloud-upload-outline" onPress={() => void backupStudy().then(setBackupMsg, (e) => setBackupMsg(e instanceof Error ? e.message : String(e)))} />
          <Button
            label="Restore from a backup"
            kind="quiet"
            onPress={() =>
              Alert.alert("Restore a backup?", "This replaces everything in Beginora on this phone with the backup. A copy of the current data is kept first. The app restarts.", [
                { text: "Cancel", style: "cancel" },
                { text: "Restore", style: "destructive", onPress: () => void restoreStudy().then(setBackupMsg, (e) => setBackupMsg(e instanceof Error ? e.message : String(e))) },
              ])
            }
          />
          {backupMsg ? <Text style={{ color: colors.textSecondary }}>{backupMsg}</Text> : null}
        </Card>
      </ScrollView>
    </GlassScreen>
  );
}
