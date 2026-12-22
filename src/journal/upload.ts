// Markdown files in, drafts out: the inverse of the write tab's .md export.
import { parse } from "../../shared/render.mjs";
import { baseName, ext } from "./importer";
import type { Draft } from "./store";

const MAX = 1_000_000; // drafts share localStorage's roughly 5 MB
const KNOWN = new Set(["title", "date", "summary", "tags", "kind", "draft"]);

export const isMarkdown = (f: File) => ["md", "markdown", "mdown", "mkd"].includes(ext(f));

export type Upload = Omit<Draft, "id" | "workspaceId" | "author">;

export async function readMarkdown(files: File[]) {
  const drafts: Upload[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    if (!isMarkdown(f) || f.size > MAX) { skipped.push(f.name); continue; }
    const { meta, body: raw } = parse((await f.text()).replace(/^\uFEFF/, ""));
    let body = raw.trim();
    let title = typeof meta.title === "string" ? meta.title : "";
    if (!title) {
      // no front matter title: a leading "# heading" is the title, else the file name
      const h1 = /^# +(.+?)(?: +#+)?[ \t]*(?:\r?\n|$)/.exec(body);
      title = h1 ? h1[1].trim() : baseName(f).replace(/^\d{4}-\d{2}-\d{2}-/, "");
      if (h1) body = body.slice(h1[0].length).trim();
    }
    const tags = Array.isArray(meta.tags) ? meta.tags : typeof meta.tags === "string" ? meta.tags.split(",") : [];
    drafts.push({
      title,
      body,
      kind: meta.kind === "script" || meta.kind === "note" ? meta.kind : "post",
      summary: typeof meta.summary === "string" ? meta.summary : "",
      tags: [...new Set(tags.map((t) => t.trim().replace(/^["'#]+|["']+$/g, "").toLowerCase()).filter(Boolean))],
      // a dated file keeps its date, so uploading a published post and publishing again updates it
      publishedDate: /^\d{4}-\d{2}-\d{2}/.exec(String(meta.date ?? ""))?.[0],
      extra: Object.fromEntries(Object.entries(meta).filter(([k, v]) => !KNOWN.has(k) && v !== "")),
      updated: Date.now(),
    });
  }
  return { drafts, skipped };
}

