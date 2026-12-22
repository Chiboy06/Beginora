// Add or edit a timetable or study block: course, type, the days and times
// (different times on different days), dates, alerts and the session
// checklist. A block can also be logged as done, including past ones.

import { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Chip, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { deleteEvent, getCourses, getEvent, makeEvent, saveEvent, saveLog } from "../../lib/study/db";
import { askForStudyAlerts, refreshStudyAlerts } from "../../lib/study/alerts";
import { deviceTimeZone, minutesOf, toDateKey, weekdayOf } from "../../lib/study/recurrence";
import { prefs } from "../../lib/store/prefs";
import { CATEGORY_LABELS, DEFAULT_ALERTS, WEEKDAYS, type Category, type Course, type Rule, type StudyEvent } from "../../lib/study/types";
import { tx } from "../../lib/ui/tr";
import { colors, radii, spacing, typography } from "../../lib/theme";

const ALERT_CHOICES = [5, 10, 15, 30, 60, 120, 1440];
const alertLabel = (m: number) => (m >= 1440 ? `${m / 1440} day` : m >= 60 ? `${m / 60} h` : `${m} min`);
const HHMM = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const fixTime = (s: string) => {
  const m = s.trim().match(HHMM);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
};

export default function EventScreen() {
  const { id, date } = useLocalSearchParams<{ id?: string; date?: string }>();
  const router = useRouter();
  const day = date && DATE.test(date) ? date : toDateKey(new Date());
  const [ev, setEv] = useState<StudyEvent | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [ticks, setTicks] = useState<boolean[]>([]);
  const [minutes, setMinutes] = useState("");

  useEffect(() => {
    void (async () => {
      setCourses(await getCourses());
      const existing = id ? await getEvent(id) : null;
      setEv(
        existing ??
          makeEvent({ title: "", category: "study", rules: [{ days: [weekdayOf(day)], start: "18:00", end: "19:00" }], startDate: day, alerts: DEFAULT_ALERTS.study, checklist: prefs.studyChecklist }),
      );
    })().catch(() => {});
  }, [id, day]);

  if (!ev) return <GlassScreen><Text style={[kit.muted, kit.screenPad]}>{tx("Loading…")}</Text></GlassScreen>;

  const set = (patch: Partial<StudyEvent>) => setEv({ ...ev, ...patch });
  const setRule = (i: number, patch: Partial<Rule>) => set({ rules: ev.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const course = courses.find((c) => c.id === ev.courseId);

  const save = async () => {
    const rules = ev.rules.filter((r) => r.days.length);
    const title = ev.title.trim() || (course ? `${course.code} ${CATEGORY_LABELS[ev.category].toLowerCase()}` : CATEGORY_LABELS[ev.category]);
    if (!rules.length) return Alert.alert(tx("Days"), tx("Pick at least one day."));
    if (!DATE.test(ev.startDate) || (ev.endDate && !DATE.test(ev.endDate))) return Alert.alert(tx("Dates"), tx("Use the form 2026-12-01."));
    if (ev.endDate && ev.endDate < ev.startDate) return Alert.alert(tx("Dates"), tx("The last day is before the first day."));
    await saveEvent({ ...ev, title, rules, tz: ev.tz || deviceTimeZone() });
    if (ev.alerts.length) await askForStudyAlerts();
    await refreshStudyAlerts().catch(() => 0);
    router.back();
  };

  const remove = () =>
    Alert.alert(tx("Delete this block?"), tx("Every repeat of it goes."), [
      { text: tx("Cancel"), style: "cancel" },
      { text: tx("Delete"), style: "destructive", onPress: () => void deleteEvent(ev.id).then(() => refreshStudyAlerts().catch(() => 0)).then(() => router.back()) },
    ]);

  const log = async () => {
    const rule = ev.rules.find((r) => r.days.includes(weekdayOf(day))) ?? ev.rules[0];
    const planned = rule ? (minutesOf(rule.end) - minutesOf(rule.start) + 1440) % 1440 || 60 : 60;
    const mins = Number(minutes) || planned;
    await saveLog({ courseId: ev.courseId, eventId: id ? ev.id : null, date: day, minutes: mins, note: null });
    Alert.alert(tx("Logged"), tx("{0} minutes on {1}.", mins, day));
  };

  return (
    <GlassScreen>
      <Stack.Screen options={{ title: id ? tx("Edit block") : tx("New block") }} />
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: spacing.sm }}>
          <TextInput value={ev.title} onChangeText={(title) => set({ title })} placeholder={course ? `${course.code} ${CATEGORY_LABELS[ev.category].toLowerCase()}` : tx("What is it?")} placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel={tx("Title")} maxLength={80} />
          <Text style={kit.fieldLabel}>{tx("Course")}</Text>
          <View style={kit.chips}>
            <Chip label={tx("None")} selected={!ev.courseId} onPress={() => set({ courseId: null })} />
            {courses.map((c) => (
              <Chip key={c.id} label={c.code} selected={ev.courseId === c.id} onPress={() => set({ courseId: c.id, location: ev.location ?? c.location })} />
            ))}
          </View>
          <Text style={kit.fieldLabel}>{tx("Type")}</Text>
          <View style={kit.chips}>
            {(Object.keys(CATEGORY_LABELS) as Category[]).map((k) => (
              <Chip key={k} label={CATEGORY_LABELS[k]} selected={ev.category === k} onPress={() => set({ category: k, alerts: id ? ev.alerts : DEFAULT_ALERTS[k] })} />
            ))}
          </View>
        </Card>

        <SectionTitle action={{ label: tx("Add times"), onPress: () => set({ rules: [...ev.rules, { days: [], start: ev.rules[0]?.start ?? "18:00", end: ev.rules[0]?.end ?? "19:00" }] }) }}>{tx("Days and times")}</SectionTitle>
        {ev.rules.map((r, i) => (
          <Card key={`${ev.rules.length}-${i}`} style={{ gap: spacing.sm }}>
            <View style={kit.chips}>
              {WEEKDAYS.map((w, d) => (
                <Chip key={w} label={w} selected={r.days.includes(d)} onPress={() => setRule(i, { days: r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d].sort() })} />
              ))}
            </View>
            <View style={styles.row}>
              <TimeInput label={tx("Starts")} value={r.start} onChange={(start) => setRule(i, { start })} />
              <TimeInput label={tx("Ends")} value={r.end} onChange={(end) => setRule(i, { end })} />
              {ev.rules.length > 1 && (
                <TouchableOpacity onPress={() => set({ rules: ev.rules.filter((_, j) => j !== i) })} accessibilityRole="button" accessibilityLabel={tx("Remove these times")} style={styles.icon}>
                  <Ionicons name="close-circle-outline" size={24} color={colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>
          </Card>
        ))}

        <SectionTitle>{tx("Dates")}</SectionTitle>
        <Card style={{ gap: spacing.sm }}>
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text style={kit.fieldLabel}>{tx("From")}</Text>
              <TextInput value={ev.startDate} onChangeText={(startDate) => set({ startDate })} placeholder="2026-12-01" placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel={tx("First day")} />
            </View>
            <View style={styles.flex}>
              <Text style={kit.fieldLabel}>{tx("Until")}</Text>
              <TextInput value={ev.endDate ?? ""} onChangeText={(t) => set({ endDate: t.trim() || null })} placeholder={tx("No end")} placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel={tx("Last day, empty for no end")} />
            </View>
          </View>
          <Text style={kit.muted}>{tx("Time zone:")} {ev.tz}{tx(". Times stay in this zone if you travel.")}</Text>
          <TextInput value={ev.location ?? ""} onChangeText={(t) => set({ location: t || null })} placeholder={tx("Place or link")} placeholderTextColor={colors.textPlaceholder} style={kit.input} accessibilityLabel={tx("Place")} />
        </Card>

        <SectionTitle>{tx("Alerts before it starts")}</SectionTitle>
        <View style={kit.chips}>
          {ALERT_CHOICES.map((m) => (
            <Chip key={m} label={alertLabel(m)} selected={ev.alerts.includes(m)} onPress={() => set({ alerts: ev.alerts.includes(m) ? ev.alerts.filter((x) => x !== m) : [...ev.alerts, m].sort((a, b) => b - a) })} />
          ))}
        </View>

        <SectionTitle>{tx("Session checklist")}</SectionTitle>
        <Card style={{ gap: spacing.xs }}>
          {ev.checklist.map((step, i) => (
            <TouchableOpacity key={i} onPress={() => setTicks((t) => Object.assign([...t], { [i]: !t[i] }))} style={styles.check} accessibilityRole="checkbox" accessibilityState={{ checked: !!ticks[i] }}>
              <Ionicons name={ticks[i] ? "checkmark-circle" : "ellipse-outline"} size={24} color={colors.accent} />
              <Text style={[styles.flex, styles.text, ticks[i] && styles.done]}>{step}</Text>
            </TouchableOpacity>
          ))}
          <TextInput
            defaultValue={ev.checklist.join("\n")}
            onChangeText={(t) => set({ checklist: t.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 10) })}
            placeholder={tx("One step per line")}
            placeholderTextColor={colors.textPlaceholder}
            style={[kit.input, { minHeight: 60, textAlignVertical: "top" }]}
            multiline
            accessibilityLabel={tx("Checklist steps, one per line")}
          />
        </Card>

        <Button label={tx("Save")} onPress={save} />

        {id && (
          <>
            <SectionTitle>{tx("Log this session")}</SectionTitle>
            <Card style={{ gap: spacing.sm }}>
              <Text style={kit.muted}>{tx("For")} {day}{tx(". Past sessions can be logged too.")}</Text>
              <View style={styles.row}>
                <TextInput value={minutes} onChangeText={setMinutes} keyboardType="number-pad" placeholder={tx("Minutes (planned)")} placeholderTextColor={colors.textPlaceholder} style={[kit.input, styles.flex]} accessibilityLabel={tx("Minutes studied")} />
                <Button label={tx("Log")} kind="secondary" onPress={log} />
              </View>
              {ev.courseId && <Button label={tx("Practise questions")} kind="quiet" icon="help-circle-outline" onPress={() => router.push(`/study/practice?courseId=${ev.courseId}`)} />}
            </Card>
            <Button label={tx("Delete block")} kind="danger" icon="trash-outline" onPress={remove} />
          </>
        )}
      </ScrollView>
    </GlassScreen>
  );
}

function TimeInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <View style={styles.flex}>
      <Text style={kit.fieldLabel}>{label}</Text>
      <TextInput
        value={text}
        onChangeText={(t) => {
          setText(t);
          const v = fixTime(t);
          if (v) onChange(v);
        }}
        placeholder="18:00"
        placeholderTextColor={colors.textPlaceholder}
        keyboardType="numbers-and-punctuation"
        maxLength={5}
        style={kit.input}
        accessibilityLabel={tx("{0}, 24-hour time", label)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-end" },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  check: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, borderRadius: radii.md },
  text: { ...typography.body, color: colors.textPrimary },
  done: { textDecorationLine: "line-through", color: colors.textMuted },
});
