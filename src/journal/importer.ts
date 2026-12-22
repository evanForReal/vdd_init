// Turns dropped, pasted or picked files into notes. Audio is stored in IndexedDB; text becomes the
// note body. A text file sharing an audio file's base name becomes that recording's transcript.
import { clip, putAudio, suggestBullets, uid, type Note } from "./store";

const AUDIO_EXT: Record<string, string> = {
  m4a: "audio/mp4", m4b: "audio/mp4", mp4: "audio/mp4", aac: "audio/aac", mp3: "audio/mpeg", wav: "audio/wav",
  caf: "audio/x-caf", qta: "video/quicktime", mov: "video/quicktime", ogg: "audio/ogg", oga: "audio/ogg",
  opus: "audio/ogg", webm: "audio/webm", flac: "audio/flac", aif: "audio/aiff", aiff: "audio/aiff",
  "3gp": "audio/3gpp", amr: "audio/amr",
};
const TEXT_EXT = new Set(["txt", "text", "md", "markdown", "rtf", "html", "htm", "srt", "vtt", "csv", "tsv", "json", "org", "tex"]);

export const ext = (f: File) => (/\.([^.]+)$/.exec(f.name)?.[1] ?? "").toLowerCase();
export const baseName = (f: File) => f.name.replace(/\.[^.]+$/, "") || f.name;

function isAudio(f: File) {
  return f.type.startsWith("audio/") || ext(f) in AUDIO_EXT || (f.type.startsWith("video/") && ext(f) in AUDIO_EXT);
}
function isText(f: File) {
  return TEXT_EXT.has(ext(f)) || f.type.startsWith("text/") || f.type === "application/json" || f.type === "application/rtf";
}

export function audioLength(blob: Blob): Promise<number | undefined> {
  return new Promise((res) => {
    const a = new Audio();
    const url = URL.createObjectURL(blob);
    let settled = false;
    const done = (v?: number) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      res(v);
    };
    a.preload = "metadata";
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) && a.duration > 0 ? a.duration : undefined);
    a.onerror = () => done(undefined);
    setTimeout(() => done(undefined), 6000);
    a.src = url;
  });
}

function rtfToText(s: string) {
  return s
    .replace(/\{\\\*[^{}]*\}/g, "")
    .replace(/\{\\(fonttbl|colortbl|stylesheet|info)[\s\S]*?\}\s*\}?/g, "")
    .replace(/\\par[d]?\b ?/g, "\n")
    .replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, n) => String.fromCharCode((+n + 65536) % 65536))
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/[{}]/g, "")
    .replace(/\n{3,}/g, "\n\n");
}

function subsToText(s: string) {
  return s
    .replace(/^WEBVTT.*$/m, "")
    .split(/\r?\n/)
    .filter((l) => l.trim() && !/^\d+$/.test(l.trim()) && !/-->/.test(l) && !/^(NOTE|STYLE)\b/.test(l))
    .join(" ");
}

export async function readText(f: File) {
  const raw = await f.text();
  const e = ext(f);
  if (e === "rtf" || raw.startsWith("{\\rtf")) return rtfToText(raw).trim();
  if (e === "html" || e === "htm" || f.type === "text/html") return (new DOMParser().parseFromString(raw, "text/html").body.textContent ?? "").trim();
  if (e === "srt" || e === "vtt") return subsToText(raw).trim();
  return raw.trim();
}

// Unknown type: try it as audio, then as plain text.
async function sniff(f: File): Promise<"audio" | "text" | null> {
  if (await audioLength(f)) return "audio";
  if (f.size < 4_000_000) {
    const t = await f.text();
    if (t && !t.includes("\u0000")) return "text";
  }
  return null;
}

export function textNote(t: string, workspaceId: string, author: string, label = "", created = Date.now()): Note {
  return {
    id: uid(), workspaceId, kind: "text", label: label || clip(t, 5).replace(/…$/, ""), transcript: t, bullets: suggestBullets(t),
    tags: [], marks: [], author, created,
  };
}

export async function importFiles(files: File[], workspaceId: string, author: string) {
  const audio: File[] = [];
  const text: File[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    if (isAudio(f)) audio.push(f);
    else if (isText(f)) text.push(f);
    else {
      const k = await sniff(f);
      if (k === "audio") audio.push(f);
      else if (k === "text") text.push(f);
      else skipped.push(f.name);
    }
  }
  const texts = new Map<string, { body: string; created: number }>();
  for (const f of text) {
    try {
      texts.set(baseName(f), { body: await readText(f), created: f.lastModified || Date.now() });
    } catch {
      skipped.push(f.name);
    }
  }
  const notes: Note[] = [];
  for (const f of audio) {
    const type = f.type || AUDIO_EXT[ext(f)] || "audio/mp4";
    try {
      const audioId = uid();
      await putAudio(audioId, new Blob([await f.arrayBuffer()], { type }));
      const transcript = texts.get(baseName(f))?.body ?? "";
      texts.delete(baseName(f));
      notes.push({
        id: uid(), workspaceId, kind: "voice", label: baseName(f), transcript, bullets: suggestBullets(transcript), tags: [], marks: [],
        audioId, duration: await audioLength(f), author, created: f.lastModified || Date.now(),
      });
    } catch {
      skipped.push(f.name);
    }
  }
  for (const [name, t] of texts) if (t.body) notes.push(textNote(t.body, workspaceId, author, name === "pasted" ? "" : name, t.created));
  return { notes, skipped };
}
