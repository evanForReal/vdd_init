// Pure, environment-agnostic text-cleanup/chunking heuristics -- no pdfjs,
// no DOM, nothing browser-only. Two call sites share this: the live
// in-browser converter (src/audiobook/textExtract.ts, pages reconstructed
// from pdfjs text-item positions) and the build-time Node script
// (scripts/extract-audiobook.mjs, pages from `pdftotext`'s own page
// breaks). Both just need to produce "pages of lines" in whatever way
// suits their environment and hand it to processPagesIntoBook below --
// the actual cleanup/narration-chunking logic lives in exactly one place,
// so the two paths can never quietly drift apart.
import type { AudiobookChunk } from "./types";

export interface Chapter {
  title: string;
  chunkIndex: number;
}

export interface ProcessedBook {
  title: string;
  chunks: AudiobookChunk[];
  chapters: Chapter[];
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
// A table-of-contents row: "Chapter Title . . . . . 36" -- captured (not
// just dropped) so the title can be used for chapter detection below;
// narrating the dot leaders themselves is worse than dropping the line.
// The dot leader itself is matched as "a dot, then optional whitespace,
// repeated 3+ times" rather than a run of 3+ literal consecutive dots --
// real PDFs commonly space the dots out ("THE FOO . . . . . 12"), which a
// bare `\.{3,}` silently never matches at all.
const TOC_ENTRY = /^(.{3,80}?)(?:\.\s*){3,}\d{1,4}\s*$/;

function normalizeHeading(s: string): string {
  return s
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

// A book's table of contents names its chapters; this just harvests those
// titles from the raw page lines (before any cleanup), so they can be
// matched back up against the actual heading line each chapter starts
// with in the body (see locateChapterStarts) -- PDFs don't carry a
// structural TOC the way EPUB/MOBI do, so this is the only signal
// available short of a real layout parser.
function extractTocTitles(rawPages: string[][]): string[] {
  const titles: string[] = [];
  for (const lines of rawPages) {
    for (const line of lines) {
      const m = TOC_ENTRY.exec(line.trim());
      if (m) titles.push(m[1].trim());
    }
  }
  return titles;
}

// Finds each TOC title's actual heading line in the body -- its first
// occurrence as some page's own first line, searched in TOC order and
// never backwards once a title is found, so an accidental repeat of a
// short title elsewhere can't attach two chapters to the same page. This
// is more robust than trusting the TOC's own printed page numbers, which
// routinely use a different numbering scheme (roman numerals, a restart
// at "1" after front matter) than this pipeline's own page array index.
function locateChapterStarts(cleanedPages: string[][], tocTitles: string[]): Map<number, string> {
  const starts = new Map<number, string>();
  if (tocTitles.length < 2) return starts; // not enough signal to trust as a real TOC
  let searchFrom = 0;
  for (const title of tocTitles) {
    const normTitle = normalizeHeading(title);
    if (!normTitle) continue;
    for (let p = searchFrom; p < cleanedPages.length; p++) {
      const firstLine = cleanedPages[p][0];
      if (firstLine && normalizeHeading(firstLine) === normTitle) {
        starts.set(p, title);
        searchFrom = p + 1;
        break;
      }
    }
  }
  return starts;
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
// followed by whitespace and a capital letter or opening quote. Good
// enough for prose; sentences are the unit chunks are built from below,
// never split mid-sentence.
function splitIntoSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=["'\u2018\u201c]?[A-Z0-9])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

interface TaggedSentence {
  text: string;
  page: number;
}

// A title page, dedication, or heading line often has no terminal
// punctuation ("To my wife, Lisa Raphals"), so the sentence splitter above
// would otherwise glue it onto the start of whatever body text follows it
// -- including across a page break, onto a completely unrelated page's
// opening sentence. Splitting sentences per PAGE rather than over the
// whole flattened document (joining the resulting lists after) keeps a
// short front-matter page as its own short chunk instead. A real sentence
// that spans a page break still gets cut there, which is a smaller,
// rarer cost than the alternative. Each sentence is tagged with its page
// of origin so chunks (below) can later be matched back up to chapters.
function splitPagesIntoSentences(pageTexts: string[]): TaggedSentence[] {
  return pageTexts.flatMap((text, page) => splitIntoSentences(text).map((s) => ({ text: s, page })));
}

// Paragraph-ish, not sentence-ish: a handful of sentences per chunk is far
// closer to how a real audiobook is paced (a continuous reading voice,
// occasionally silent at a paragraph break) than one utterance per
// sentence, which is both why it sounded like "1000 stanzas to click
// through" and why there were a thousand-plus possible gap points for any
// per-utterance latency to show up at. Fewer, larger chunks means fewer
// transitions, period -- independent of whatever the player does to make
// each individual transition tighter (see tts.ts's lookahead queue).
const TARGET_CHUNK_CHARS = 1400;
const MAX_CHUNK_CHARS = 2600;

interface TaggedChunk {
  text: string;
  /** Page of this chunk's first constituent sentence -- used to locate
   *  which chunk a detected chapter heading actually falls in, not
   *  exposed on the public AudiobookChunk type. */
  page: number;
}

// Merges adjacent sentences up to a target length (fewer, more
// natural-sounding utterances) and hard-splits any single sentence that
// still exceeds a cap (rare run-ons) at a word boundary, since very long
// utterances are where SpeechSynthesis truncation bugs show up.
function chunkSentences(sentences: TaggedSentence[]): TaggedChunk[] {
  const chunks: TaggedChunk[] = [];
  let buffer = "";
  let bufferPage = 0;
  for (const { text: sentence, page } of sentences) {
    const wasEmpty = buffer === "";
    const candidate = buffer ? `${buffer} ${sentence}` : sentence;
    if (candidate.length <= TARGET_CHUNK_CHARS) {
      if (wasEmpty) bufferPage = page;
      buffer = candidate;
      continue;
    }
    if (buffer) {
      chunks.push({ text: buffer, page: bufferPage });
      buffer = "";
    }
    bufferPage = page;
    if (sentence.length <= MAX_CHUNK_CHARS) {
      buffer = sentence;
    } else {
      const words = sentence.split(" ");
      let piece = "";
      for (const word of words) {
        const next = piece ? `${piece} ${word}` : word;
        if (next.length > MAX_CHUNK_CHARS && piece) {
          chunks.push({ text: piece, page });
          piece = word;
        } else {
          piece = next;
        }
      }
      buffer = piece;
    }
  }
  if (buffer) chunks.push({ text: buffer, page: bufferPage });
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

/**
 * Turns raw "pages of lines" (however the caller got there -- pdfjs
 * Y-position reconstruction in the browser, `pdftotext`'s own page/line
 * breaks at build time) into a titled, chunked, narration-ready book, plus
 * a best-effort chapter list for navigation. `metadataTitle` is whatever a
 * PDF's embedded Title field said, if anything; `sourceFilename` is the
 * last-resort fallback.
 */
export function processPagesIntoBook(
  rawPages: string[][],
  metadataTitle: string | undefined,
  sourceFilename: string
): ProcessedBook {
  const tocTitles = extractTocTitles(rawPages);

  const pages = rawPages.map((lines) =>
    lines.map((l) => l.trim()).filter((line) => line && !PAGE_NUMBER_LINE.test(line) && !TOC_ENTRY.test(line))
  );

  const cleanedPages = stripRunningHeadersFooters(pages);
  const pageTexts = cleanedPages.map((lines) =>
    joinLinesDehyphenated(lines).replace(UNPRINTABLE, " ").replace(/\s+/g, " ").trim()
  );

  const firstPageFirstLine = cleanedPages[0]?.[0]?.trim();
  const title =
    (looksLikeTitle(metadataTitle) && metadataTitle.trim()) ||
    (firstPageFirstLine && firstPageFirstLine.length <= 100 && firstPageFirstLine) ||
    cleanedFilenameTitle(sourceFilename) ||
    "untitled";

  const taggedChunks = chunkSentences(splitPagesIntoSentences(pageTexts));

  const chapterPageStarts = locateChapterStarts(cleanedPages, tocTitles);
  const chapters: Chapter[] = [];
  for (const [pageIndex, chapterTitle] of chapterPageStarts) {
    const chunkIndex = taggedChunks.findIndex((c) => c.page >= pageIndex);
    if (chunkIndex >= 0) chapters.push({ title: chapterTitle, chunkIndex });
  }
  chapters.sort((a, b) => a.chunkIndex - b.chunkIndex);
  const dedupedChapters = chapters.filter((c, i) => i === 0 || c.chunkIndex !== chapters[i - 1].chunkIndex);

  const chunks: AudiobookChunk[] = taggedChunks.map(({ text }) => ({ text }));

  return { title, chunks, chapters: dedupedChapters };
}
