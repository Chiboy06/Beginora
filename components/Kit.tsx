// Small shared pieces for the planner, journal and routine screens. Every
// control has a text label, a 48dp touch area and an accessibility role.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Switch, Text, TextInput, TouchableOpacity, Vibration, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { colors, fonts, gradients, radii, shadow, spacing, typography } from "../lib/theme";
import { MOODS, moodLabel } from "../lib/planner/moods";
import { locale, tr } from "../lib/ui/tr";
import { Face } from "./Water";
import { addDays, dayLabel, monthGrid, repeatLabel, REPEATS, sameDay, startOfDay, timeLabel, weekDays } from "../lib/planner/schedule";
import type { Repeat } from "../lib/storage/database";

type IconName = React.ComponentProps<typeof Ionicons>["name"];
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// Every button sinks a little under the finger and springs back.
export function Press({ style, children, ...props }: Omit<PressableProps, "style" | "children"> & { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const scale = useSharedValue(1);
  const motion = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...props}
      onPressIn={() => { scale.set(withTiming(0.97, { duration: 90 })); }}
      onPressOut={() => { scale.set(withSpring(1, { damping: 12, stiffness: 260 })); }}
      style={[style, motion]}
    >
      {children}
    </AnimatedPressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const own = StyleSheet.flatten(style)?.backgroundColor;
  if (own) return <View style={[kit.card, style]}>{children}</View>;
  return <LinearGradient colors={gradients.card} style={[kit.card, style]}>{children}</LinearGradient>;
}

// The one dark card on a screen: the next step, with white text.
export function Hero({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <LinearGradient colors={gradients.hero} start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }} style={[kit.hero, style]}>{children}</LinearGradient>;
}

export function RoundButton({ icon, label, onPress, children }: { icon?: IconName; label: string; onPress: () => void; children?: ReactNode }) {
  return (
    <Press onPress={onPress} accessibilityLabel={label} style={kit.round}>
      <LinearGradient colors={gradients.glass} style={[StyleSheet.absoluteFill, { borderRadius: 24 }]} />
      {children ?? <Ionicons name={icon ?? "ellipse"} size={24} color={colors.textPrimary} />}
    </Press>
  );
}

// For the screens without a system header.
export function TopBar({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <View style={kit.topBar}>
      {onBack && <RoundButton icon="chevron-back" label={tr("Back", "Indietro")} onPress={onBack} />}
      <Text style={kit.topTitle} numberOfLines={1}>{title}</Text>
      {right}
    </View>
  );
}

export function Row({ title, sub, icon, left, right, onPress, label }: {
  title: string; sub?: string; icon?: IconName; left?: ReactNode; right?: ReactNode; onPress?: () => void; label?: string;
}) {
  const body = (
    <>
      <LinearGradient colors={gradients.card} style={[StyleSheet.absoluteFill, { borderRadius: radii.lg }]} />
      {left ?? (icon && <View style={kit.bubble}><Ionicons name={icon} size={20} color={colors.accent} /></View>)}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={kit.rowTitle} numberOfLines={2}>{title}</Text>
        {!!sub && <Text style={kit.muted} numberOfLines={2}>{sub}</Text>}
      </View>
      {right ?? (onPress && <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />)}
    </>
  );
  if (!onPress) return <View style={kit.row}>{body}</View>;
  return <Press onPress={onPress} accessibilityLabel={label ?? [title, sub].filter(Boolean).join(", ")} style={kit.row}>{body}</Press>;
}

export function ToggleRow({ title, hint, value, onChange, disabled }: { title: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <View style={kit.toggle}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={kit.rowTitle}>{title}</Text>
        {!!hint && <Text style={kit.muted}>{hint}</Text>}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: colors.accent, false: colors.border }} thumbColor="#FFFFFF" accessibilityLabel={title} accessibilityHint={hint} />
    </View>
  );
}

