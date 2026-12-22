// The floating bar: four places and, beside them, one "+" to add anything.

import { Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useRouter, type Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, gradients, shadow, typography } from "../lib/theme";
import { TAB_BAR_GAP, TAB_BAR_HEIGHT } from "../lib/ui/tab-bar";
import { tr } from "../lib/ui/tr";
import { useKeyboardHeight } from "../lib/ui/use-keyboard-height";
import { Press } from "./Kit";

type BarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>["tabBar"]>>[0];

const PLACES = {
  index: { label: () => tr("Today", "Oggi"), icon: "sunny" },
  tasks: { label: () => tr("Plan", "Piano"), icon: "calendar" },
  study: { label: () => tr("Study", "Studio"), icon: "book" },
  talk: { label: () => tr("Talk", "Parla"), icon: "mic" },
} as const;

// shortcut: a bright see-through fill, not live blur, on the bar: a live blur on
// Android needs a target the navigator does not expose. Upgrade when expo-blur can.
export function TabBar({ state, emitter, navigateToTab }: BarProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  // Out of the way while typing.
  if (useKeyboardHeight() > 0) return null;
  return (
    <View style={[styles.wrap, { bottom: insets.bottom + TAB_BAR_GAP }]} pointerEvents="box-none">
      <View style={styles.bar} accessibilityRole="tablist">
        <LinearGradient colors={gradients.glass} style={[StyleSheet.absoluteFill, styles.round]} />
        {state.routes.map((route, i) => {
          const place = PLACES[route.name as keyof typeof PLACES];
          if (!place) return null;
          const on = state.index === i;
          const color = on ? colors.onAccent : colors.textPrimary;
          return (
            <Pressable
              key={route.key}
              onPress={() => {
                const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                if (!on && !event.defaultPrevented) navigateToTab(route.key);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={place.label()}
              style={styles.item}
            >
              {on && <LinearGradient colors={gradients.pine} style={[StyleSheet.absoluteFill, { borderRadius: 28 }]} />}
              <Ionicons name={on ? place.icon : `${place.icon}-outline`} size={22} color={color} />
              <Text style={[styles.label, { color }]} maxFontSizeMultiplier={1.2} numberOfLines={1}>{place.label()}</Text>
            </Pressable>
          );
        })}
      </View>
      <Press onPress={() => router.push("/capture")} accessibilityLabel={tr("Add something", "Aggiungi qualcosa")} style={styles.plus}>
        <LinearGradient colors={gradients.glass} style={[StyleSheet.absoluteFill, styles.round]} />
        <Ionicons name="add" size={32} color={colors.textPrimary} />
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 20, right: 20, flexDirection: "row", gap: 10 },
  round: { borderRadius: TAB_BAR_HEIGHT / 2 },
  bar: { flex: 1, height: TAB_BAR_HEIGHT, padding: 4, borderRadius: TAB_BAR_HEIGHT / 2, flexDirection: "row", borderWidth: 1, borderColor: colors.glassBorder, ...shadow.lg },
  item: { flex: 1, borderRadius: 28, alignItems: "center", justifyContent: "center", gap: 1 },
  label: { ...typography.caption, fontSize: 12, lineHeight: 15, fontWeight: "600" },
  plus: { width: TAB_BAR_HEIGHT, height: TAB_BAR_HEIGHT, borderRadius: TAB_BAR_HEIGHT / 2, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.glassBorder, ...shadow.lg },
});
