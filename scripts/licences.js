// Writes assets/licences.json: every shipped npm package with its licence and
// copyright line, plus one full text per licence. Run: node scripts/licences.js
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const lock = require("../package-lock.json").packages;
const packages = [];
const texts = {};
const rename = { "(MIT OR GPL-3.0-or-later)": "MIT", "(BSD-3-Clause OR GPL-2.0)": "BSD-3-Clause", "(MIT OR Apache-2.0)": "MIT", "(MIT OR CC0-1.0)": "MIT" };

for (const [dir, info] of Object.entries(lock)) {
  const full = path.join(root, dir);
  if (!dir || info.dev || info.link || !fs.existsSync(full)) continue;
  const file = fs.readdirSync(full).find((f) => /^(licen[cs]e|copying)/i.test(f) && fs.statSync(path.join(full, f)).isFile());
  const text = file ? fs.readFileSync(path.join(full, file), "utf8").replace(/\r/g, "").trim() : "";
  const id = info.license ?? require(path.join(full, "package.json")).license ?? "unknown";
  const licence = rename[id] ?? String(id.type ?? id);
  const holder = text.split("\n").map((l) => l.trim()).find((l) => /^(copyright|\(c\)|©)/i.test(l) && /\d{4}|\(c\)|©/i.test(l) && !/\[yyyy\]|\{yyyy\}/.test(l));
  packages.push([`${dir.replace(/^.*node_modules\//, "")} ${info.version}`, licence, holder?.slice(0, 160) ?? ""]);
  // Files can hold several licences; the shortest is the plain text of this one.
  if (text.length > 400 && (!texts[licence] || text.length < texts[licence].length)) texts[licence] = text;
}
packages.sort((a, b) => a[0].localeCompare(b[0]));
fs.writeFileSync(path.join(root, "assets/licences.json"), JSON.stringify({ packages, texts }));
const count = {};
for (const p of packages) count[p[1]] = (count[p[1]] ?? 0) + 1;
console.log(packages.length, count, "no text:", Object.keys(count).filter((l) => !texts[l]));
