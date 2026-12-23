import React, { useRef, useEffect } from "react";
import {
  View,
  FlatList,
  Text,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Linking,
  Pressable,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useChatStore } from "../../lib/store/chat-store";
import { ChatBubble, StreamingBubble } from "../../components/ChatBubble";
import { ChatInput } from "../../components/ChatInput";
import type { ChatInputHandle } from "../../components/ChatInput";
import { FlameIndicator } from "../../components/FlameIndicator";
import { NoticeBanner } from "../../components/NoticeBanner";
import { GlassScreen } from "../../components/GlassSurface";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Chip, Press, RoundButton, TopBar, kit } from "../../components/Kit";
import { Breathe } from "../../components/Water";
import { tr } from "../../lib/ui/tr";
import { colors, gradients, spacing, typography, radii, shadow } from "../../lib/theme";
import type { Message } from "../../lib/orchestrator/types";
import { prefs } from "../../lib/store/prefs";
import { useHandsFree } from "../../lib/voice/use-hands-free";
import { interpretVoice } from "../../lib/voice/hands-free";
import { VoiceOrb } from "../../components/VoiceOrb";
import { useKeyboardHeight } from "../../lib/ui/use-keyboard-height";
import { useTabBarSpace } from "../../lib/ui/tab-bar";

const StreamingFooter = React.memo(function StreamingFooter({
  isGenerating,
  streamingText,
}: {
  isGenerating: boolean;
  streamingText: string;
}) {
  if (!isGenerating) return null;
  if (!streamingText) return <FlameIndicator />;
  return <StreamingBubble text={streamingText} />;
});

function EmptyState({ onTalk, onExample }: { onTalk: () => void; onExample: (text: string) => void }) {
  const examples = [
    tr("I need to start my report", "Devo iniziare la mia relazione"),
    tr("What should I study now?", "Cosa devo studiare adesso?"),
    tr("Remind me at 18:00 to call Ada", "Ricordami alle 18:00 di chiamare Ada"),
  ];
  return (
    <View style={styles.empty}>
      {Platform.OS === "android" && (
        <Breathe>
          <Press onPress={onTalk} accessibilityLabel={tr("Tap and talk", "Tocca e parla")} style={styles.micRing}>
            <LinearGradient colors={gradients.glass} style={[StyleSheet.absoluteFill, { borderRadius: 95 }]} />
            <LinearGradient colors={gradients.sun} style={styles.mic}><Ionicons name="mic" size={54} color={colors.onSun} /></LinearGradient>
          </Press>
        </Breathe>
      )}
      <Text style={[kit.h1, { textAlign: "center" }]} accessibilityRole="header">{tr("Tap and talk", "Tocca e parla")}</Text>
      <Text style={[kit.body, { textAlign: "center" }]}>{tr("Say what is on your mind. I find the first step.", "Di' cosa hai in mente. Io trovo il primo passo.")}</Text>
      <View style={[kit.chips, { justifyContent: "center" }]}>
        {examples.map((e) => <Chip key={e} label={e} onPress={() => onExample(e)} />)}
      </View>
    </View>
  );
}

