// Printed text in a photo, read on the phone by ML Kit (Android).

import { NativeModules, Platform } from "react-native";

export interface TextLine { text: string; x: number; y: number; height: number }

// ML Kit returns lines block by block; a table reads properly only row by row.
export function toRows(lines: TextLine[]): string {
  const rows: TextLine[][] = [];
  for (const l of [...lines].sort((a, b) => a.y - b.y)) {
    const row = rows[rows.length - 1];
    if (row && l.y - row[0].y < Math.max(l.height, row[0].height) * 0.6) row.push(l);
    else rows.push([l]);
  }
  return rows.map((r) => r.sort((a, b) => a.x - b.x).map((l) => l.text).join("  ")).join("\n");
}

// Empty when there is no text, or on a build without the reader.
export async function readText(uri: string): Promise<string> {
  const mod = Platform.OS === "android" ? NativeModules.SystemActionsModule : null;
  if (!mod?.readText) return "";
  return toRows((await mod.readText(uri)) as TextLine[]);
}
