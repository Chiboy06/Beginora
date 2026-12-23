// Pure text-extraction helpers (no expo/jszip/pdfjs imports), so they're
// unit-testable in isolation. The I/O parsers in parsers.ts build on these.

export type DocKind = "txt" | "md" | "docx" | "pdf" | "pptx";

export class UnsupportedDocumentError extends Error {
  constructor(ext: string) {
    super(`Unsupported document type: ${ext || "unknown"}`);
    this.name = "UnsupportedDocumentError";
  }
}

// Thrown when a DOCX/PDF fails to parse (corrupt, encrypted, wrong type, or an
// unsupported runtime). Caught by the UI and shown as a clean bilingual message,
// instead of leaking a raw jszip/pdfjs internal string.
export class DocumentParseError extends Error {
  constructor(cause?: unknown) {
    super(cause instanceof Error ? cause.message : String(cause ?? "parse failed"));
    this.name = "DocumentParseError";
  }
}

// Map a filename/mime to a supported kind, or null if unsupported.
export function classifyDocument(
  filename: string,
  mime?: string | null,
): DocKind | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".txt")) return "txt";
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "md";
  if (lower.endsWith(".docx")) return "docx";
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".pptx")) return "pptx";
  // Fall back to mime when the extension is absent/ambiguous.
  if (mime) {
    if (mime === "application/pdf") return "pdf";
    if (mime.includes("wordprocessingml")) return "docx";
    if (mime.includes("presentationml")) return "pptx";
    if (mime === "text/markdown") return "md";
    if (mime.startsWith("text/")) return "txt";
  }
  return null;
}

const B64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

// Base64 → bytes without relying on atob/Buffer (unreliable under Hermes).
export function base64ToBytes(b64: string): Uint8Array {
  const lookup = new Uint8Array(256);
  for (let i = 0; i < B64_ALPHABET.length; i++) lookup[B64_ALPHABET.charCodeAt(i)] = i;
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, "");
  const len = clean.length;
  const pad = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  const byteLen = Math.max(0, Math.floor((len * 3) / 4) - pad);
  const bytes = new Uint8Array(byteLen);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const e0 = lookup[clean.charCodeAt(i)];
    const e1 = lookup[clean.charCodeAt(i + 1)];
    const e2 = lookup[clean.charCodeAt(i + 2)];
    const e3 = lookup[clean.charCodeAt(i + 3)];
    const chunk = (e0 << 18) | (e1 << 12) | (e2 << 6) | e3;
    if (p < byteLen) bytes[p++] = (chunk >> 16) & 0xff;
    if (p < byteLen) bytes[p++] = (chunk >> 8) & 0xff;
    if (p < byteLen) bytes[p++] = chunk & 0xff;
  }
  return bytes;
}

export function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

// Office equations (OMML) as $LaTeX$, so fractions, powers and roots survive.
// Anything unusual keeps its letters and loses only its layout.
function mathToTex(omml: string): string {
  let s = omml
    .replace(/<m:naryPr>[\s\S]*?<\/m:naryPr>/g, (p) => p.match(/<m:chr\b[^>]*m:val="([^"]*)"/)?.[1] ?? "∫") // which sign: sum or integral
    .replace(/<m:(\w+Pr)\b[^>]*(?:\/>|>[\s\S]*?<\/m:\1>)/g, "")
    .replace(/<m:(deg|sub|sup|e|num|den)\b[^>]*\/>/g, "<m:$1></m:$1>")
    .replace(/<(?!\/?m:(?:f|num|den|sSup|sSub|sSubSup|rad|deg|nary|d|e|sub|sup)>)[^>]+>/g, "");
  const x = "([^<]*)";
  for (let before = ""; before !== s; ) {
    before = s;
    s = s
      .replace(new RegExp(`<m:f><m:num>${x}</m:num><m:den>${x}</m:den></m:f>`, "g"), "\\frac{$1}{$2}")
      .replace(new RegExp(`<m:sSup><m:e>${x}</m:e><m:sup>${x}</m:sup></m:sSup>`, "g"), "{$1}^{$2}")
      .replace(new RegExp(`<m:sSub><m:e>${x}</m:e><m:sub>${x}</m:sub></m:sSub>`, "g"), "{$1}_{$2}")
      .replace(new RegExp(`<m:sSubSup><m:e>${x}</m:e><m:sub>${x}</m:sub><m:sup>${x}</m:sup></m:sSubSup>`, "g"), "{$1}_{$2}^{$3}")
      .replace(new RegExp(`<m:rad>(?:<m:deg>${x}</m:deg>)?<m:e>${x}</m:e></m:rad>`, "g"), (_, deg: string | undefined, e: string) => `\\sqrt${deg ? `[${deg}]` : ""}{${e}}`)
      .replace(new RegExp(`<m:nary>${x}<m:sub>${x}</m:sub><m:sup>${x}</m:sup><m:e>${x}</m:e></m:nary>`, "g"), "$1_{$2}^{$3} $4")
      .replace(new RegExp(`<m:d><m:e>${x}</m:e></m:d>`, "g"), "($1)");
  }
  return `$${s.replace(/<[^>]+>/g, "").trim()}$`;
}
const withMath = (xml: string, wrap: (tex: string) => string) =>
  xml.replace(/<m:oMath\b[^>]*>([\s\S]*?)<\/m:oMath>/g, (_, m: string) => wrap(mathToTex(m)));

// Text of one PowerPoint slide (or its speaker notes): each <a:p> paragraph on
// its own line, the text runs <a:t> joined, entities decoded.
export function slideXmlToText(xml: string): string {
  const paras = withMath(xml, (tex) => `<a:t>${tex}</a:t>`).split(/<\/a:p>/).map((p) =>
    decodeXmlEntities([...p.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => m[1]).join("")).trim(),
  );
  return paras.filter(Boolean).join("\n");
}

// Slide numbers of "ppt/slides/slide12.xml"-style paths, in slide order.
export function slideOrder(paths: string[], folder: "slides" | "notesSlides"): { n: number; path: string }[] {
  const re = folder === "slides" ? /^ppt\/slides\/slide(\d+)\.xml$/ : /^ppt\/notesSlides\/notesSlide(\d+)\.xml$/;
  return paths
    .map((path) => ({ path, m: path.match(re) }))
    .filter((x) => x.m)
    .map((x) => ({ n: Number(x.m![1]), path: x.path }))
    .sort((a, b) => a.n - b.n);
}

// Convert a WordprocessingML body to plain text: paragraph/line/tab tags become
// whitespace, everything else is stripped, entities decoded.
export function docxXmlToText(xml: string): string {
  let text = withMath(xml, (tex) => tex)
    .replace(/<w:tab\b[^>]*\/?>/g, "\t")
    .replace(/<w:br\b[^>]*\/?>/g, "\n")
    .replace(/<\/w:p>/g, "\n\n")
    .replace(/<[^>]+>/g, "");
  text = decodeXmlEntities(text);
  return text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
