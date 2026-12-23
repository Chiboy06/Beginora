import { Stack, useRouter, type ErrorBoundaryProps } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState, useEffect, useRef } from "react";
import {
  View,
  ActivityIndicator,
  Text,
  StyleSheet,
  Alert,
  AppState,
  Platform,
  NativeEventEmitter,
  NativeModules,
  Linking,
} from "react-native";
import * as SplashScreen from "expo-splash-screen";
import * as Network from "expo-network";
import * as Notifications from "expo-notifications";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useChatStore } from "../lib/store/chat-store";
import { useTaskStore } from "../lib/store/task-store";
import { useOnboardingStore } from "../lib/store/onboarding-store";
import { prefs } from "../lib/store/prefs";
import { unloadEmbeddingModel, isEmbeddingLoaded } from "../lib/llm/embed-engine";
import { runImports } from "../lib/documents/importer";
import { startBeginoraService, stopBeginoraService } from "../lib/native/vesta-service";
import { disableMcpServer } from "../lib/mcp/mcp-lifecycle";
import { applyDownloadedAppUpdate, checkForAppUpdate } from "../lib/updates/update-service";
import { STARTUP_READY_TIMEOUT_MS, startStartupTask, waitForStartupTasks } from "../lib/startup/startup-readiness";
import { createNativeSplashHideController } from "../lib/startup/native-splash";
import { startTelegramBot, stopTelegramBot } from "../lib/telegram/telegram-runner";
import { setCheckInsScheduled } from "../lib/focus/background-check-ins";
import { smsUrl } from "../lib/native/communication";
import { Button, kit } from "../components/Kit";
import { SwipeBack } from "../components/SwipeBack";
import { tr, tx } from "../lib/ui/tr";
import { colors, fonts, isDark, spacing, typography } from "../lib/theme";

// Keep Expo's default first-frame splash dismissal. A module-level manual hold
// can strand the user on the native splash if this tree fails before mounting.

// Anything a screen throws lands here instead of closing the app.
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => console.error("[screen]", error), [error]);
  return (
    <View style={styles.splash}>
      <View style={{ gap: spacing.md, alignSelf: "stretch" }}>
        <Text style={kit.h1} accessibilityRole="header">{tr("This screen stopped", "Questa schermata si è fermata")}</Text>
        <Text style={kit.body}>{tr("Your tasks and notes are safe on this phone.", "Le tue attività e note sono al sicuro su questo telefono.")}</Text>
        <Button label={tr("Try again", "Riprova")} onPress={() => void retry()} />
        <Text style={kit.muted}>{error.message}</Text>
      </View>
    </View>
  );
}

