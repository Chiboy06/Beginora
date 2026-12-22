// Focus: one step, one ring, one button. The clock keeps time while the phone
// is locked; stopping early costs nothing.

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, Vibration, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { v4 as uuid } from "uuid";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Card, Chip, StepTimer, TopBar, kit } from "../../components/Kit";
import { FocusRing } from "../../components/Water";
import { GlassScreen } from "../../components/GlassSurface";
import { useTaskStore } from "../../lib/store/task-store";
import { prefs } from "../../lib/store/prefs";
import { logFinished } from "../../lib/storage/database";
import { FOCUS_DURATION_SECONDS, formatFocusTime, getRemainingSeconds } from "../../lib/ai/focus-timer";
import { detectFocusSignal, type FocusSignal } from "../../lib/focus/detection-engine";
import { tr } from "../../lib/ui/tr";
import { colors, fonts, spacing } from "../../lib/theme";

const LENGTHS = [5, 10, 15, 25];

// Focus without a task: pick a length, name it if you like, and start.
function FreeFocus({ initialMinutes }: { initialMinutes: number }) {
  const [minutes, setMinutes] = useState(initialMinutes);
  const [what, setWhat] = useState("");
  const [ended, setEnded] = useState(false);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const onFinish = useCallback(() => {
    setEnded(true);
    void logFinished({ id: uuid(), kind: "focus", title: tr("Focus time", "Tempo di concentrazione"), at: Date.now() }).catch(() => {});
  }, []);
  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.lg, paddingTop: insets.top + spacing.md }]} keyboardShouldPersistTaps="handled">
        <TopBar title={tr("Focus", "Concentrazione")} onBack={() => router.back()} />
        <Text style={kit.h1} accessibilityRole="header">{tr("What would you like to work on?", "Su cosa vuoi lavorare?")}</Text>
        <TextInput
          value={what}
          onChangeText={setWhat}
          placeholder={tr("e.g. Read the first page", "es. Leggere la prima pagina")}
          placeholderTextColor={colors.textPlaceholder}
          style={kit.input}
          accessibilityLabel={tr("What you will work on", "Su cosa lavorerai")}
        />
        <View style={kit.chips}>
          {LENGTHS.map((m) => <Chip key={m} label={`${m} min`} selected={minutes === m} onPress={() => { setMinutes(m); setEnded(false); }} />)}
        </View>
        <StepTimer minutes={minutes} onFinish={onFinish} />
        {ended && (
          <View style={{ gap: spacing.sm }}>
            <Text style={kit.body}>{tr(`Your ${minutes} minutes are up. Rest, keep going, or stop here.`, `I tuoi ${minutes} minuti sono finiti. Riposa, continua o fermati.`)}</Text>
            <Button label={tr("Rest for 30 seconds", "Pausa di 30 secondi")} kind="secondary" onPress={() => router.push("/rest")} />
            <Button label={tr("Finish for now", "Finisci per ora")} kind="quiet" onPress={() => router.back()} />
          </View>
        )}
      </ScrollView>
    </GlassScreen>
  );
}

export default function FocusScreen() {
  const { id = "", minutes: minutesParam } = useLocalSearchParams<{ id: string; minutes?: string }>();
  const lengthMinutes = LENGTHS.includes(Number(minutesParam)) ? Number(minutesParam) : FOCUS_DURATION_SECONDS / 60;
  if (!id) return <FreeFocus initialMinutes={lengthMinutes === 5 ? 10 : lengthMinutes} />;
  return <TaskFocus id={id} lengthSeconds={lengthMinutes * 60} />;
}