export function Segment<T extends string>({ options, value, onChange }: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={kit.segment} accessibilityRole="tablist">
      {options.map((o) => (
        <Pressable key={o.key} onPress={() => onChange(o.key)} accessibilityRole="tab" accessibilityState={{ selected: value === o.key }} style={kit.segmentItem}>
          {value === o.key && <LinearGradient colors={gradients.pine} style={[StyleSheet.absoluteFill, { borderRadius: 24 }]} />}
          <Text style={[kit.chipText, value === o.key && kit.chipTextOn]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function SectionTitle({ children, action }: { children: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={kit.sectionRow}>
      <Text style={kit.sectionTitle} accessibilityRole="header">{children}</Text>
      {action && (
        <TouchableOpacity onPress={action.onPress} accessibilityRole="button" style={kit.sectionAction}>
          <Text style={kit.link}>{action.label}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function Button({
  label, onPress, kind = "primary", icon, disabled, style, light,
}: {
  label: string;
  onPress: () => void;
  kind?: "primary" | "sun" | "secondary" | "quiet" | "danger";
  icon?: IconName;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  // White text, for a quiet button on a Hero card.
  light?: boolean;
}) {
  const color = light ? "#FFFFFF" : kind === "primary" ? colors.onAccent : kind === "sun" ? colors.onSun : kind === "danger" ? colors.error : kind === "quiet" ? colors.accent : colors.textPrimary;
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      accessibilityState={{ disabled: !!disabled }}
      style={[kit.button, kit[kind], disabled && kit.disabled, style]}
    >
      {(kind === "primary" || kind === "sun") && <LinearGradient colors={kind === "sun" ? gradients.sun : gradients.pine} style={[StyleSheet.absoluteFill, { borderRadius: 29 }]} />}
      {icon && <Ionicons name={icon} size={20} color={color} />}
      <Text style={[kit.buttonText, { color }]}>{label}</Text>
    </Press>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  return (
    <Press onPress={onPress} accessibilityState={{ selected: !!selected }} style={[kit.chip, selected && kit.chipOn]}>
      <Text style={[kit.chipText, selected && kit.chipTextOn]}>{label}</Text>
    </Press>
  );
}

export function MoodPicker({ value, onChange, keys }: { value: string | null; onChange: (key: string) => void; keys?: string[] }) {
  const moods = keys ? MOODS.filter((m) => keys.includes(m.key)) : MOODS;
  return (
    <View style={kit.moodGrid}>
      {moods.map((m) => (
        <Press
          key={m.key}
          onPress={() => onChange(m.key)}
          accessibilityLabel={moodLabel(m.key)}
          accessibilityState={{ selected: value === m.key }}
          style={[kit.mood, moods.length > 5 && { width: "23%" }, value === m.key && kit.moodOn]}
        >
          <Face mood={m.key} size={42} />
          <Text style={kit.moodLabel} numberOfLines={1}>{moodLabel(m.key)}</Text>
        </Press>
      ))}
    </View>
  );
}

// Seven days with a dot (or an emoji) under days that have something.
export function WeekStrip({
  selected, onSelect, marks,
}: {
  selected: Date;
  onSelect: (d: Date) => void;
  marks: (d: Date) => string | boolean;
}) {
  const today = new Date();
  return (
    <View style={kit.weekRow}>
      {weekDays(selected).map((d) => {
        const on = sameDay(d, selected);
        const mark = marks(d);
        return (
          <TouchableOpacity
            key={d.toDateString()}
            onPress={() => onSelect(d)}
            accessibilityRole="button"
            accessibilityLabel={`${dayLabel(d, today)}${mark ? tr(", has items", ", con impegni") : ""}`}
            accessibilityState={{ selected: on }}
            style={[kit.weekDay, on && kit.weekDayOn]}
          >
            <Text style={[kit.weekName, on && kit.weekTextOn]}>{d.toLocaleDateString(locale(), { weekday: "short" })}</Text>
            <Text style={[kit.weekNum, on && kit.weekTextOn, sameDay(d, today) && !on && { color: colors.accent }]}>{d.getDate()}</Text>
            {typeof mark === "string" ? <Text style={kit.weekEmoji}>{mark}</Text> : <View style={[kit.dot, !mark && { opacity: 0 }, on && { backgroundColor: colors.onAccent }]} />}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function MonthGrid({
  month, selected, onSelect, onMonth, marks,
}: {
  month: Date;
  selected: Date;
  onSelect: (d: Date) => void;
  onMonth: (d: Date) => void;
  // How many things a day has, or one colour per kind of thing.
  marks: (d: Date) => number | string[];
}) {
  const days = monthGrid(month.getFullYear(), month.getMonth());
  const today = new Date();
  return (
    <View>
      <View style={kit.monthHead}>
        <TouchableOpacity onPress={() => onMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} accessibilityRole="button" accessibilityLabel={tr("Previous month", "Mese precedente")} style={kit.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={kit.monthTitle} accessibilityRole="header">{month.toLocaleDateString(locale(), { month: "long", year: "numeric" })}</Text>
        <TouchableOpacity onPress={() => onMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} accessibilityRole="button" accessibilityLabel={tr("Next month", "Mese successivo")} style={kit.iconBtn}>
          <Ionicons name="chevron-forward" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>
      <View style={kit.gridRow}>
        {weekDays(today).map((d) => (
          <Text key={d.getDay()} style={kit.gridHead}>{d.toLocaleDateString(locale(), { weekday: "narrow" })}</Text>
        ))}
      </View>
      <View style={kit.grid}>
        {days.map((d) => {
          const inMonth = d.getMonth() === month.getMonth();
          const on = sameDay(d, selected);
          const mark = marks(d);
          const dots = typeof mark === "number" ? (mark ? [colors.accent] : []) : mark;
          return (
            <TouchableOpacity
              key={d.toDateString()}
              onPress={() => onSelect(d)}
              accessibilityRole="button"
              accessibilityLabel={`${d.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" })}${dots.length ? tr(", has items", ", con impegni") : ""}`}
              accessibilityState={{ selected: on }}
              style={[kit.cell, on && kit.cellOn]}
            >
              <Text style={[kit.cellText, !inMonth && { color: colors.textMuted }, sameDay(d, today) && !on && { color: colors.accent, fontWeight: "700" }, on && { color: colors.onAccent }]}>
                {d.getDate()}
              </Text>
              <View style={kit.dots}>{dots.map((c) => <View key={c} style={[kit.dot, { backgroundColor: on ? colors.onAccent : c }]} />)}</View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

// A timer that counts by the clock, so a locked screen does not stop it. It
// ends with a short buzz, no sound.
export function StepTimer({ minutes, onFinish }: { minutes: number; onFinish?: () => void }) {
  const [endAt, setEndAt] = useState<number | null>(null);
  const [left, setLeft] = useState(minutes * 60);
  const finished = useRef(false);
  // A new length resets the timer during render, not in an effect (no extra render pass).
  const [forMinutes, setForMinutes] = useState(minutes);
  if (forMinutes !== minutes) {
    setForMinutes(minutes);
    setEndAt(null);
    setLeft(minutes * 60);
  }

  useEffect(() => {
    if (endAt === null) return;
    const tick = setInterval(() => {
      const s = Math.max(0, Math.round((endAt - Date.now()) / 1000));
      setLeft(s);
      if (s === 0 && !finished.current) {
        finished.current = true;
        setEndAt(null);
        Vibration.vibrate(250);
        onFinish?.();
      }
    }, 250);
    return () => clearInterval(tick);
  }, [endAt, onFinish]);

  const running = endAt !== null;
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  return (
    <View style={kit.timer}>
      <View style={kit.timerIcon}><Ionicons name="timer-outline" size={26} color={colors.accent} /></View>
      <View style={{ flex: 1 }}>
        <Text style={kit.timerText} accessibilityLiveRegion="polite">{left === 0 ? tr("Time's up", "Tempo scaduto") : `${mm}:${ss}`}</Text>
        <Text style={kit.timerHint}>{running ? tr("Time left", "Tempo rimasto") : left === 0 ? tr("Stop or keep going, both are fine.", "Fermati o continua, va bene comunque.") : `${minutes} min`}</Text>
      </View>
      <TouchableOpacity
        onPress={() => {
          if (running) { setLeft(Math.max(0, Math.round((endAt - Date.now()) / 1000))); setEndAt(null); }
          else { finished.current = false; setEndAt(Date.now() + (left === 0 ? minutes * 60 : left) * 1000); }
        }}
        accessibilityRole="button"
        accessibilityLabel={running ? tr("Pause timer", "Ferma il timer") : tr("Start timer", "Avvia il timer")}
        style={kit.timerBtn}
      >
        <Ionicons name={running ? "pause" : "play"} size={26} color={colors.onAccent} />
      </TouchableOpacity>
    </View>
  );
}

export interface Schedule {
  dueAt: number | null;
  repeat: Repeat;
  remind: boolean;
}

const TIMES = [9, 13, 18];

function withTime(day: Date, hour: number, minute = 0): number {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime();
}

// Day, time, repeat and reminder for a task. No time means "sort later".
export function ScheduleFields({ value, onChange }: { value: Schedule; onChange: (v: Schedule) => void }) {
  const now = new Date();
  const due = value.dueAt !== null ? new Date(value.dueAt) : null;
  const [picking, setPicking] = useState(false);
  const [month, setMonth] = useState(startOfDay(due ?? now));
  const [typed, setTyped] = useState("");

  const setDay = (day: Date | null) => {
    setPicking(false);
    if (!day) return onChange({ ...value, dueAt: null, repeat: "never" });
    onChange({ ...value, dueAt: withTime(day, due ? due.getHours() : 9, due ? due.getMinutes() : 0) });
  };
  const setClock = (hour: number, minute = 0) => onChange({ ...value, dueAt: withTime(due ?? now, hour, minute) });

  const days: { label: string; day: Date | null }[] = [
    { label: tr("Sort later", "Più tardi"), day: null },
    { label: tr("Today", "Oggi"), day: now },
    { label: tr("Tomorrow", "Domani"), day: addDays(now, 1) },
    { label: tr("Next week", "Prossima settimana"), day: addDays(now, 7) },
  ];

  return (
    <View style={{ gap: spacing.md }}>
      <Text style={kit.fieldLabel}>{tr("Day", "Giorno")}</Text>
      <View style={kit.chips}>
        {days.map((d) => (
          <Chip key={d.label} label={d.label} selected={d.day ? !!due && sameDay(due, d.day) : !due} onPress={() => setDay(d.day)} />
        ))}
        <Chip label={due && !days.some((d) => d.day && sameDay(due, d.day)) ? dayLabel(due) : tr("Pick a day", "Scegli un giorno")} selected={picking} onPress={() => setPicking((p) => !p)} />
      </View>
      {picking && (
        <Card>
          <MonthGrid month={month} selected={due ?? now} onMonth={setMonth} onSelect={(d) => setDay(d)} marks={() => 0} />
        </Card>
      )}
      {due && (
        <>
          <Text style={kit.fieldLabel}>{tr("Time", "Ora")}</Text>
          <View style={kit.chips}>
            {TIMES.map((h) => (
              <Chip key={h} label={timeLabel(new Date(2000, 0, 1, h))} selected={due.getHours() === h && due.getMinutes() === 0} onPress={() => setClock(h)} />
            ))}
            <TextInput
              value={typed}
              onChangeText={(t) => {
                setTyped(t);
                const m = /^(\d{1,2})[:.](\d{2})$/.exec(t.trim());
                if (m && Number(m[1]) < 24 && Number(m[2]) < 60) setClock(Number(m[1]), Number(m[2]));
              }}
              placeholder="hh:mm"
              placeholderTextColor={colors.textPlaceholder}
              keyboardType="numbers-and-punctuation"
              accessibilityLabel={tr("Type a time, for example 18:30", "Scrivi un orario, per esempio 18:30")}
              style={kit.timeInput}
              maxLength={5}
            />
          </View>
          <Text style={kit.summary}>{dayLabel(due)} · {timeLabel(due)}</Text>
          <Text style={kit.fieldLabel}>{tr("Repeat", "Ripeti")}</Text>
          <View style={kit.chips}>
            {REPEATS.map((r) => (
              <Chip key={r} label={repeatLabel(r)} selected={value.repeat === r} onPress={() => onChange({ ...value, repeat: r })} />
            ))}
          </View>
          <View style={kit.switchRow}>
            <Text style={kit.switchLabel}>{tr("Remind me at this time", "Ricordamelo a quest'ora")}</Text>
            <Switch
              value={value.remind}
              onValueChange={(remind) => onChange({ ...value, remind })}
              trackColor={{ true: colors.accent, false: colors.border }}
              accessibilityLabel={tr("Remind me at this time", "Ricordamelo a quest'ora")}
            />
          </View>
        </>
      )}
    </View>
  );
}

export const kit = StyleSheet.create({
  card: { borderRadius: radii.xl, padding: spacing.xl, backgroundColor: colors.surface, ...shadow.sm },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.xl, marginBottom: spacing.sm },
  sectionTitle: { ...typography.headline, color: colors.textPrimary },
  sectionAction: { minHeight: 48, justifyContent: "center", paddingHorizontal: spacing.sm },
  link: { ...typography.subheadline, color: colors.accent, fontWeight: "600" },
  button: {
    minHeight: 58,
    borderRadius: 29,
    paddingHorizontal: spacing.xl,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  primary: { backgroundColor: colors.accent, ...shadow.md },
  secondary: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.accentSoft },
  sun: { backgroundColor: colors.sun, ...shadow.md },
  quiet: { backgroundColor: "transparent", minHeight: 48 },
  danger: { backgroundColor: "transparent", minHeight: 48 },
  disabled: { opacity: 0.45 },
  buttonText: { ...typography.button, fontWeight: "700", textAlign: "center", flexShrink: 1 },
  chip: {
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: 24,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.accentSoft,
    justifyContent: "center",
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { ...typography.subheadline, color: colors.textPrimary, fontWeight: "600" },
  chipTextOn: { color: colors.onAccent },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, alignItems: "center" },
  moodGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: spacing.sm },
  mood: { width: "19%", minHeight: 74, alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 20 },
  moodOn: { backgroundColor: colors.accentMuted },
  moodLabel: { ...typography.caption, color: colors.textPrimary, fontWeight: "600" },
  weekRow: { flexDirection: "row", gap: 4 },
  weekDay: { flex: 1, alignItems: "center", paddingVertical: spacing.sm, borderRadius: radii.lg, minHeight: 64, gap: 2 },
  weekDayOn: { backgroundColor: colors.accent },
  weekName: { ...typography.caption, color: colors.textMuted, fontWeight: "600" },
  weekNum: { ...typography.headline, color: colors.textPrimary },
  weekTextOn: { color: colors.onAccent },
  weekEmoji: { fontSize: 14, lineHeight: 16 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.accent, marginTop: 4 },
  dots: { flexDirection: "row", gap: 3, height: 10 },
  monthHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.sm },
  monthTitle: { ...typography.headline, color: colors.textPrimary },
  iconBtn: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  gridRow: { flexDirection: "row" },
  gridHead: { flex: 1, textAlign: "center", ...typography.caption, color: colors.textMuted, fontWeight: "600", marginBottom: 4 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: `${100 / 7}%`, height: 50, alignItems: "center", justifyContent: "center", borderRadius: radii.md },
  cellOn: { backgroundColor: colors.accent },
  cellText: { ...typography.callout, color: colors.textPrimary },
  timer: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radii.xl, padding: spacing.lg, ...shadow.sm },
  timerIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.accentMuted, alignItems: "center", justifyContent: "center" },
  timerText: { fontSize: 34, fontFamily: fonts.display, fontWeight: "700", color: colors.textPrimary, fontVariant: ["tabular-nums"] },
  timerHint: { ...typography.footnote, color: colors.textSecondary },
  timerBtn: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  fieldLabel: { ...typography.footnote, color: colors.textSecondary, fontWeight: "600" },
  timeInput: {
    minHeight: 48,
    minWidth: 84,
    paddingHorizontal: 12,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.textPrimary,
    backgroundColor: colors.field,
    ...typography.subheadline,
  },
  summary: { ...typography.callout, color: colors.accent, fontWeight: "600" },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
  switchLabel: { ...typography.body, color: colors.textPrimary, flex: 1 },
  input: {
    minHeight: 56,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.field,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.textPrimary,
    ...typography.body,
  },
  screenPad: { padding: spacing.xxl, paddingBottom: 120 },
  h1: { ...typography.title1, color: colors.textPrimary },
  sub: { ...typography.subheadline, color: colors.textSecondary, marginTop: 4 },
  body: { ...typography.body, color: colors.textPrimary },
  muted: { ...typography.footnote, color: colors.textMuted },
  hero: { borderRadius: radii.xxl, padding: 22, gap: spacing.md, ...shadow.lg },
  heroEyebrow: { ...typography.subheadline, color: "#E3F2ED" },
  heroTitle: { ...typography.title2, fontSize: 25, lineHeight: 30, color: "#FFFFFF" },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.glassBorder, ...shadow.sm },
  topBar: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 48 },
  topTitle: { ...typography.subheadline, color: colors.textMuted, fontWeight: "600", flex: 1 },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: spacing.lg, paddingVertical: 10, borderRadius: radii.lg, backgroundColor: colors.surface, ...shadow.sm },
  rowTitle: { ...typography.headline, color: colors.textPrimary },
  bubble: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.accentMuted, alignItems: "center", justifyContent: "center" },
  toggle: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  segment: { flexDirection: "row", gap: 4, padding: 4, borderRadius: 28, backgroundColor: colors.glass },
  segmentItem: { flex: 1, minHeight: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
});
