import { useEffect, useRef, useState } from "react";
import { Alert, Platform, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { listen, stopListening } from "../lib/voice/listen";
import { tr } from "../lib/ui/tr";
import { colors } from "../lib/theme";

interface VoiceButtonProps {
  disabled?: boolean;
  size?: number;
  onTranscript?: (text: string) => void;
  onStart?: () => void;
  // The words heard so far, while you are still speaking.
  onPartial?: (text: string) => void;
}

export function VoiceButton({ disabled = false, size = 24, onTranscript, onStart, onPartial }: VoiceButtonProps) {
  const [listening, setListening] = useState(false);

  // The microphone never outlives the screen it was opened on.
  const open = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      if (open.current) stopListening();
    };
  }, []);

  const handlePress = async () => {
    if (Platform.OS !== "android" || disabled) return;
    // Tap again while listening: stop and keep what was heard.
    if (listening) {
      stopListening();
      return;
    }
    setListening(true);
    open.current = true;
    onStart?.();
    try {
      const result = await listen({ onPartial: (t) => here.current && onPartial?.(t) });
      if (!here.current) return;
      if (result.status === "success") {
        onTranscript?.(result.text);
      } else if (result.status !== "cancelled") {
        Alert.alert(tr("Voice input", "Voce"), result.error);
      }
    } catch {
      if (here.current) Alert.alert(tr("Voice input", "Voce"), tr("The microphone could not start. Please try again.", "Il microfono non è partito. Riprova."));
    } finally {
      open.current = false;
      if (here.current) setListening(false);
    }
  };

  if (Platform.OS !== "android") return null;

  return (
    <TouchableOpacity
      onPress={handlePress}
      disabled={disabled}
      style={[styles.btn, listening && styles.btnActive]}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={listening ? tr("Listening. Tap to stop", "Ti ascolto. Tocca per fermare") : tr("Voice input", "Parla")}
      accessibilityState={{ disabled, busy: listening }}
    >
      <Ionicons
        name={listening ? "mic" : "mic-outline"}
        size={size}
        color={listening ? colors.accent : colors.textSecondary}
      />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  btnActive: {
    backgroundColor: colors.accentMuted,
  },
});
