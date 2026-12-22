/**
 * Beginora design system: stepping stones across still water.
 *
 * The one yellow stone is always the next step. Glass is only for controls
 * that float; cards are opaque. No red urgency signals.
 * Touch targets: 48dp or more.
 */

import { Appearance as RNAppearance } from "react-native";
import { storage } from "./store/prefs";

const light = {
  // ── Backgrounds ──────────────────────────────────
  bg:              "#E6F0EA",
  // Backdrop gradient, sage mist to warm stone; muted and accent text stay >= 4.66:1 on both.
  gradientTop:     "#FCEBD2",
  gradientBottom:  "#BFDEDA",
  surface:         "#FFFFFF",
  surfaceMuted:    "#EAF3F0",
  surfaceHover:    "#DCEAE5",

  // ── User messages ───────────────────────────────
  userBubble:      "#1F5E50",
  userBubbleLight: "#2C7866",
  userText:        "#FFFFFF",

  // ── Assistant messages ──────────────────────────
  assistantBubble: "#FFFFFF",
  assistantText:   "#12302B",

  // ── Accent (sage) ───────────────────────────────
  accent:          "#1F5E50",
  accentSoft:      "#B9D8CD",
  accentMuted:     "#DFF0EA",

  // ── Semantic ────────────────────────────────────
  success:         "#1A6130",
  successBg:       "rgba(26,97,48,0.10)",
  error:           "#8A3F2B",
  errorBg:         "rgba(138,63,43,0.10)",
  warning:         "#6B5110",
  warningBg:       "rgba(242,179,61,0.18)",
  info:            "#2B6480",

  // ── Text ────────────────────────────────────────
  textPrimary:     "#12302B",
  textSecondary:   "#33504A",
  textMuted:       "#3D564F",
  textPlaceholder: "#536C65",

  // ── Borders & Separators ────────────────────────
  border:          "#AFC9C2",
  borderLight:     "#DCEAE5",
  divider:         "rgba(18,48,43,0.10)",

  // ── Misc ────────────────────────────────────────
  disabled:        "#B4C6C0",
  overlay:         "rgba(0,0,0,0.4)",
  // Text and icons on accent-coloured buttons and bubbles.
  onAccent:        "#FFFFFF",
  // Translucent fills for glass cards and form fields.
  glass:           "rgba(255,255,255,0.62)",
  glassStrong:     "rgba(255,255,255,0.86)",
  glassBorder:     "rgba(255,255,255,0.95)",
  field:           "#FFFFFF",
  // ── Water and stones ────────────────────────────
  sun:             "#F2B33D",
  onSun:           "#2B1D00",
  stone:           "#9FBDB5",
  track:           "#D3E5DF",
  ring:            "rgba(255,255,255,0.55)",
};

// Dark palette: charcoal-green surfaces (never pure black) and a lighter sage
// accent with dark text on it. Text pairs are 4.5:1 or better.
const dark: typeof light = {
  bg:              "#122925",
  gradientTop:     "#2A2A22",
  gradientBottom:  "#0A1718",
  surface:         "#1C332E",
  surfaceMuted:    "#233E38",
  surfaceHover:    "#2A4841",
  userBubble:      "#8FD0BD",
  userBubbleLight: "#7CC2AE",
  userText:        "#0B211C",
  assistantBubble: "#1C332E",
  assistantText:   "#EAF3F0",
  accent:          "#8FD0BD",
  accentSoft:      "#3B6358",
  accentMuted:     "#23443D",
  success:         "#6CC58A",
  successBg:       "rgba(108,197,138,0.14)",
  error:           "#E0A08F",
  errorBg:         "rgba(224,160,143,0.14)",
  warning:         "#E3C77C",
  warningBg:       "rgba(227,199,124,0.14)",
  info:            "#8DBFD6",
  textPrimary:     "#EAF3F0",
  textSecondary:   "#C9DAD5",
  textMuted:       "#A9C0B9",
  textPlaceholder: "#93ABA4",
  border:          "#456860",
  borderLight:     "#26433D",
  divider:         "rgba(234,243,240,0.12)",
  disabled:        "#456860",
  overlay:         "rgba(0,0,0,0.6)",
  onAccent:        "#0B211C",
  glass:           "rgba(40,66,60,0.66)",
  glassStrong:     "rgba(34,58,52,0.92)",
  glassBorder:     "rgba(255,255,255,0.22)",
  field:           "#16302A",
  sun:             "#F2B33D",
  onSun:           "#2B1D00",
  stone:           "#456860",
  track:           "#26433D",
  ring:            "rgba(127,181,168,0.16)",
};

