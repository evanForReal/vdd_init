// pdfjs-dist is a genuinely large dependency (its own code plus a ~1.2MB
// worker) that only this one module needs -- a static import would pull it
// into every page's initial bundle (home screen, workout tracking, etc.)
// even though almost nobody opens the audiobook module on a given visit.
// Loading it with a dynamic import lets Vite split it into its own chunk,
// fetched only when a PDF is actually being extracted.
import type * as PdfjsLib from "pdfjs-dist";
import type { AudiobookChunk } from "./types";

let pdfjsPromise: Promise<typeof PdfjsLib> | null = null;

function loadPdfjs(): Promise<typeof PdfjsLib> {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import("pdfjs-dist"),
      // Vite's `?url` import bundles the worker as its own asset and
      // resolves it relative to the configured `base` ("./" here, for
      // GitHub Pages) -- the same mechanism already used for binary assets
      // elsewhere in this app.
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]).then(([pdfjsLib, workerUrlModule]) => {
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrlModule.default;
      return pdfjsLib;
    });
  }
  return pdfjsPromise;
}

export interface ExtractedBook {
  title: string;
  author?: string;
  chunks: AudiobookChunk[];
}

// Characters outside printable ranges -- control characters and the Private
// Use Area -- show up when a PDF's font has no proper ToUnicode mapping
// (common for math/symbol fonts in academic PDFs). There's no general fix
// for this short of a font-specific glyph table, which is out of scope here
// (tracked in docs/audiobook/issues.md); stripping them at least keeps
// narration text clean instead of speaking replacement-character garbage.
const UNPRINTABLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ue000-\uf8ff]/g;

// A line that repeats verbatim as the first-or-last line of more than this
// fraction of pages is treated as a running header/footer (book title,
// chapter name, page number row) and dropped everywhere it appears.
const HEADER_FOOTER_THRESHOLD = 0.4;
const HEADER_FOOTER_MIN_PAGES = 5;

const PAGE_NUMBER_LINE = /^[ivxlcdm]+$|^\d{1,4}$/i;
// A table-of-contents row: "Chapter Title . . . . . 36" -- narrating the
// dot leaders is worse than dropping the line outright.
const TOC_LEADER_LINE = /\.{3,}\s*\d{1,4}\s*$/;

async function extractPageLines(page: PdfjsLib.PDFPageProxy): Promise<string[]> {
  const content = await page.getTextContent();
  const lines: string[] = [];
  let current = "";
  let lastY: number | null = null;
  for (const item of content.items) {
    if (!("str" in item)) continue;
    const y = item.transform[5];
    if (lastY !== null && Math.abs(y - lastY) > 2) {
      if (current.trim()) lines.push(current.trim());
      current = "";
    }
    current += item.str;
    lastY = y;
  }
  if (current.trim()) lines.push(current.trim());
  return lines;
}

function stripRunningHeadersFooters(pages: string[][]): string[][] {
  if (pages.length < HEADER_FOOTER_MIN_PAGES) return pages;
  const edgeCounts = new Map<string, number>();
  for (const lines of pages) {
    const edges = new Set([lines[0], lines[lines.length - 1]].filter(Boolean));
    for (const edge of edges) {
      const key = edge.toLowerCase();
      edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
    }
  }
  const threshold = pages.length * HEADER_FOOTER_THRESHOLD;
  const repeated = new Set(
    [...edgeCounts.entries()].filter(([, count]) => count >= threshold).map(([key]) => key)
  );
  if (repeated.size === 0) return pages;
  // The book's own title is routinely ALSO its running header -- stripping
  // it everywhere it repeats would strip it off the title page too, where
  // it isn't noise, it's the one place it's the actual content. Only the
  // first page is exempt; a running header legitimately starts repeating
  // from the first page *of body text* on, which this book doesn't have.
  return pages.map((lines, i) =>
    i === 0 ? lines : lines.filter((line) => !repeated.has(line.toLowerCase()))
  );
}

// Joins a page's lines into one flowing text blob, merging a hyphenated
// word broken across a line wrap ("entro-" / "py" -> "entropy") instead of
// leaving a literal hyphen and space in the narration.
function joinLinesDehyphenated(lines: string[]): string {
  let out = "";
  for (const line of lines) {
    if (/[a-z]-$/.test(out)) {
      out = out.slice(0, -1) + line;
    } else {
      out = out ? `${out} ${line}` : line;
    }
  }
  return out;
}

