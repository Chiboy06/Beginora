// Offline text extraction for imported documents. TXT/MD are read directly;
// DOCX is unzipped and its word/document.xml stripped to text; PDF text is
// extracted via pdfjs (lazy-loaded, worker disabled — runs on the JS thread).
//
// Pure string/byte helpers live in parse-util.ts; this module adds the file I/O
// and the fragile PDF path (pdfjs is imported lazily and guarded so a failure
// surfaces as a clean error instead of crashing import).

import * as FileSystem from "expo-file-system/legacy";
import JSZip from "jszip";
import * as NativePdf from "expo-pdf-text-extract";
import {
  classifyDocument,
  base64ToBytes,
  docxXmlToText,
  slideOrder,
  slideXmlToText,
  UnsupportedDocumentError,
  DocumentParseError,
} from "./parse-util";
import { installPdfPolyfills } from "./pdf-polyfills";

export {
  classifyDocument,
  UnsupportedDocumentError,
  DocumentParseError,
} from "./parse-util";
export type { DocKind } from "./parse-util";

async function parseDocx(uri: string): Promise<string> {
  try {
    const b64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const zip = await JSZip.loadAsync(b64, { base64: true });
    const entry = zip.file("word/document.xml");
    if (!entry) throw new Error("Not a valid .docx (missing word/document.xml)");
    const xml = await entry.async("string");
    return docxXmlToText(xml);
  } catch (err) {
    if (err instanceof DocumentParseError) throw err;
    throw new DocumentParseError(err);
  }
}

// Populate the main-thread pdfjs worker once. On Hermes there is no DOM and no
// web worker, so pdfjs can't load pdf.worker.js by URL; instead we import the
// worker module and expose its WorkerMessageHandler on globalThis, which pdfjs'
// fake-worker path picks up to run entirely on the JS thread.
let pdfWorkerReady = false;
async function ensurePdfWorker(pdfjs: typeof import("pdfjs-dist/legacy/build/pdf.mjs")) {
  if (pdfWorkerReady) return;
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const g = globalThis as { pdfjsWorker?: unknown };
  // The worker module's exports include WorkerMessageHandler.
  g.pdfjsWorker = worker;
  // Must be non-empty or pdfjs throws "No workerSrc specified" before falling
  // back to the main-thread handler.
  (pdfjs.GlobalWorkerOptions as { workerSrc: string }).workerSrc = "beginora-inline";
  pdfWorkerReady = true;
}

// A file opened for reading one page at a time (0-based).
export interface PageSource {
  total: number;
  page(index: number): Promise<string>;
  close(): Promise<void>;
}

// The phone's own reader works off the JS thread, so the app stays usable.
async function openPdfNative(uri: string): Promise<PageSource> {
  const total = await NativePdf.getPageCount(uri);
  return { total, page: async (i) => (await NativePdf.extractTextFromPage(uri, i + 1)).trim(), close: async () => {} };
}

async function openPdfJs(uri: string): Promise<PageSource> {
  const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  const data = base64ToBytes(b64);

  // Install DOM polyfills BEFORE importing pdfjs — it reads browser globals at
  // module-load time and would otherwise throw uncatchably under Hermes.
  installPdfPolyfills();

  // Lazy-load pdfjs so its bulk + Hermes quirks never touch app boot.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  await ensurePdfWorker(pdfjs);

  const loadingTask = pdfjs.getDocument({ data, useSystemFonts: false, disableFontFace: true });
  const pdf = await loadingTask.promise;
  return {
    total: pdf.numPages,
    page: async (i) => {
      const page = await pdf.getPage(i + 1);
      const content = await page.getTextContent();
      // Preserve line breaks (hasEOL) so the chunker sees paragraph structure.
      let line = "";
      for (const it of content.items as { str?: unknown; hasEOL?: boolean }[]) {
        if (typeof it.str === "string") line += it.str;
        if (it.hasEOL) line += "\n";
        else line += " ";
      }
      page.cleanup();
      return line.trim();
    },
    close: async () => {
      await loadingTask.destroy();
    },
  };
}

async function openPdf(uri: string): Promise<PageSource> {
  if (!NativePdf.isAvailable()) return openPdfJs(uri);
  try {
    return await openPdfNative(uri);
  } catch (e) {
    // A password stops both readers; for anything else pdfjs may still cope.
    if (/PASSWORD/.test(String((e as { code?: string }).code))) throw e;
    return openPdfJs(uri);
  }
}

// One page per slide. Speaker notes go under the slide text, because lecturers
// often put the explanation there. shortcut: notes are matched by file number,
// not through the slide's relationship file; that holds for decks saved by
// PowerPoint and Google Slides. Read the .rels files if a deck mismatches.
async function parsePptx(uri: string): Promise<string[]> {
  try {
    const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    const zip = await JSZip.loadAsync(b64, { base64: true });
    const paths = Object.keys(zip.files);
    const notes = new Map(slideOrder(paths, "notesSlides").map((x) => [x.n, x.path]));
    const slides = slideOrder(paths, "slides");
    if (!slides.length) throw new Error("Not a valid .pptx (no slides)");
    const pages: string[] = [];
    for (const s of slides) {
      const text = slideXmlToText(await zip.file(s.path)!.async("string"));
      const notePath = notes.get(s.n);
      // A notes page repeats its slide number as text: drop number-only lines.
      const note = notePath ? slideXmlToText(await zip.file(notePath)!.async("string")).replace(/^\d+$/gm, "").trim() : "";
      pages.push([text, note && `Notes: ${note}`].filter(Boolean).join("\n\n"));
    }
    return pages;
  } catch (err) {
    if (err instanceof DocumentParseError) throw err;
    throw new DocumentParseError(err);
  }
}

const inMemory = (pages: string[]): PageSource => ({ total: pages.length, page: async (i) => pages[i], close: async () => {} });

// Opens a document page by page: PDF pages, PowerPoint slides, or a single
// page for TXT, MD and DOCX. Throws UnsupportedDocumentError for unknown types,
// or a DocumentParseError when the file can't be read.
export async function openPages(uri: string, filename: string, mime?: string | null): Promise<PageSource> {
  const kind = classifyDocument(filename, mime);
  if (!kind) throw new UnsupportedDocumentError(filename.split(".").pop() ?? "");
  switch (kind) {
    case "txt":
    case "md":
      return inMemory([(await FileSystem.readAsStringAsync(uri)).trim()]);
    case "docx":
      return inMemory([await parseDocx(uri)]);
    case "pptx":
      return inMemory(await parsePptx(uri));
    case "pdf":
      return openPdf(uri);
  }
}

// The whole document as one string.
export async function parseDocument(
  uri: string,
  filename: string,
  mime?: string | null,
): Promise<string> {
  const file = await openPages(uri, filename, mime);
  try {
    const pages: string[] = [];
    for (let i = 0; i < file.total; i++) pages.push((await file.page(i)).trim());
    return pages.filter(Boolean).join("\n\n");
  } finally {
    await file.close();
  }
}