export default function ChatScreen() {
  const router = useRouter();
  const { voice_text: voiceTextParam, focus: focusParam } = useLocalSearchParams<{
    voice_text?: string;
    focus?: string;
  }>();
  const insets = useSafeAreaInsets();
  const flatListRef = useRef<FlatList<Message>>(null);
  const lastScrollRef = useRef(0);
  const chatInputRef = useRef<ChatInputHandle>(null);
  const keyboardHeight = useKeyboardHeight();
  // The glass tab bar floats over the screen; it hides while typing.
  const barSpace = useTabBarSpace();
  const handledUrlRef = useRef<string | null>(null);

  const messages = useChatStore((s) => s.messages);
  const isGenerating = useChatStore((s) => s.isGenerating);
  const streamingText = useChatStore((s) => s.streamingText);
  const modelLoaded = useChatStore((s) => s.modelLoaded);
  const modelLoading = useChatStore((s) => s.modelLoading);
  const error = useChatStore((s) => s.error);
  const notice = useChatStore((s) => s.notice);
  const dismissNotice = useChatStore((s) => s.dismissNotice);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const stopGenerating = useChatStore((s) => s.stopGenerating);
  const conversationTitle = useChatStore((s) => s.conversationTitle);
  const clearConversation = useChatStore((s) => s.clearConversation);
  const pendingConfirmation = useChatStore((s) => s.pendingConfirmation);
  const resolveConfirmation = useChatStore((s) => s.resolveConfirmation);

  const handleDeepLink = (url: string) => {
    if (!url || url === handledUrlRef.current) return;
    handledUrlRef.current = url;
    try {
      const parsed = new URL(url);
      if (parsed.hostname === "chat" || parsed.pathname === "/chat") {
        const voiceText = parsed.searchParams.get("voice_text");
        const focus = parsed.searchParams.get("focus");
        if (voiceText) {
          setTimeout(() => {
            chatInputRef.current?.setText(voiceText.slice(0, 1000));
            chatInputRef.current?.focus();
          }, 300);
        } else if (focus) {
          setTimeout(() => chatInputRef.current?.focus(), 300);
        }
      }
    } catch {}
  };

  useEffect(() => {
    Linking.getInitialURL().then((url) => { if (url) handleDeepLink(url); });
  }, [modelLoaded]);

  useEffect(() => {
    const sub = Linking.addEventListener("url", ({ url }) => handleDeepLink(url));
    return () => sub.remove();
  }, [modelLoaded]);

  useEffect(() => {
    if (typeof voiceTextParam === "string" && voiceTextParam) {
      const timer = setTimeout(() => {
        chatInputRef.current?.setText(voiceTextParam.slice(0, 1000));
        chatInputRef.current?.focus();
      }, 300);
      return () => clearTimeout(timer);
    }
    if (typeof focusParam === "string" && focusParam) {
      const timer = setTimeout(() => chatInputRef.current?.focus(), 300);
      return () => clearTimeout(timer);
    }
  }, [voiceTextParam, focusParam]);

  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [messages]);

  useEffect(() => {
    if (isGenerating && streamingText) {
      const now = Date.now();
      if (now - lastScrollRef.current > 500) {
        lastScrollRef.current = now;
        flatListRef.current?.scrollToEnd({ animated: false });
      }
    }
  }, [isGenerating, streamingText]);

  useEffect(() => {
    if (keyboardHeight > 0 && messages.length > 0) {
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [keyboardHeight, messages.length]);

  const handsFree = useHandsFree();

  // The assistant's reply named a screen to open (Study requests). Kept after
  // useHandsFree, which reads openRoute first to stop listening.
  const openRoute = useChatStore((s) => s.openRoute);
  useEffect(() => {
    if (!openRoute) return;
    useChatStore.setState({ openRoute: null });
    router.push(openRoute as never);
  }, [openRoute, router]);

  const onlineAlways = prefs.onlineMode === "always";
  const chatContent = (
    <>
      <View style={[styles.top, { paddingTop: insets.top + spacing.md }]}>
        <TopBar
          title={conversationTitle || (onlineAlways ? tr("Answers from your online model", "Risponde il modello online") : tr("Answers on this phone", "Risponde su questo telefono"))}
          right={
            <>
              {messages.length > 0 && <RoundButton icon="add" label={tr("New conversation", "Nuova conversazione")} onPress={clearConversation} />}
              <RoundButton icon="time-outline" label={tr("Conversation history", "Conversazioni precedenti")} onPress={() => router.push("/history")} />
            </>
          }
        />
      </View>
      {!modelLoaded && (
        <TouchableOpacity
          style={styles.banner}
          onPress={() => router.push("/models")}
          disabled={modelLoading}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={modelLoading ? tr("Getting the assistant ready", "Preparo l'assistente") : tr("No model loaded. Tap to download one.", "Nessun modello. Tocca per scaricarne uno.")}
        >
          <Text style={styles.bannerText}>
            {modelLoading ? tr("Getting the assistant ready…", "Preparo l'assistente…") : tr("Works without AI. Tap to add a smarter assistant.", "Funziona senza IA. Tocca per aggiungere un assistente.")}
          </Text>
        </TouchableOpacity>
      )}

      {!!error && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      <NoticeBanner message={notice} onDismiss={dismissNotice} />

      <FlatList
        ref={flatListRef}
        data={messages}
        extraData={pendingConfirmation?.messageId}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => {
          const awaiting = pendingConfirmation?.messageId === item.id;
          return (
            <ChatBubble
              message={item}
              awaitingConfirmation={awaiting}
              onResolve={awaiting ? resolveConfirmation : undefined}
            />
          );
        }}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        ListEmptyComponent={
          handsFree.active ? undefined : (
            <EmptyState
              onTalk={handsFree.start}
              onExample={(text) => {
                chatInputRef.current?.setText(text);
                chatInputRef.current?.focus();
              }}
            />
          )
        }
        ListFooterComponent={
          <StreamingFooter isGenerating={isGenerating} streamingText={streamingText} />
        }
      />

      {Platform.OS === "android" && handsFree.active && (
        <VoiceOrb
          listening={handsFree.listening}
          speaking={handsFree.speaking}
          thinking={isGenerating}
          heard={handsFree.heard}
          level={handsFree.level}
          onTap={handsFree.listening ? handsFree.finish : handsFree.interrupt}
        />
      )}

      {Platform.OS === "android" && (handsFree.active || messages.length > 0) && (
        <Pressable
          style={({ pressed }) => [styles.handsFree, handsFree.active && styles.handsFreeActive, pressed && { opacity: 0.8 }]}
          onPress={!handsFree.active ? handsFree.start : handsFree.stop}
          accessibilityRole="button"
          accessibilityLabel={!handsFree.active ? tr("Start hands-free conversation", "Inizia a parlare a mani libere") : tr("End hands-free conversation", "Termina la conversazione")}
          accessibilityHint={tr("Talk to Beginora and hear replies aloud. Say stop to end.", "Parla con Beginora e ascolta le risposte. Di' basta per finire.")}
        >
          <Ionicons name={handsFree.active ? "stop-circle" : "headset"} size={20} color={handsFree.active ? colors.onAccent : colors.accent} />
          <Text style={[styles.handsFreeText, handsFree.active && { color: colors.onAccent }]}>
            {!handsFree.active ? tr("Talk hands-free", "Parla a mani libere") : tr("End conversation", "Termina")}
          </Text>
        </Pressable>
      )}

      <ChatInput
        ref={chatInputRef}
        onSend={(text) => {
          // "open my journal", "plan my week": typed page commands work like spoken ones.
          const intent = interpretVoice(text, false);
          if (intent.kind === "open" && intent.route !== "back") router.push(intent.route as never);
          else sendMessage(text);
        }}
        onStop={stopGenerating}
        isGenerating={isGenerating}
        disabled={false}
      />
    </>
  );

  if (Platform.OS === "android") {
    return (
      <GlassScreen avoidKeyboard={false}>
        <View style={[styles.container, { paddingBottom: keyboardHeight > 0 ? keyboardHeight : barSpace }]}>
          {chatContent}
        </View>
      </GlassScreen>
    );
  }

  return (
    <GlassScreen avoidKeyboard={false}>
      <KeyboardAvoidingView
        style={[styles.container, { paddingBottom: barSpace }]}
        behavior="padding"
        keyboardVerticalOffset={90}
      >
        {chatContent}
      </KeyboardAvoidingView>
    </GlassScreen>
  );
}

// ── Screen styles ─────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "transparent" },
  banner: {
    backgroundColor: colors.accentMuted,
    paddingVertical: 11,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
  },
  bannerText: {
    ...typography.footnote,
    color: colors.accent,
    fontWeight: "600",
  },
  errorBanner: {
    backgroundColor: colors.errorBg,
    paddingVertical: 8,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
  },
  errorText: {
    ...typography.footnote,
    color: colors.error,
    fontWeight: "500",
  },
  list: { paddingVertical: spacing.sm, flexGrow: 1 },
  handsFree: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 48,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
  handsFreeActive: { backgroundColor: colors.accent },
  handsFreeText: { ...typography.callout, color: colors.accent, fontWeight: "600" },
  top: { paddingHorizontal: spacing.xxl, paddingBottom: spacing.sm },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.lg, paddingHorizontal: spacing.xxl, paddingVertical: spacing.xl },
  micRing: { width: 190, height: 190, borderRadius: 95, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.glassBorder, ...shadow.lg },
  mic: { width: 130, height: 130, borderRadius: 65, alignItems: "center", justifyContent: "center" },
});
