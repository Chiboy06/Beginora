import { canSwipeBack, isBackSwipe, isSwipeStart } from "../swipe-back";

test("only a clear move to the right goes back", () => {
  expect(isSwipeStart({ dx: 40, dy: 5, vx: 0.3 })).toBe(true);
  expect(isSwipeStart({ dx: 40, dy: 30, vx: 0.3 })).toBe(false); // scrolling
  expect(isSwipeStart({ dx: -60, dy: 0, vx: -1 })).toBe(false);
  expect(isBackSwipe({ dx: 120, dy: 0, vx: 0 })).toBe(true);
  expect(isBackSwipe({ dx: 50, dy: 0, vx: 0.1 })).toBe(false); // changed their mind
});

test("tabs, a running timer and a timed test stay put", () => {
  expect(canSwipeBack("/study/course")).toBe(true);
  for (const p of ["/", "/study", "/task/focus", "/study/quiz"]) expect(canSwipeBack(p)).toBe(false);
});
