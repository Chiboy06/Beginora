// Topic titles found in a file without any model: the first short line of each
// page or slide, plus numbered headings such as "2.1 Stacks" or "Chapter 3".

const NUMBERED = /^(?:(?:chapter|unit|module|topic|week|lecture|section|capitolo|unità|lezione)\s+\d+\s*[:.\-–]?\s*|\d{1,2}(?:\.\d{1,2}){0,2}[.)]?\s+)(?=\p{L})/iu;
const DULL =
  /^(?:contents|table of contents|outline|agenda|references|bibliography|thank you.*|questions\??|any questions\??|index|introduction|summary|conclusion|preface|acknowledg\w*|page \d+.*|notes:.*|figure.*|table \d.*|indice|bibliografia|grazie.*|domande\??|introduzione|conclusioni)$/i;

function clean(line: string): string {
  return line
    .replace(NUMBERED, "")
    .replace(/\s*\.{3,}\s*\d*$/, "") // dotted lines in a table of contents
    .replace(/\s*\((?:cont(?:inued|'d|\.)?|\d+\s*(?:\/|of)\s*\d+)\)\s*$/i, "")
    .replace(/[\s:;,.\-–]+$/, "")
    .trim();
}

function isTitle(t: string): boolean {
  if (t.length < 3 || t.length > 70 || DULL.test(t)) return false;
  const words = t.split(/\s+/);
  if (words.length > 9 || !/^[\p{Lu}\d]/u.test(t)) return false;
  // Mostly letters: skips dates, course codes on their own, links and formulas.
  const letters = (t.match(/\p{L}/gu) ?? []).length;
  return letters / t.length > 0.6 && !/https?:|www\.|@/.test(t);
}

export function findTopics(pages: string[], max = 25): string[] {
  const firsts = pages.map((p) => p.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean));
  // A line that opens many pages is a running header, not a topic.
  const seen = new Map<string, number>();
  for (const lines of firsts) for (const l of new Set(lines.slice(0, 2))) seen.set(l, (seen.get(l) ?? 0) + 1);
  const header = (l: string) => (seen.get(l) ?? 0) > Math.max(3, pages.length * 0.2);

  const out = new Map<string, string>();
  const add = (raw: string) => {
    const t = clean(raw);
    if (isTitle(t) && !out.has(t.toLowerCase())) out.set(t.toLowerCase(), t);
  };
  for (const lines of firsts) {
    const top = lines.find((l) => !header(l) && !/^\d+$/.test(l));
    if (top && pages.length > 1) add(top);
    for (const l of lines) if (l !== top && NUMBERED.test(l) && l.length < 80) add(l);
  }
  const all = [...out.values()];
  if (all.length <= max) return all;
  // Too many (one per slide): keep an even spread in reading order.
  return Array.from({ length: max }, (_, i) => all[Math.floor((i * all.length) / max)]);
}
