// The pond pictures: stepping stones, mood faces, the pond itself and the
// focus ring. Movement stops when the phone asks for less motion (Reanimated
// follows the system setting by default).

import { useEffect, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { useIsFocused } from "expo-router";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from "react-native-svg";
import { colors, fonts, isDark } from "../lib/theme";
import { pondLayout } from "../lib/planner/pond";

type Tone = "pine" | "sun" | "wait";

function StoneDefs() {
  return (
    <Defs>
      <LinearGradient id="pine" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#4FA58F" /><Stop offset="1" stopColor="#1B5A4D" /></LinearGradient>
      <LinearGradient id="sun" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#FFDD94" /><Stop offset="1" stopColor="#EFA526" /></LinearGradient>
      <LinearGradient id="wait" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={isDark ? "#5B8078" : "#D6E5E0"} /><Stop offset="1" stopColor={colors.stone} /></LinearGradient>
    </Defs>
  );
}

function Stone({ x, y, r, tone }: { x: number; y: number; r: number; tone: Tone }) {
  return (
    <G>
      <Ellipse cx={x} cy={y + r * 0.16} rx={r} ry={r * 0.42} fill="#0E3530" opacity={0.22} />
      <Ellipse cx={x} cy={y} rx={r} ry={r * 0.42} fill={`url(#${tone})`} />
    </G>
  );
}

// An ellipse that spreads and fades, over and over.
export function Ripple({ width, height, delay = 0 }: { width: number; height: number; delay?: number }) {
  const t = useSharedValue(0);
  const seen = useIsFocused();
  useEffect(() => {
    // A screen behind another one stays alive; its motion must not.
    if (!seen) return cancelAnimation(t);
    t.value = 0;
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: 2800, easing: Easing.out(Easing.ease) }), -1));
  }, [t, delay, seen]);
  const style = useAnimatedStyle(() => ({ opacity: 0.9 * (1 - t.value), transform: [{ scale: 0.86 + 0.32 * t.value }] }));
  return (
    <Animated.View pointerEvents="none" style={[{ width, height }, style]}>
      <Svg width={width} height={height}>
        <Ellipse cx={width / 2} cy={height / 2} rx={width / 2 - 2} ry={height / 2 - 2} fill="none" stroke={colors.sun} strokeWidth={2} />
      </Svg>
    </Animated.View>
  );
}

// Slow breathing, for the focus ring and the microphone.
export function Breathe({ children, on = true }: { children: ReactNode; on?: boolean }) {
  const s = useSharedValue(1);
  const seen = useIsFocused();
  useEffect(() => {
    s.value = on && seen ? withRepeat(withTiming(1.05, { duration: 2250, easing: Easing.inOut(Easing.ease) }), -1, true) : withTiming(1);
  }, [s, on, seen]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

// The steps of one task: laid stones, the yellow "now" stone, then the rest.
export function StonePath({ done, total, nowLabel, label }: { done: number; total: number; nowLabel: string; label: string }) {
  const spots = [{ x: 42, y: 74, r: 36 }, { x: 140, y: 54, r: 50 }, { x: 238, y: 30, r: 29 }, { x: 306, y: 14, r: 21 }];
  // The yellow stone stays in second place once something is behind it.
  const before = done > 0;
  const row = before ? spots : [{ x: 60, y: 62, r: 50 }, { x: 160, y: 40, r: 32 }, { x: 240, y: 24, r: 24 }, { x: 302, y: 12, r: 18 }];
  const now = before ? 1 : 0;
  const shown = Math.min(row.length, now + total - done);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: 342, height: 100, alignSelf: "center" }}>
      <View style={{ position: "absolute", left: row[now].x - 60, top: row[now].y - 29 }}><Ripple width={120} height={58} /></View>
      <Svg width={342} height={100}>
        <StoneDefs />
        {row.slice(0, shown).map((s, i) => <Stone key={i} {...s} tone={i < now ? "pine" : i === now ? "sun" : "wait"} />)}
        {before && <Path d="M34 74l6 6 11-12" fill="none" stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />}
        <SvgText x={row[now].x} y={row[now].y + 6} textAnchor="middle" fontFamily={fonts.body} fontSize={17} fontWeight="700" fill={colors.onSun}>{nowLabel}</SvgText>
      </Svg>
    </View>
  );
}