export default function RootLayout() {
  const router = useRouter();
  const init = useChatStore((s) => s.init);
  useChatStore((s) => s.language); // titles follow the language
  const loadTasks = useTaskStore((s) => s.loadTasks);
  const onboardingDone = useOnboardingStore((s) => s.done);
  const modelLoaded = useChatStore((s) => s.modelLoaded);
  const [ready, setReady] = useState(false);
  const splashHide = useRef<ReturnType<typeof createNativeSplashHideController> | null>(null);
  if (splashHide.current === null) {
    splashHide.current = createNativeSplashHideController(
      () => SplashScreen.hideAsync(),
      (attempt, maxAttempts) => {
        console.warn(`[startup] native splash hide failed (attempt ${attempt}/${maxAttempts})`);
      },
    );
  }

  // Effects run after the first React commit, regardless of whether startup
  // readiness has already advanced beyond the transient loading view.
  useEffect(() => {
    void splashHide.current?.();
  }, []);

  useEffect(() => {
    let mounted = true;
    const startupWork = Promise.all([
      startStartupTask(init, (err) => console.error("Chat init failed:", err)),
      startStartupTask(loadTasks, (err) => console.error("Task load failed:", err)),
    ]);
    void waitForStartupTasks(startupWork, STARTUP_READY_TIMEOUT_MS).then((result) => {
      if (!mounted) return;
      if (result === "timed_out") {
        console.warn("[startup] showing the app while local initialization continues");
      } else {
        console.info("[startup] local initialization finished");
      }
      setReady(true);
    });
    // MCP is deliberately unavailable; shutting down any legacy server is
    // useful cleanup, but must not gate the task/chat UI.
    void startStartupTask(disableMcpServer, (err) => console.warn("Legacy MCP shutdown failed:", err));
    return () => { mounted = false; };
  }, [init, loadTasks]);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    if (modelLoaded && prefs.keepModelInBackground) {
      startBeginoraService().catch((err) => console.warn("Background model service not started:", err));
    } else {
      stopBeginoraService().catch(() => {});
    }
  }, [modelLoaded]);

  // Files that were still being read when the app closed carry on.
  useEffect(() => {
    if (ready) void runImports();
  }, [ready]);

  // Release embedding model RAM when backgrounded — reloads lazily on next use
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") unloadEmbeddingModel().catch(() => {});
      if (state === "active") void runImports();
    });
    return () => sub.remove();
  }, []);

  // Android low-memory: release only the cheap-to-rebuild embedding context
  useEffect(() => {
    const mod = NativeModules.SystemActionsModule;
    if (!mod) return;
    const emitter = new NativeEventEmitter(mod);
    const sub = emitter.addListener("memoryWarning", (level: unknown) => {
      if (isEmbeddingLoaded()) {
        console.log(`[MemoryPressure] releasing embed context (trim level ${String(level)})`);
      }
      unloadEmbeddingModel().catch(() => {});
    });
    return () => sub.remove();
  }, []);

  // Opt-in agent features. Neither may block or crash the app shell.
  useEffect(() => {
    if (!ready || !onboardingDone) return;
    void startTelegramBot().catch((err) => console.warn("Telegram bot not started:", err));
    if (prefs.checkInsEnabled) {
      void setCheckInsScheduled(true).catch((err) => console.warn("Check-ins not scheduled:", err));
    }
    return () => stopTelegramBot();
  }, [ready, onboardingDone]);

  useEffect(() => {
    if (!ready || !onboardingDone) return;
    let lastHandledId: string | null = null;
    const openFromNotification = (response: Notifications.NotificationResponse) => {
      const request = response.notification.request;
      if (request.identifier === lastHandledId) return;
      lastHandledId = request.identifier;
      const data = request.content.data ?? {};
      if (data.kind === "task" && typeof data.taskId === "string") {
        router.push({ pathname: "/task/[id]", params: { id: data.taskId } });
      } else if (data.kind === "mood_checkin") {
        router.push("/journal/new");
      } else if (data.kind === "weekly_plan") {
        router.push("/weekly-plan");
      } else if (data.kind === "appointment") {
        router.push("/calendar");
      } else if (data.kind === "sms" && typeof data.to === "string") {
        // Scheduled text: open the ready-written message; the user taps send.
        void Linking.openURL(smsUrl(data.to, typeof data.body === "string" ? data.body : "")).catch(() => {});
      }
      void Notifications.clearLastNotificationResponseAsync().catch(() => {});
    };

    const subscription = Notifications.addNotificationResponseReceivedListener(openFromNotification);
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) openFromNotification(response);
    }).catch(() => {});
    return () => subscription.remove();
  }, [ready, onboardingDone, router]);

  // When internet connectivity appears, silently check/download compatible
  // EAS updates. Applying one always requires an explicit restart choice.
  useEffect(() => {
    if (!ready || !onboardingDone || __DEV__) return;
    let alive = true;
    let checking = false;
    let promptShown = false;
    let lastAttempt = 0;

    const checkWhenOnline = async (networkState?: Network.NetworkState) => {
      if (!alive || checking || promptShown || Date.now() - lastAttempt < 60_000) return;
      try {
        const state = networkState ?? await Network.getNetworkStateAsync();
        if (state.isConnected !== true || state.isInternetReachable === false) return;
        checking = true;
        lastAttempt = Date.now();
        const result = await checkForAppUpdate();
        if (!alive || result.status !== "update_ready") return;
        promptShown = true;
        Alert.alert(
          tr("Beginora update ready", "Aggiornamento pronto"),
          tx("{0} Your local tasks and plans stay on this device.", result.message),
          [
            { text: tr("Later", "Più tardi"), style: "cancel" },
            {
              text: tr("Restart now", "Riavvia ora"),
              onPress: () => { void applyDownloadedAppUpdate().catch(() => Alert.alert(tx("Update"), tx("Could not restart into the downloaded update."))); },
            },
          ],
        );
      } catch {
        // A connectivity transition or update check must never block the app.
      } finally {
        checking = false;
      }
    };

    const networkSub = Network.addNetworkStateListener((state) => { void checkWhenOnline(state); });
    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") void checkWhenOnline();
    });
    void checkWhenOnline();
    return () => {
      alive = false;
      networkSub.remove();
      appStateSub.remove();
    };
  }, [ready, onboardingDone]);

  if (!ready) {
    return (
      <View
        style={styles.splash}
      >
        <StatusBar style={isDark ? "light" : "dark"} />
        <View style={styles.splashInner}>
          <Text style={styles.splashWordmark}>Beginora</Text>
          <Text style={styles.splashTagline}>{tr("Getting your tasks ready…", "Preparo le tue attività…")}</Text>
          <ActivityIndicator size="large" color={colors.accent} style={styles.splashSpinner} />
        </View>
      </View>
    );
  }

  // The root layout must ALWAYS mount a navigator. Returning a bare <Redirect>
  // here (no Stack/Slot) means Expo Router can never complete the redirect, so
  // on a fresh install it remounts RootLayout forever and the startup spinner
  // blinks. Gate screens with Stack.Protected instead.
  return (
    <SafeAreaProvider>
      <StatusBar style={isDark ? "light" : "dark"} />
      <SwipeBack>
      <Stack
        screenOptions={{
          animation: "slide_from_right",
          headerStyle: { backgroundColor: colors.gradientTop },
          headerTintColor: colors.textPrimary,
          headerTitleStyle: { fontFamily: fonts.body, fontWeight: "600", fontSize: 17 },
          headerBackButtonDisplayMode: "minimal",
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        {/* First run: onboarding is the only reachable screen until it is completed. */}
        <Stack.Protected guard={!onboardingDone}>
          <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        </Stack.Protected>

        {/* Everything else is available once onboarding is done. */}
        <Stack.Protected guard={onboardingDone}>
          {/* Tab navigator — primary navigation */}
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="chat" options={{ headerShown: false }} />

          {/* Task screens */}
          <Stack.Screen name="task/new" options={{ title: tr("New Task", "Nuova attività"), presentation: "modal" }} />
          <Stack.Screen name="task/[id]" options={{ title: tr("Task", "Attività") }} />
          <Stack.Screen name="task/focus" options={{ headerShown: false }} />
          <Stack.Screen name="task/done" options={{ headerShown: false, animation: "fade" }} />
          <Stack.Screen name="task/all" options={{ title: tr("All tasks", "Tutte le attività") }} />
          <Stack.Screen name="rest" options={{ headerShown: false, animation: "fade" }} />
          <Stack.Screen name="you" options={{ headerShown: false }} />
          <Stack.Screen name="moods" options={{ title: tr("My month in faces", "Il mio mese in faccine") }} />
          <Stack.Screen name="noticed" options={{ title: tr("What I noticed", "Cosa ho notato") }} />
          <Stack.Screen name="goal" options={{ title: tr("Goal", "Obiettivo") }} />
          <Stack.Screen name="calendar" options={{ title: tr("Calendar preparation", "Prepara il calendario"), presentation: "modal" }} />
          <Stack.Screen name="appointment/new" options={{ title: tr("Add appointment", "Nuovo appuntamento"), presentation: "modal" }} />
          <Stack.Screen name="email" options={{ title: tr("Email draft", "Bozza email"), presentation: "modal" }} />
          <Stack.Screen name="capture" options={{ headerShown: false, presentation: "transparentModal", animation: "fade" }} />
          <Stack.Screen name="quick" options={{ title: tr("New task", "Nuova attività"), presentation: "modal" }} />
          <Stack.Screen name="task/edit" options={{ title: tr("Edit task", "Modifica attività"), presentation: "modal" }} />
          <Stack.Screen name="reset" options={{ title: tr("Reset my day", "Riparti da oggi") }} />
          <Stack.Screen name="goals" options={{ title: tr("My goals", "I miei obiettivi") }} />
          <Stack.Screen name="weekly-plan" options={{ title: tr("Plan my week", "Pianifica la settimana") }} />

          {/* Routines, mood and journal */}
          <Stack.Screen name="routines/index" options={{ title: tr("Routines", "Routine") }} />
          <Stack.Screen name="routines/[id]" options={{ title: tr("Routine", "Routine") }} />
          <Stack.Screen name="journal/index" options={{ title: tr("Mood & journal", "Umore e diario") }} />
          <Stack.Screen name="journal/talk" options={{ title: tr("Journal", "Diario") }} />
          <Stack.Screen name="journal/new" options={{ title: tr("Journal entry", "Pagina di diario"), presentation: "modal" }} />
          <Stack.Screen name="study/timetable" options={{ title: tr("Timetable", "Orario") }} />
          <Stack.Screen name="study/courses" options={{ title: tr("Courses", "Corsi") }} />
          <Stack.Screen name="study/course" options={{ title: tr("Course", "Corso") }} />
          <Stack.Screen name="study/event" options={{ title: tr("Block", "Blocco") }} />
          <Stack.Screen name="study/import" options={{ title: tr("Add timetable", "Aggiungi orario") }} />
          <Stack.Screen name="study/day-types" options={{ title: tr("Day types", "Tipi di giornata") }} />
          <Stack.Screen name="study/plan" options={{ title: tr("Exam plan", "Piano esami") }} />
          <Stack.Screen name="study/note" options={{ title: tr("Note", "Appunto") }} />
          <Stack.Screen name="study/tutor" options={{ title: tr("Walk-through", "Spiegazione guidata") }} />
          <Stack.Screen name="study/cards" options={{ title: tr("Flashcards", "Schede") }} />
          <Stack.Screen name="study/practice" options={{ title: tr("Practice", "Esercizi") }} />
          <Stack.Screen name="study/review" options={{ title: tr("Mistakes to retry", "Errori da riprovare") }} />
          <Stack.Screen name="study/settings" options={{ title: tr("Study settings", "Impostazioni studio") }} />
          <Stack.Screen name="study/chat" options={{ title: tr("Course chat", "Chat del corso") }} />
          <Stack.Screen name="study/reader" options={{ title: tr("Reader", "Lettore") }} />
          <Stack.Screen name="study/quiz" options={{ title: tr("Quiz", "Quiz") }} />
          <Stack.Screen name="study/calendar-import" options={{ title: tr("Import from calendar", "Importa dal calendario") }} />

          {/* Settings: a short list, then one page each */}
          <Stack.Screen name="guide" options={{ title: tr("How to use Beginora", "Come usare Beginora") }} />
          <Stack.Screen name="settings/index" options={{ title: tr("Settings", "Impostazioni") }} />
          <Stack.Screen name="settings/assistant" options={{ title: tr("Assistant", "Assistente") }} />
          <Stack.Screen name="settings/connections" options={{ title: tr("Connections", "Collegamenti") }} />
          <Stack.Screen name="settings/nudges" options={{ title: tr("Reminders and nudges", "Promemoria e avvisi") }} />
          <Stack.Screen name="settings/privacy" options={{ title: tr("Privacy and backup", "Privacy e backup") }} />
          <Stack.Screen name="settings/advanced" options={{ title: tr("Advanced", "Avanzate") }} />
          <Stack.Screen name="settings/policy" options={{ title: tr("Privacy policy", "Informativa sulla privacy") }} />
          <Stack.Screen name="settings/licences" options={{ title: tr("Open source licences", "Licenze open source") }} />

          {/* Utility screens */}
          <Stack.Screen name="connectors" options={{ title: tr("Permissions", "Permessi") }} />
          <Stack.Screen name="history" options={{ title: tr("Conversations", "Conversazioni") }} />
          <Stack.Screen name="models" options={{ title: tr("Models", "Modelli") }} />
          <Stack.Screen name="documents" options={{ title: tr("Documents", "Documenti") }} />
          <Stack.Screen name="diagnostics" options={{ title: tr("Diagnostics", "Diagnostica") }} />
          <Stack.Screen name="memory" options={{ title: tr("Memory", "Memorie") }} />
          <Stack.Screen name="online-ai" options={{ title: tr("Online model", "Modello online") }} />
          <Stack.Screen name="telegram" options={{ title: tr("Telegram", "Telegram") }} />
          <Stack.Screen name="mcp" options={{ title: tr("MCP Server", "Server MCP") }} />
        </Stack.Protected>
      </Stack>
      </SwipeBack>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
  },
  splashInner: { alignItems: "center" },
  splashWordmark: {
    fontSize: 38,
    fontWeight: "700",
    color: colors.accent,
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  splashTagline: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: 40,
  },
  splashSpinner: { marginTop: 8 },
});
