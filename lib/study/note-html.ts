// Turns a study note (Markdown, code blocks, $LaTeX$) into one HTML page for
// a WebView. KaTeX writes MathML, which Android's WebView draws itself, so no
// fonts or stylesheets are fetched and notes work offline.

import { parseMarkdown, type Block, type Inline } from "../markdown/parse";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Display $$...$$ first, then inline $...$: no space just inside the dollars
// and no digit right after, so "$5 and $10" stays money.
const MATH = /\$\$([\s\S]+?)\$\$|\$(?!\s)((?:\\\$|[^$\n])+?)(?<!\s)\$(?!\d)/g;

function renderMath(tex: string, display: boolean): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const katex = require("katex") as typeof import("katex");
    return katex.renderToString(tex, { output: "mathml", displayMode: display, throwOnError: false, strict: "ignore" });
  } catch {
    return `<code>${esc(tex)}</code>`;
  }
}

function inline(nodes: Inline[]): string {
  return nodes
    .map((n) => {
      if (n.t === "text") return esc(n.v);
      if (n.t === "code") return `<code>${esc(n.v)}</code>`;
      if (n.t === "bold") return `<strong>${inline(n.children)}</strong>`;
      return `<em>${inline(n.children)}</em>`;
    })
    .join("");
}

function block(b: Block): string {
  switch (b.t) {
    case "h":
      return `<h${Math.min(b.level + 1, 6)}>${inline(b.inline)}</h${Math.min(b.level + 1, 6)}>`;
    case "code":
      return `<pre><code>${esc(b.v)}</code></pre>`;
    case "ul":
      return `<ul>${b.items.map((i) => `<li>${inline(i)}</li>`).join("")}</ul>`;
    case "ol":
      return `<ol>${b.items.map((i) => `<li>${inline(i)}</li>`).join("")}</ol>`;
    default:
      return `<p>${inline(b.inline)}</p>`;
  }
}

// The note's body as HTML. Math inside code blocks is left as typed.
export function noteBodyHtml(md: string): string {
  const math: string[] = [];
  const protectedMd = md
    .replace(/\r\n/g, "\n")
    .split(/(```[\s\S]*?(?:```|$))/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(MATH, (_, display: string | undefined, inl: string | undefined) => {
            math.push(renderMath((display ?? inl ?? "").trim(), display !== undefined));
            // A private-use character survives Markdown parsing and escaping untouched.
            return `${math.length - 1}`;
          }),
    )
    .join("");
  const html = parseMarkdown(protectedMd).map(block).join("\n");
  return html.replace(/(\d+)/g, (_, i: string) => math[Number(i)] ?? "");
}

export function notePageHtml(md: string, c: { text: string; muted: string; codeBg: string; accent: string }): string {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{margin:0;padding:0 2px;font:16px/1.5 -apple-system,Roboto,sans-serif;color:${c.text};background:transparent;word-wrap:break-word}
h2,h3,h4,h5,h6{margin:.8em 0 .3em;line-height:1.25}
pre{background:${c.codeBg};padding:10px;border-radius:10px;overflow-x:auto;font-size:13px}
code{font-family:monospace;background:${c.codeBg};padding:1px 4px;border-radius:4px}
pre code{background:none;padding:0}
math{font-size:1.1em}
math[display=block]{overflow-x:auto;overflow-y:hidden;padding:4px 0}
a{color:${c.accent}}
</style></head><body>${noteBodyHtml(md)}
<script>
function h(){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(String(document.documentElement.scrollHeight))}
window.onload=h;new ResizeObserver(h).observe(document.body);
</script></body></html>`;
}
