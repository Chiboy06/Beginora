import { useState, useRef, useImperativeHandle, forwardRef, type ComponentRef } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  Text,
  StyleSheet,
} from "react-native";
import { VoiceButton } from "./VoiceButton";
import { tr } from "../lib/ui/tr";
import { colors, radii, shadow, spacing, typography } from "../lib/theme";

interface Props {
  onSend: (text: string) => void;
  onStop?: () => void;
  isGenerating?: boolean;
  // True when input is unavailable (no model loaded).
  disabled: boolean;
}

export interface ChatInputHandle {
  focus: () => void;
  setText: (text: string) => void;
}

export const ChatInput = forwardRef<ChatInputHandle, Props>(
  function ChatInput({ onSend, onStop, isGenerating = false, disabled }, ref) {
    const [text, setText] = useState("");
    // What was typed before speaking; speech is added after it.
    const typed = useRef("");
    const spoken = (t: string) => setText([typed.current, t].filter(Boolean).join(" ").slice(0, 1000));
    const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

    useImperativeHandle(ref, () => ({
      focus: () => inputRef.current?.focus(),
      setText: (t: string) => setText(t),
    }));

    const handleSend = () => {
      const trimmed = text.trim();
      if (!trimmed || disabled || isGenerating) return;
      onSend(trimmed);
      setText("");
    };

    const canSend = text.trim().length > 0 && !disabled && !isGenerating;

    return (
      <View style={styles.container}>
        <View style={styles.inputRow}>
          <VoiceButton
            disabled={disabled || isGenerating}
            // Words appear in the box while you speak, like a voice chat.
            onStart={() => { typed.current = text.trim(); }}
            onPartial={spoken}
            onTranscript={(transcript) => {
              spoken(transcript);
              requestAnimationFrame(() => inputRef.current?.focus());
            }}
          />
          <TextInput
            ref={inputRef}
            style={styles.input}
            placeholder={tr("Or type here", "Oppure scrivi qui")}
            accessibilityLabel={tr("Message", "Messaggio")}
            placeholderTextColor={colors.textPlaceholder}
            value={text}
            onChangeText={setText}
            onSubmitEditing={handleSend}
            editable={!disabled}
            multiline
            maxLength={1000}
          />
          {isGenerating ? (
            <TouchableOpacity
              style={[styles.sendBtn, styles.stopBtn]}
              onPress={onStop}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={tr("Stop", "Ferma")}
            >
              <View style={styles.stopSquare} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]}
              onPress={handleSend}
              disabled={!canSend}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={tr("Send message", "Invia messaggio")}
            >
              <Text style={[styles.sendText, !canSend && styles.sendTextDisabled]}>↑</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  container: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  inputRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    padding: 4,
    borderRadius: radii.xl + 2,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.md,
  },
  input: { flex: 1, paddingHorizontal: 6, paddingVertical: 11, ...typography.body, color: colors.textPrimary, maxHeight: 120 },
  sendBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  sendBtnDisabled: {
    backgroundColor: colors.disabled,
  },
  stopBtn: {
    backgroundColor: colors.accent,
  },
  stopSquare: {
    width: 14,
    height: 14,
    borderRadius: 3,
    backgroundColor: colors.onAccent,
  },
  sendText: {
    color: colors.onAccent,
    fontSize: 18,
    fontWeight: "bold",
  },
  sendTextDisabled: {
    color: colors.textPlaceholder,
  },
});
