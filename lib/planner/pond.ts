// Where things sit in the pond, and which step of a task is the next one.
// Pure, so it can be tested.

// More than this would cover the water; the number under the pond still counts them all.
const MAX_STONES = 22;
const PAD_SPOTS = [
  { x: 58, y: 96, r: 24 }, { x: 286, y: 176, r: 28 }, { x: 46, y: 196, r: 26 }, { x: 304, y: 112, r: 20 },
  { x: 228, y: 200, r: 24 }, { x: 120, y: 78, r: 18 }, { x: 26, y: 146, r: 18 }, { x: 318, y: 208, r: 20 },
];

export function pondLayout(stones: number, lilies: number) {
  const n = Math.min(Math.max(0, stones), MAX_STONES);
  // An S-shaped path from the near shore to the far one: big stones near, small ones far.
  const path = Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const size = 1 - Math.max(0, n - 7) * 0.035;
    return { x: 150 + 78 * Math.sin(t * Math.PI * 1.6 + 0.4), y: 62 + 132 * t, r: (11 + 20 * t) * size };
  });
  return { path, pads: PAD_SPOTS.slice(0, Math.max(0, lilies)) };
}

interface Planned { firstAction: string | null; steps: string[] }

// Every step in order, and which one is next.
export function stepsOf(task: Planned): { all: string[]; at: number } {
  if (!task.firstAction) return { all: task.steps, at: 0 };
  const at = task.steps.indexOf(task.firstAction);
  return at >= 0 ? { all: task.steps, at } : { all: [task.firstAction, ...task.steps], at: 0 };
}