export type Appearance = "system" | "light" | "dark";

// Read once at start-up: styles are built when modules load, so a change in
// Settings applies after the app restarts.
function chooseScheme(): "light" | "dark" {
  const chosen = storage.getString("appearance");
  if (chosen === "light" || chosen === "dark") return chosen;
  return RNAppearance.getColorScheme() === "dark" ? "dark" : "light";
}

export const isDark = chooseScheme() === "dark";
export const colors = isDark ? dark : light;

// Two or three stops each, for expo-linear-gradient.
export const gradients = {
  screen: [colors.gradientTop, colors.bg, colors.gradientBottom] as const,
  pine: isDark ? (["#A3DECD", "#7CC2AE"] as const) : (["#2C7866", "#184E43"] as const),
  sun: ["#FFD27A", "#F0A92C"] as const,
  card: isDark ? (["#1C332E", "#162925"] as const) : (["#FFFFFF", "#F6FBF9"] as const),
  // White text on every stop, light and dark.
  hero: ["#2B7C6A", "#174F47", "#0E3540"] as const,
  glass: isDark ? (["rgba(58,90,82,0.94)", "rgba(28,50,45,0.94)"] as const) : (["rgba(255,255,255,0.95)", "rgba(236,246,243,0.88)"] as const),
};

// Embedded by the expo-font plugin in app.json, with their weights.
export const fonts = { body: "Figtree", display: "BricolageGrotesque" } as const;

// 8pt grid — matches iOS HIG spacing
export const spacing = {
  xs:  4,
  sm:  8,
  md:  12,
  lg:  16,
  xl:  20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radii = {
  sm:   10,
  md:   16,
  lg:   22,
  xl:   26,
  xxl:  30,
  full: 999,
} as const;

// Type scale: Bricolage Grotesque for titles, Figtree for everything else.
export const typography = {
  largeTitle: {
    fontFamily: fonts.display,
    fontSize: 34,
    fontWeight: "700" as const,
    letterSpacing: 0,
    lineHeight: 39,
  },
  title1: {
    fontFamily: fonts.display,
    fontSize: 28,
    fontWeight: "700" as const,
    letterSpacing: 0,
    lineHeight: 34,
  },
  title2: {
    fontFamily: fonts.display,
    fontSize: 22,
    fontWeight: "700" as const,
    letterSpacing: 0,
    lineHeight: 28,
  },
  title3: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: "600" as const,
    letterSpacing: 0,
    lineHeight: 25,
  },
  headline: {
    fontFamily: fonts.body,
    fontSize: 17,
    fontWeight: "600" as const,
    letterSpacing: 0,
    lineHeight: 22,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 17,
    fontWeight: "400" as const,
    letterSpacing: 0,
    lineHeight: 22,
  },
  callout: {
    fontFamily: fonts.body,
    fontSize: 16,
    fontWeight: "400" as const,
    letterSpacing: 0,
    lineHeight: 21,
  },
  subheadline: {
    fontFamily: fonts.body,
    fontSize: 15,
    fontWeight: "400" as const,
    letterSpacing: 0,
    lineHeight: 20,
  },
  footnote: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: "400" as const,
    letterSpacing: 0,
    lineHeight: 18,
  },
  caption: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: "400" as const,
    letterSpacing: 0,
    lineHeight: 16,
  },
  // Legacy aliases used across existing screens
  heading: {
    fontFamily: fonts.display,
    fontSize: 28,
    fontWeight: "700" as const,
    letterSpacing: 0,
    lineHeight: 34,
  },
  bodySmall: {
    fontFamily: fonts.body,
    fontSize: 15,
    fontWeight: "400" as const,
    letterSpacing: 0,
    lineHeight: 20,
  },
  sectionTitle: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: "600" as const,
    letterSpacing: 0,
  },
  button: {
    fontFamily: fonts.body,
    fontSize: 17,
    fontWeight: "600" as const,
    letterSpacing: 0,
  },
} as const;

// Elevation — depth through shadow, not borders
export const shadow = {
  sm: {
    shadowColor: "#103C34",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 2,
  },
  md: {
    shadowColor: "#103C34",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 4,
  },
  lg: {
    shadowColor: "#103C34",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 8,
  },
} as const;
