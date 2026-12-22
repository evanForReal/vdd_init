// Published writing ships inside the app build, so the read tab works offline and matches the public site.
import { parse, readingMinutes, slugify } from "../../shared/render.mjs";

export interface Post {
  slug: string;
  title: string;
  date: string;
  summary: string;
  tags: string[];
  art?: string;
  body: string;
  minutes: number;
}

const files = import.meta.glob("/posts/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export const POSTS: Post[] = Object.entries(files)
  .map(([path, src]) => {
    const { meta, body } = parse(src);
    const file = path.split("/").pop()!.replace(/\.md$/, "");
    const tags = Array.isArray(meta.tags) ? meta.tags : meta.tags ? [String(meta.tags)] : [];
    return {
      slug: String(meta.slug || slugify(file.replace(/^\d{4}-\d{2}-\d{2}-/, ""))),
      title: String(meta.title || file),
      date: String(meta.date || ""),
      summary: String(meta.summary || ""),
      tags,
      art: typeof meta.art === "string" ? meta.art : undefined,
      body,
      minutes: readingMinutes(body),
      draft: meta.draft === true,
    };
  })
  .filter((p) => !p.draft)
  .sort((a, b) => b.date.localeCompare(a.date));