// A pragmatic sentence splitter: break after sentence-ending punctuation
// followed by whitespace and a capital letter or opening quote. Good enough
// for prose; chunk boundaries are what progress/resume are tracked
// against, so sentence-level granularity is actually finer than the
// paragraph-level a "real" layout parser would give.
function splitIntoSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=["'\u2018\u201c]?[A-Z0-9])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// A title page, dedication, or heading line often has no terminal
// punctuation ("To my wife, Lisa Raphals"), so the sentence splitter above
// would otherwise glue it onto the start of whatever body text follows it
// -- including across a page break, onto a completely unrelated page's
// opening sentence. Splitting sentences per PAGE rather than over the
// whole flattened document (joining the resulting lists after) keeps a
// short front-matter page as its own short chunk instead. A real sentence
// that spans a page break still gets cut there, which is a smaller,
// rarer cost than the alternative.
function splitPagesIntoSentences(pageTexts: string[]): string[] {
  return pageTexts.flatMap((text) => splitIntoSentences(text));
}

const TARGET_CHUNK_CHARS = 220;
const MAX_CHUNK_CHARS = 420;

// Merges short adjacent sentences up to a target length (fewer, more
// natural-sounding utterances) and hard-splits any single sentence that
// still exceeds a cap (rare run-ons) at a word boundary, since very long
// utterances are where SpeechSynthesis truncation bugs show up.
function chunkSentences(sentences: string[]): AudiobookChunk[] {
  const chunks: AudiobookChunk[] = [];
  let buffer = "";
  for (const sentence of sentences) {
    const candidate = buffer ? `${buffer} ${sentence}` : sentence;
    if (candidate.length <= TARGET_CHUNK_CHARS) {
      buffer = candidate;
      continue;
    }
    if (buffer) {
      chunks.push({ text: buffer });
      buffer = "";
    }
    if (sentence.length <= MAX_CHUNK_CHARS) {
      buffer = sentence;
    } else {
      const words = sentence.split(" ");
      let piece = "";
      for (const word of words) {
        const next = piece ? `${piece} ${word}` : word;
        if (next.length > MAX_CHUNK_CHARS && piece) {
          chunks.push({ text: piece });
          piece = word;
        } else {
          piece = next;
        }
      }
      buffer = piece;
    }
  }
  if (buffer) chunks.push({ text: buffer });
  return chunks;
}

// A PDF's metadata "Title" field is sometimes misused for a URL or
// identifier rather than the book's actual title (seen in practice: an
// academic PDF whose Title was its own source-page URL). A value that
// looks like one is treated as absent rather than trusted.
function looksLikeTitle(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 150) return false;
  return !/^https?:|^www\.|:\/\//i.test(trimmed);
}

function cleanedFilenameTitle(filename: string): string {
  return filename
    .replace(/\.pdf$/i, "")
    .replace(/^[0-9a-f]{6,}-/i, "") // an upload system's id prefix, if any
    .replace(/[_-]+/g, " ")
    .trim();
}

export async function extractBookFromPdf(file: File): Promise<ExtractedBook> {
  const pdfjsLib = await loadPdfjs();
  const buffer = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data: buffer }).promise;

  const metadata = await doc.getMetadata().catch(() => null);
  const info = (metadata?.info ?? {}) as { Title?: string; Author?: string };

  const pages: string[][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const lines = (await extractPageLines(page)).filter(
      (line) => !PAGE_NUMBER_LINE.test(line) && !TOC_LEADER_LINE.test(line)
    );
    pages.push(lines);
  }

  const cleanedPages = stripRunningHeadersFooters(pages);
  const pageTexts = cleanedPages.map((lines) =>
    joinLinesDehyphenated(lines).replace(UNPRINTABLE, " ").replace(/\s+/g, " ").trim()
  );

  const firstPageFirstLine = cleanedPages[0]?.[0]?.trim();
  const title =
    (looksLikeTitle(info.Title) && info.Title!.trim()) ||
    (firstPageFirstLine && firstPageFirstLine.length <= 100 && firstPageFirstLine) ||
    cleanedFilenameTitle(file.name) ||
    "untitled";

  const chunks = chunkSentences(splitPagesIntoSentences(pageTexts));

  return {
    title,
    author: info.Author?.trim() || undefined,
    chunks,
  };
}
