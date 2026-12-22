import { toRows } from "../read-text";
import { pickThreads } from "../speed-test";

jest.mock("../llm-engine", () => ({}));
jest.mock("../perf-config", () => ({}));

test("table cells on one line of the photo stay together, left to right", () => {
  const cell = (text: string, x: number, y: number) => ({ text, x, y, height: 20 });
  expect(toRows([cell("8:30-10", 200, 104), cell("MTH101", 0, 150), cell("CSC201", 0, 100), cell("Wed", 100, 148), cell("Mon", 100, 98)]))
    .toBe("CSC201  Mon  8:30-10\nMTH101  Wed");
  expect(toRows([])).toBe("");
});

test("the fastest thread count wins, fewer threads on a near tie", () => {
  expect(pickThreads([{ threads: 2, perSecond: 6 }, { threads: 4, perSecond: 11 }, { threads: 6, perSecond: 8 }])).toBe(4);
  expect(pickThreads([{ threads: 2, perSecond: 6 }, { threads: 4, perSecond: 10.8 }, { threads: 6, perSecond: 11 }])).toBe(4);
  expect(pickThreads([{ threads: 2, perSecond: 0 }])).toBeNull();
});
