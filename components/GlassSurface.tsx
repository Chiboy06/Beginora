import { createContext, useContext, useRef, type ComponentRef, type ReactNode, type RefObject } from "react";
import {
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { BlurTargetView, BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Ellipse, G } from "react-native-svg";
import { colors, gradients, isDark } from "../lib/theme";
import { useKeyboardHeight } from "../lib/ui/use-keyboard-height";

type ViewInstance = ComponentRef<typeof View>;

const BlurTargetContext = createContext<RefObject<ViewInstance | null> | null>(null);

/** Still water with rings; intentionally decorative and never carries information. */
export function GlassScreen({
  children,
  style,
  avoidKeyboard = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  // Pad for the keyboard so the focused field stays visible; off for screens
  // that handle the keyboard themselves (chat).
  avoidKeyboard?: boolean;
}) {
  const targetRef = useRef<ViewInstance | null>(null);
  const keyboardHeight = useKeyboardHeight();
  return (
    <View style={[styles.screen, style, avoidKeyboard && keyboardHeight > 0 ? { paddingBottom: keyboardHeight } : null]}>
      <BlurTargetView
        ref={targetRef}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <LinearGradient colors={gradients.screen} locations={[0, 0.34, 1]} start={{ x: 0.4, y: 0 }} end={{ x: 0.6, y: 1 }} style={styles.backdrop}>
          <Svg width="100%" height="100%" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice">
            <G fill="none" stroke={colors.ring} strokeWidth={1.5}>
              {[0, 1, 2, 3, 4, 5].map((i) => <Ellipse key={i} cx={310} cy={140} rx={60 + i * 66} ry={22 + i * 26} />)}
              {[0, 1, 2, 3, 4].map((i) => <Ellipse key={`b${i}`} cx={50} cy={704} rx={54 + i * 60} ry={20 + i * 24} />)}
            </G>
          </Svg>
        </LinearGradient>
      </BlurTargetView>
      <BlurTargetContext.Provider value={targetRef}>{children}</BlurTargetContext.Provider>
    </View>
  );
}

/**
 * A translucent surface with a fine highlight edge. Android blur is limited to
 * API 31+; older devices keep the same readable translucent fill without the
 * expensive RenderScript blur path.
 */
export function GlassSurface({
  children,
  style,
  intensity = 28,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  intensity?: number;
}) {
  const targetRef = useContext(BlurTargetContext);
  const blurMethod = Platform.OS === "android"
    ? (Number(Platform.Version) >= 31 ? "dimezisBlurViewSdk31Plus" : "none")
    : undefined;

  return (
    <View style={[styles.clip, style]}>
      <BlurView
        blurTarget={Platform.OS === "android" ? targetRef ?? undefined : undefined}
        blurMethod={blurMethod}
        blurReductionFactor={3}
        intensity={intensity}
        tint={isDark ? "dark" : "light"}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={styles.surface}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  backdrop: { flex: 1, overflow: "hidden" },
  clip: {
    overflow: "hidden",
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
    backgroundColor: colors.glass,
    shadowColor: "#34443B",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 2,
  },
  surface: {
    backgroundColor: colors.glass,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
  },
});