function TaskFocus({ id, lengthSeconds }: { id: string; lengthSeconds: number }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const task = useTaskStore((s) => s.tasks.find((item) => item.id === id));
  const setStatusWithOutcome = useTaskStore((s) => s.setStatusWithOutcome);

  const [remaining, setRemaining] = useState(lengthSeconds);
  const [running, setRunning] = useState(true);
  const [signal, setSignal] = useState<FocusSignal>({ kind: "none" });
  const [signalDismissed, setSignalDismissed] = useState(false);

  const endAt = useRef<number | null>(null);
  const activeStartedAt = useRef(0);
  // Ref mirrors state so runDetection always reads the current value,
  // avoiding the stale-closure problem with async callbacks inside effects.
  const extensionCountRef = useRef(0);

  const runDetection = useCallback(async (count: number) => {
    if (!task) return;
    const result = await detectFocusSignal({
      taskId: task.id,
      activeStartedAt: activeStartedAt.current,
      extensionCount: count,
    });
    if (result.kind !== "none") {
      setSignal(result);
      setSignalDismissed(false);
    }
  }, [task]);

  useEffect(() => {
    if (activeStartedAt.current === 0) activeStartedAt.current = Date.now();
    if (endAt.current === null) {
      endAt.current = Date.now() + lengthSeconds * 1000;
    }
    if (!running) return;
    const interval = setInterval(() => {
      const deadline = endAt.current;
      if (deadline === null) return;
      const next = getRemainingSeconds(deadline);
      setRemaining(next);
      if (next === 0) {
        setRunning(false);
        Vibration.vibrate(250);
        runDetection(extensionCountRef.current);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [running, runDetection, lengthSeconds]);

  const [busy, setBusy] = useState(false);

  // Done: this step is finished, whatever the clock says.
  const finish = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const last = await useTaskStore.getState().finishStep(id);
      if (prefs.celebrate) router.replace({ pathname: "/task/done", params: { id, last: last ? "1" : "0" } });
      else router.dismissTo("/");
    } catch {
      Alert.alert(tr("That didn't save", "Non salvato"), tr("Please try again in a moment.", "Riprova tra un momento."));
      setBusy(false);
    }
  };

  const stopForNow = async () => {
    try {
      if (task) await setStatusWithOutcome(task.id, "pending", "stopped");
    } catch {
      // Stopping must always work; the task is unchanged.
    }
    router.back();
  };

  const toggleTimer = () => {
    if (running) {
      setRunning(false);
      return;
    }
    if (remaining > 0) {
      endAt.current = Date.now() + remaining * 1000;
    } else {
      // Extension — add another 5 minutes and run detection
      endAt.current = Date.now() + lengthSeconds * 1000;
      setRemaining(lengthSeconds);
      const next = extensionCountRef.current + 1;
      extensionCountRef.current = next;
      runDetection(next);
    }
    setRunning(true);
  };

  const displayTime = formatFocusTime(remaining);
  const showNudge = signal.kind !== "none" && !signalDismissed;

  if (!task) {
    return (
      <GlassScreen>
        <View style={styles.center}>
          <Text style={kit.body}>{tr("This task isn't available.", "Questa attività non è disponibile.")}</Text>
          <Button label={tr("Go back", "Indietro")} kind="quiet" onPress={() => router.back()} />
        </View>
      </GlassScreen>
    );
  }

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[styles.body, { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.lg }]}>
        <TopBar title={task.title} onBack={() => void stopForNow()} />
        <View style={styles.middle}>
          <FocusRing part={1 - remaining / lengthSeconds} running={running}>
            <Text style={styles.timer} accessibilityLabel={tr(`${displayTime} remaining`, `${displayTime} rimasti`)}>{displayTime}</Text>
          </FocusRing>
          <Text style={[kit.h1, styles.text]} accessibilityRole="header">{task.firstAction ?? tr("Begin with one small action.", "Comincia con una piccola azione.")}</Text>
          <Text style={[kit.body, styles.text]}>
            {remaining === 0
              ? tr("Time is up. Go on, finish, or stop here. All three are fine.", "Tempo scaduto. Continua, finisci o fermati. Vanno bene tutte e tre.")
              : tr("That is all you are doing right now.", "È tutto quello che devi fare adesso.")}
          </Text>
        </View>
        {showNudge && (
          <Card style={{ gap: 4 }}>
            <Text style={kit.rowTitle}>{signal.message}</Text>
            <Text style={kit.muted}>{signal.suggestion}</Text>
            <Button label={tr("Got it", "Ok")} kind="quiet" onPress={() => setSignalDismissed(true)} />
          </Card>
        )}
        <Button label={tr("Done", "Fatto")} onPress={() => void finish()} disabled={busy} />
        <Button
          label={remaining === 0 ? tr(`Another ${lengthSeconds / 60} minutes`, `Altri ${lengthSeconds / 60} minuti`) : running ? tr("Pause", "Pausa") : tr("Carry on", "Riprendi")}
          kind="quiet"
          onPress={toggleTimer}
        />
        <Button label={tr("Stop for now", "Per ora basta")} kind="quiet" onPress={() => void stopForNow()} />
      </ScrollView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, paddingHorizontal: spacing.xxl, gap: spacing.sm },
  middle: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.lg, paddingVertical: spacing.lg },
  timer: { fontFamily: fonts.display, fontWeight: "700", fontSize: 64, color: colors.textPrimary, fontVariant: ["tabular-nums"] },
  text: { textAlign: "center" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl },
});
