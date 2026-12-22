// Journal state. Metadata is one JSON blob in localStorage, rewritten whole on change (the app-wide
// pattern); audio bytes live in IndexedDB and are read only when a note is opened. The keys match the
// standalone studio that preceded this module (same origin), so anything written there appears here.

export interface Note {
  id: string;
  workspaceId: string;
  kind: "voice" | "text";
  label: string;
  transcript: string;
  bullets: string[];
  tags: string[];
  marks: { id: string; t: number; text: string; author: string; created: number }[];
  audioId?: string;
  duration?: number;
  author: string;
  created: number;
}

export interface Draft {
  id: string;
  workspaceId: string;
  title: string;
  kind: "post" | "script" | "note";
  summary: string;
  tags: string[];
  body: string;
  author: string;
  updated: number;
  publishedPath?: string;
  publishedDate?: string;
  /** front matter this editor has no field for, carried through export and publish */
  extra?: Record<string, string | boolean | string[]>;
}

export interface Comment {
  id: string;
  draftId: string;
  quote: string;
  at: number;
  text: string;
  author: string;
  created: number;
  resolved: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  created: number;
}

export interface Settings {
  author: string;
  repo: string;
  branch: string;
  token: string;
  inbox?: string;
  importedDiary?: boolean;
}

export interface JournalState {
  v: 1;
  current: string;
  workspaces: Workspace[];
  notes: Note[];
  drafts: Draft[];
  comments: Comment[];
  settings: Settings;
}

const KEY = "studio-v1";
const DIARY_KEY = "lift-log-blog-v1";
const REPO = { repo: "evanForReal/vdd_init", branch: "main" };
const INBOX = "evanForReal/journal-inbox";

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

function blank(): JournalState {
  const ws = { id: uid(), name: "workspace", created: Date.now() };
  return { v: 1, current: ws.id, workspaces: [ws], notes: [], drafts: [], comments: [], settings: { author: "me", token: "", ...REPO } };
}

// The forgetful diary's articles become one workspace each, with their surviving text as the draft.
// Redacted spans were deleted from that data model at session close, so they stay gone.
function importDiary(s: JournalState) {
  if (s.settings.importedDiary) return;
  s.settings.importedDiary = true;
  try {
    const raw = JSON.parse(localStorage.getItem(DIARY_KEY) || "null");
    for (const a of raw?.articles ?? []) {
      const text = (a.segments ?? [])
        .map((seg: { type: string; text?: string; pendingText?: string }) => (seg.type === "text" ? seg.text : seg.pendingText ?? ""))
        .join("")
        .trim();
      if (!text && !a.title) continue;
      const ws = { id: uid(), name: a.title || "diary", created: a.createdAt || Date.now() };
      s.workspaces.push(ws);
      s.drafts.push({ id: uid(), workspaceId: ws.id, title: a.title || "", kind: "note", summary: "", tags: ["diary"], body: text, author: s.settings.author, updated: Date.now() });
    }
  } catch {
    /* unreadable diary blob: nothing to import */
  }
}

export function load(): JournalState {
  let s: JournalState;
  try {
    s = JSON.parse(localStorage.getItem(KEY) || "null") || blank();
  } catch {
    s = blank();
  }
  // the standalone studio published to the old site repo; this module publishes here
  if (s.settings.repo !== REPO.repo) Object.assign(s.settings, REPO);
  if (s.settings.inbox === undefined) s.settings.inbox = INBOX;
  importDiary(s);
  // blank text notes left by an abandoned "+"
  s.notes = s.notes.filter((n) => n.kind === "voice" || n.label || n.transcript.trim() || n.bullets.length);
  if (!s.workspaces.length) s.workspaces.push({ id: s.current || uid(), name: "workspace", created: Date.now() });
  if (!s.workspaces.some((w) => w.id === s.current)) s.current = s.workspaces[0].id;
  return s;
}

export function save(s: JournalState) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

// ---------- audio ----------
let dbp: Promise<IDBDatabase> | null = null;
function db() {
  return (dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open("studio-audio", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("audio");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}
export async function putAudio(id: string, blob: Blob) {
  const d = await db();
  await new Promise<void>((res, rej) => {
    const t = d.transaction("audio", "readwrite");
    t.objectStore("audio").put(blob, id);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}
export async function getAudio(id: string): Promise<Blob | null> {
  const d = await db();
  return new Promise((res) => {
    const r = d.transaction("audio").objectStore("audio").get(id);
    r.onsuccess = () => res(r.result ?? null);
    r.onerror = () => res(null);
  });
}
export async function delAudio(id: string) {
  const d = await db();
  d.transaction("audio", "readwrite").objectStore("audio").delete(id);
}

// ---------- executive bullets: frequency heuristic, always editable ----------
const FILLER = /\b(um+|uh+|like|you know|i mean|basically|actually|sort of|kind of|so yeah)\b[,]?\s*/gi;
export function clip(s: string, words = 16) {
  const w = s.replace(/[.!?]+$/, "").replace(/^(so|and|but|okay|ok|well|yeah)[,]?\s+/i, "").split(/\s+/);
  const out = w.slice(0, words).join(" ");
  return out.charAt(0).toUpperCase() + out.slice(1) + (w.length > words ? "…" : "");
}
export function suggestBullets(text: string, n = 3) {
  const clean = text.replace(FILLER, "");
  const sentences = clean.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 4);
  if (!sentences.length) return clean.trim() ? [clip(clean)] : [];
  const freq: Record<string, number> = {};
  for (const w of text.toLowerCase().match(/[a-z][a-z'-]{3,}/g) || []) freq[w] = (freq[w] || 0) + 1;
  const score = (s: string) => (s.toLowerCase().match(/[a-z][a-z'-]{3,}/g) || []).reduce((a, w) => a + (freq[w] > 1 ? freq[w] : 0), 0) / Math.sqrt(s.split(/\s+/).length);
  return sentences
    .map((s, i) => ({ s, i, v: score(s) }))
    .sort((a, b) => b.v - a.v)
    .slice(0, n)
    .sort((a, b) => a.i - b.i)
    .map((x) => clip(x.s));
}

export const splitTags = (s: string) => [...new Set(s.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))];
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const fmtSec = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const fmtTime = (ts: number) => new Date(ts).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
