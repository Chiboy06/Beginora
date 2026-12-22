import { prefs } from "../store/prefs";
import { IT } from "./it";

// English and Italian side by side, where the text is used.
export const tr = (en: string, it: string): string => (prefs.language === "it" ? it : en);

// Dates and times in the chosen language; English keeps the phone's own style.
export const locale = (): string | undefined => (prefs.language === "it" ? "it-IT" : undefined);

export const longDay = (d: Date): string => d.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });

// For screens written in English first: looks the Italian up in it.ts.
export function tx(en: string, ...fill: (string | number)[]): string {
  const text = prefs.language === "it" ? IT[en] ?? en : en;
  return fill.length ? text.replace(/\{(\d)\}/g, (_, i) => String(fill[Number(i)] ?? "")) : text;
}
