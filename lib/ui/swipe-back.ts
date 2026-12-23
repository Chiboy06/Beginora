// When a finger moving right means "go back".

interface Move { dx: number; dy: number; vx: number }

// Clearly sideways, so scrolling up and down is never caught.
export const isSwipeStart = (g: Move) => g.dx > 24 && g.dx > Math.abs(g.dy) * 2;
export const isBackSwipe = (g: Move) => g.dx > 90 || (g.dx > 40 && g.vx > 0.5);

// The four tabs have nothing behind them. A running timer, a timed test and a
// recording must not end by accident; they keep their back button.
const STAY = ["/", "/tasks", "/study", "/talk", "/onboarding", "/task/focus", "/study/quiz", "/journal/talk"];
export const canSwipeBack = (path: string) => !STAY.includes(path);