// Small stones in a row: the milestones of a goal.
export function StoneRow({ done, total, label }: { done: number; total: number; label: string }) {
  const n = Math.min(total, 7);
  const laid = total > n ? Math.round((done / total) * n) : done;
  return (
    <Svg width="100%" height={38} viewBox="0 0 302 38" accessibilityRole="image" accessibilityLabel={label}>
      <StoneDefs />
      {Array.from({ length: n }, (_, i) => <Stone key={i} x={24 + i * (250 / Math.max(1, n - 1))} y={18} r={20} tone={i < laid ? "pine" : i === laid ? "sun" : "wait"} />)}
    </Svg>
  );
}

// The stone that drops in when a step is finished.
export function LaidStone() {
  const y = useSharedValue(-120);
  const s = useSharedValue(0.6);
  useEffect(() => {
    y.value = withSpring(0, { damping: 9, stiffness: 120 });
    s.value = withSequence(withTiming(1.06, { duration: 260 }), withSpring(1));
  }, [y, s]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }, { scale: s.value }] }));
  return (
    <View style={{ width: 342, height: 210, alignItems: "center", justifyContent: "center" }} importantForAccessibility="no-hide-descendants">
      <View style={styles.centre}><Ripple width={300} height={124} /></View>
      <View style={styles.centre}><Ripple width={232} height={94} delay={900} /></View>
      <Animated.View style={style}>
        <Svg width={180} height={100}>
          <StoneDefs />
          <Stone x={90} y={44} r={84} tone="sun" />
          <Path d="M69 42l15 14 28-30" fill="none" stroke={colors.onSun} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Animated.View>
    </View>
  );
}

// ── Mood faces ───────────────────────────────────────────────────────────────

const FACES: Record<string, { from: string; to: string; mouth: string; filled?: boolean; sleepy?: boolean }> = {
  great: { from: "#FFD978", to: "#F2B33D", mouth: "M15 27q9 12 18 0z", filled: true },
  good: { from: "#BFE8CC", to: "#7CC79A", mouth: "M16 28q8 8 16 0" },
  calm: { from: "#CBE8F0", to: "#8FC4D6", mouth: "M18 29q6 4 12 0", sleepy: true },
  okay: { from: "#E3EEEA", to: "#B4CEC6", mouth: "M17 30h14" },
  tired: { from: "#DAD5F0", to: "#AAA2D4", mouth: "M19 31q5 -4 10 0", sleepy: true },
  stressed: { from: "#FAD0BC", to: "#EE9F7F", mouth: "M16 31q4 -5 8 0t8 0" },
  sad: { from: "#C9D6EC", to: "#93A9D0", mouth: "M17 33q7 -8 14 0" },
  frustrated: { from: "#F7C4C0", to: "#DE8E86", mouth: "M17 32l4 -3 4 3 4 -3 3 3" },
};

export function Face({ mood, size = 44 }: { mood: string; size?: number }) {
  const f = FACES[mood] ?? FACES.okay;
  const id = `face-${mood}`;
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={f.from} /><Stop offset="1" stopColor={f.to} /></LinearGradient></Defs>
      <Circle cx={24} cy={24} r={22} fill={`url(#${id})`} />
      <G fill="none" stroke="#12302B" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
        {f.sleepy ? <Path d="M14 21h6M28 21h6" /> : <Path d="M17 20v2M31 20v2" strokeWidth={4} />}
        <Path d={f.mouth} fill={f.filled ? "#12302B" : "none"} />
      </G>
    </Svg>
  );
}

