// Moods for "How was your day?". Few choices on purpose: long emotion grids
// are hard to pick from. Each has a word, never an emoji alone.

import { tr } from "../ui/tr";

export interface Mood {
  key: string;
  emoji: string;
  label: string;
}

export const MOODS: Mood[] = [
  { key: "great", emoji: "😄", label: "Great" },
  { key: "good", emoji: "🙂", label: "Good" },
  { key: "calm", emoji: "😌", label: "Calm" },
  { key: "okay", emoji: "😐", label: "Okay" },
  { key: "tired", emoji: "🥱", label: "Tired" },
  { key: "stressed", emoji: "😣", label: "Stressed" },
  { key: "sad", emoji: "😢", label: "Low" },
  { key: "frustrated", emoji: "😤", label: "Frustrated" },
];

const ITALIAN: Record<string, string> = {
  great: "Benissimo", good: "Bene", calm: "Calmo", okay: "Così così", tired: "Stanco", stressed: "Stressato", sad: "Giù", frustrated: "Frustrato",
};

export function moodLabel(key: string): string {
  return tr(moodFor(key)?.label ?? key, ITALIAN[key] ?? key);
}

// Three faces after a routine or focus step.
export const QUICK_MOODS = ["calm", "good", "stressed"];

export function moodFor(key: string | null | undefined): Mood | undefined {
  return MOODS.find((m) => m.key === key);
}

// "Things that helped" chips for the journal; the user can add their own.
export const HELPED_TAGS = ["Sleep", "Exercise", "Music", "Friends", "Family", "Outside", "Food", "Quiet time", "Got started", "Finished something"];

const HELPED_IT: Record<string, string> = {
  Sleep: "Sonno", Exercise: "Movimento", Music: "Musica", Friends: "Amici", Family: "Famiglia", Outside: "Aria aperta", Food: "Cibo", "Quiet time": "Tranquillità", "Got started": "Ho iniziato", "Finished something": "Ho finito qualcosa",
};
export const helpedLabel = (tag: string): string => tr(tag, HELPED_IT[tag] ?? tag);
