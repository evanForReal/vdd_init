// pdfjs-dist is a genuinely large dependency (its own code plus a ~1.2MB
// worker) that only this one module needs -- a static import would pull it
// into every page's initial bundle (home screen, workout tracking, etc.)
// even though almost nobody opens the audiobook module on a given visit.
// Loading it with a dynamic import lets Vite split it into its own chunk,
// fetched only when a PDF is actually being extracted.
import type * as PdfjsLib from "pdfjs-dist";
import type { AudiobookChunk, Chapter } from "./types";
import { processPagesIntoBook } from "./textProcessing";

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
  chapters: Chapter[];
}

// Reconstructs a page's visual lines from pdfjs's flat stream of
// positioned text items, by starting a new line wherever the next item's
// baseline y-coordinate jumps -- there's no explicit "line" concept in a
// PDF's content stream, only absolutely-positioned glyphs/runs.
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

export async function extractBookFromPdf(file: File): Promise<ExtractedBook> {
  const pdfjsLib = await loadPdfjs();
  const buffer = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data: buffer }).promise;

  const metadata = await doc.getMetadata().catch(() => null);
  const info = (metadata?.info ?? {}) as { Title?: string; Author?: string };

  const pages: string[][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    pages.push(await extractPageLines(await doc.getPage(i)));
  }

  const { title, chunks, chapters } = processPagesIntoBook(pages, info.Title, file.name);

  return { title, author: info.Author?.trim() || undefined, chunks, chapters };
}