// ── The pond ─────────────────────────────────────────────────────────────────

function Lily({ x, y, r, flower }: { x: number; y: number; r: number; flower: boolean }) {
  return (
    <G>
      <Ellipse cx={x} cy={y + 4} rx={r} ry={r * 0.45} fill="#062F2F" opacity={0.3} />
      <Path d={`M${x} ${y}L${x + r * 0.9} ${y - r * 0.18}A${r} ${r * 0.45} 0 1 1 ${x + r * 0.55} ${y - r * 0.37}z`} fill="url(#leaf)" />
      {flower && (
        <G x={x - 4} y={y - 8} fill="url(#petal)" stroke="#FFFFFF" strokeWidth={1}>
          <Path d="M0 0q-16-6-14-16q12 2 14 16z" />
          <Path d="M0 0q16-6 14-16q-12 2-14 16z" />
          <Path d="M0 0q-9-12 0-22q9 10 0 22z" />
        </G>
      )}
    </G>
  );
}

export function Pond({ stones, lilies, flowers, label }: { stones: number; lilies: number; flowers: number; label: string }) {
  const { path, pads } = pondLayout(stones, lilies);
  return (
    <View style={styles.pond} accessible accessibilityRole="image" accessibilityLabel={label}>
      <Svg width="100%" height="100%" viewBox="0 0 342 226" preserveAspectRatio="xMidYMid slice">
        <StoneDefs />
        <Defs>
          <LinearGradient id="water" x1="0" y1="0" x2="0.4" y2="1"><Stop offset="0" stopColor="#F9D9A2" /><Stop offset="0.3" stopColor="#5FB3A0" /><Stop offset="1" stopColor="#0F3F47" /></LinearGradient>
          <LinearGradient id="leaf" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#A9DDB0" /><Stop offset="1" stopColor="#3F8E6A" /></LinearGradient>
          <LinearGradient id="petal" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#FFE3D8" /><Stop offset="1" stopColor="#EE9A80" /></LinearGradient>
        </Defs>
        <Rect width={342} height={226} fill="url(#water)" />
        <G fill="none" stroke="#FFFFFF" strokeOpacity={0.35} strokeWidth={1.5}>
          <Ellipse cx={226} cy={150} rx={70} ry={26} /><Ellipse cx={90} cy={86} rx={60} ry={20} />
        </G>
        {path.map((s, i) => <Stone key={i} {...s} tone={i === path.length - 1 ? "sun" : "pine"} />)}
        {pads.map((p, i) => <Lily key={i} {...p} flower={i < flowers} />)}
      </Svg>
    </View>
  );
}

// ── Focus ring ───────────────────────────────────────────────────────────────

export function FocusRing({ part, children, running }: { part: number; children: ReactNode; running: boolean }) {
  const length = 2 * Math.PI * 128;
  return (
    <Breathe on={running}>
      <View style={styles.ring}>
        <Svg width={280} height={280} style={StyleSheet.absoluteFill}>
          <Defs><LinearGradient id="ring" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#FFD98A" /><Stop offset="1" stopColor="#EE9D1C" /></LinearGradient></Defs>
          <Circle cx={140} cy={140} r={128} fill="none" stroke={isDark ? colors.track : "#FFFFFF"} strokeOpacity={0.7} strokeWidth={12} />
          <Circle cx={140} cy={140} r={128} fill="none" stroke="url(#ring)" strokeWidth={12} strokeLinecap="round" strokeDasharray={[length, length]} strokeDashoffset={length * part} transform="rotate(-90 140 140)" />
        </Svg>
        {children}
      </View>
    </Breathe>
  );
}

const styles = StyleSheet.create({
  centre: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  pond: { height: 226, borderRadius: 30, overflow: "hidden" },
  ring: { width: 280, height: 280, alignItems: "center", justifyContent: "center" },
});
