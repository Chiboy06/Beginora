// A short on-phone test: the same small job with 2, 4 and 6 threads. More is
// not always faster, because the extra threads land on the phone's slow cores.

import { generate, getLastCompletion } from "./llm-engine";
import { getPerfSettings, setPerfSettings } from "./perf-config";
import { tx } from "../ui/tr";

export interface Speed { threads: number; perSecond: number }

// The fastest, but fewer threads win a near tie: less heat and battery.
export function pickThreads(results: Speed[]): number | null {
  const best = Math.max(0, ...results.map((r) => r.perSecond));
  if (best <= 0) return null;
  return Math.min(...results.filter((r) => r.perSecond >= best * 0.95).map((r) => r.threads));
}

// Leaves the winner saved and loaded; on any failure the old setting is back.
export async function runSpeedTest(reload: () => Promise<void>, onStep: (threads: number) => void): Promise<{ results: Speed[]; chosen: number }> {
  const before = await getPerfSettings();
  try {
    const results: Speed[] = [];
    for (const threads of [2, 4, 6]) {
      onStep(threads);
      await setPerfSettings({ ...before, threads });
      await reload();
      await generate([{ role: "user", content: "Count from one to thirty in words." }], { maxTokens: 48, temperature: 0, enableThinking: false });
      results.push({ threads, perSecond: getLastCompletion()?.predictedPerSecond ?? 0 });
    }
    const chosen = pickThreads(results);
    if (chosen === null) throw new Error(tx("The model gave no answer to measure."));
    await setPerfSettings({ ...before, threads: chosen });
    await reload();
    return { results, chosen };
  } catch (e) {
    await setPerfSettings(before);
    await reload().catch(() => {});
    throw e;
  }
}
