// Every screen text has Italian, and every route in the app points at a file.
import fs from "fs";
import path from "path";
import ts from "typescript";
import { IT } from "../it";

const root = path.join(__dirname, "../../..");
const walk = (dir: string): string[] =>
  fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith(".tsx") ? [`${dir}/${e.name}`] : []));
// Developer screens stay in English.
const files = [...walk("app"), ...walk("components")].filter((f) => !/diagnostics|mcp|FlameIndicator/.test(f));
const parse = (f: string) => ts.createSourceFile(f, fs.readFileSync(path.join(root, f), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
// Names and formats that are the same in both languages.
const SAME = /^(Beginora|English|Italiano|OpenRouter|Groq|OpenAI|Gemini|OK|PDF|HuggingFace|Telegram|org\/repo-GGUF|GB RAM ·|name@example\.com|hh:mm|https:\/\/api\.example\.com\/v1|\/add, \/next, \/stuck, \/done|09:00-11:00 study)$/;

test("no English-only text on screens", () => {
  const missing: string[] = [];
  for (const f of files) {
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && n.expression.getText() === "tx") {
        const key = n.arguments[0];
        if (ts.isStringLiteral(key) && !(key.text in IT)) missing.push(`${f}: no Italian for "${key.text}"`);
      }
      const attr = ts.isStringLiteral(n) && ts.isJsxAttribute(n.parent) && /^(label|title|placeholder|accessibilityLabel|accessibilityHint|hint|sub)$/.test(n.parent.name.getText());
      const text = ts.isJsxText(n) || attr ? (n as ts.JsxText | ts.StringLiteral).text.replace(/\s+/g, " ").trim() : "";
      if (/[A-Za-z]{2}/.test(text) && !SAME.test(text)) missing.push(`${f}: "${text}"`);
      ts.forEachChild(n, visit);
    };
    visit(parse(f));
  }
  expect(missing).toEqual([]);
});

test("Italian keeps every blank the English has", () => {
  // Plural endings such as "course{1}" have no Italian counterpart.
  const blanks = (s: string) => (s.match(/(?<![a-z])\{\d\}/g) ?? []).sort().join();
  expect(Object.entries(IT).filter(([en, it]) => blanks(en) !== blanks(it) && !/[a-z]\{\d\}|\{0\} (old )?\{1\}/.test(en))).toEqual([]);
});

test("every registered screen has a file", () => {
  const names = [...fs.readFileSync(path.join(root, "app/_layout.tsx"), "utf8").matchAll(/Stack\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]);
  expect(names.length).toBeGreaterThan(30);
  const exists = (n: string) => [`app/${n}.tsx`, `app/${n}/index.tsx`, `app/${n}/_layout.tsx`].some((f) => fs.existsSync(path.join(root, f)));
  expect(names.filter((n) => !exists(n))).toEqual([]);
});

test("no text is translated once at load, before the language is known", () => {
  const frozen: string[] = [];
  for (const f of files) {
    const visit = (n: ts.Node) => {
      if (ts.isFunctionLike(n)) return;
      if (ts.isCallExpression(n) && /^t[rx]$/.test(n.expression.getText())) frozen.push(`${f}: ${n.getText().slice(0, 60)}`);
      ts.forEachChild(n, visit);
    };
    visit(parse(f));
  }
  expect(frozen).toEqual([]);
});
