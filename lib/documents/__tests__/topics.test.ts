import { findTopics } from "../topics";

describe("findTopics", () => {
  it("takes slide titles, without repeats, running headers or dull pages", () => {
    const pages = [
      "University of Lagos\nStacks\nLast in, first out",
      "University of Lagos\nStacks (cont.)\npush and pop",
      "University of Lagos\nQueues\nFirst in, first out",
      "University of Lagos\nReferences\nKnuth",
      "University of Lagos\nBinary Trees\nroot, left, right",
    ];
    expect(findTopics(pages)).toEqual(["Stacks", "Queues", "Binary Trees"]);
  });

  it("takes numbered headings from a one-page file and drops contents dots", () => {
    expect(findTopics(["CSC201 notes\n1. Limits and Continuity ........ 3\n2.1 Derivatives\nthis is a sentence, not a heading\nChapter 3: Integration"])).toEqual([
      "Limits and Continuity", "Derivatives", "Integration",
    ]);
  });

  it("skips sentences, links and formulas, and caps the list in order", () => {
    expect(findTopics(["the first line is lower case\nx", "https://example.com\ny", "E = mc^2 + 4 / 7\nz"])).toEqual([]);
    const names = "Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa".split(" ");
    const many = findTopics(names.map((n) => `${n} waves\nbody`), 4);
    expect(many).toHaveLength(4);
    expect(many[0]).toBe("Alpha waves");
  });
});
