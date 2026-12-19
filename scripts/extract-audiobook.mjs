// Extracts a PDF's text into the same narration-chunk shape the live app
// produces client-side (src/audiobook/textProcessing.ts), so a book can be
// seeded into the repo as a static asset under public/audiobooks/ --
// available to the app on any device immediately via a plain fetch(), not
// only on the one phone it might also be added from locally.
//
// Shells out to `pdftotext` (poppler-utils) rather than running pdfjs-dist
// in Node: it already does the page/line reconstruction job pdfjs's text
// items need position-based heuristics for, with no extra dependency.
// Deliberately NOT wired into `npm run build` -- this is a manual,
// run-once-per-book dev tool, not something every deploy should depend on
// an external system binary for.
//
// Usage: node scripts/extract-audiobook.mjs <path-to-pdf> [--id <slug>] [--title "..."] [--author "..."]
//
// IMPORTANT: this repository is public. The output JSON contains the
// book's full extracted text, readable/downloadable by anyone. Only run
// this on a PDF you actually have the right to redistribute (the author's
// own freely-shared copy, public domain, something you wrote yourself) --
// never a purchased or otherwise copyrighted book without redistribution
// rights. That's a per-book judgment call this script has no way to make
// for you.

import { execFileSync } from "child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { basename, dirname, join } from "path";
import { fileURLToPath } from "url";
import { processPagesIntoBook } from "../src/audiobook/textProcessing.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const outDir = join(root, "public", "audiobooks");
const indexPath = join(outDir, "index.json");

const args = process.argv.slice(2);
const pdfPath = args[0];
if (!pdfPath || pdfPath.startsWith("--")) {
  console.error(
    'Usage: node scripts/extract-audiobook.mjs <path-to-pdf> [--id <slug>] [--title "..."] [--author "..."]'
  );
  process.exit(1);
}

function flagValue(name) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

function slugify(s) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

let text;
try {
  // -layout preserves each line's original horizontal position -- without
  // it, a table-of-contents row's dot-leader-aligned page number often
  // lands on its own separate output line (pdftotext's default reading
  // order treats the wide gap before a right-aligned number as a column
  // break), which silently defeats chapter detection below (it expects
  // "title . . . N" on one line, matching how pdfjs's Y-position-based
  // line reconstruction already sees it in the browser).
  text = execFileSync("pdftotext", ["-layout", pdfPath, "-"], {
    maxBuffer: 1024 * 1024 * 64,
  }).toString("utf8");
} catch (err) {
  console.error(
    "pdftotext failed -- is poppler-utils installed? (apt-get install poppler-utils / brew install poppler)"
  );
  console.error(err.message);
  process.exit(1);
}

const pages = text.split("\f").map((page) => page.split("\n"));
const filename = basename(pdfPath);
const { title: guessedTitle, chunks, chapters } = processPagesIntoBook(pages, undefined, filename);

const title = flagValue("title") || guessedTitle;
const author = flagValue("author");
const id = flagValue("id") || slugify(title) || slugify(filename.replace(/\.pdf$/i, ""));

if (chunks.length === 0) {
  console.error("No narratable text extracted -- is this a scanned/image-only PDF?");
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `${id}.json`), JSON.stringify({ id, title, author, chunks, chapters }));

const index = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, "utf8")) : [];
const entry = { id, title, author, totalChunks: chunks.length };
const next = [...index.filter((b) => b.id !== id), entry];
writeFileSync(indexPath, JSON.stringify(next, null, 2));

console.log(
  `Wrote public/audiobooks/${id}.json (${chunks.length} chunks, ${chapters.length} chapters detected, title "${title}")`
);
console.log(`Updated public/audiobooks/index.json (${next.length} book${next.length === 1 ? "" : "s"})`);
