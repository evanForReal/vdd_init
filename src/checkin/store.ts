// Check-in notes: one short line each, stamped when saved. Everything lives in this browser's
// localStorage, and leaves it only if sync is switched on (see sync.ts) or the notes are copied by hand.
import { useSyncExternalStore } from "react";

export type Via = "reminder" | "self";

export interface CheckNote {
  id: string;
  at: number;
  text: string;
  via: Via;
  updated: number;
  /** kept as an empty marker so a delete also reaches the other device */
  deleted?: boolean;
}

export interface CheckPrefs {
  question: string;
  /** "HH:MM", or empty when no reminder is wanted */
  time: string;
  updated: number;
}

export interface CheckState {
  v: 1;
  notes: CheckNote[];
  prefs: CheckPrefs;
  /** per device, never synced */
  sync: boolean;
}

const KEY = "checkin-v1";
export const DEFAULT_QUESTION = "what were you working on just now?";

const blank = (): CheckState => ({ v: 1, notes: [], prefs: { question: DEFAULT_QUESTION, time: "", updated: 0 }, sync: false });

function read(): CheckState {
  const raw = localStorage.getItem(KEY);
  if (!raw) return blank();
  try {
    const s = JSON.parse(raw);
    return { ...blank(), ...s, prefs: { ...blank().prefs, ...s.prefs }, notes: Array.isArray(s.notes) ? s.notes : [] };
  } catch {
    // keep the unreadable copy rather than writing over it
    localStorage.setItem(`${KEY}-unreadable`, raw);
    return blank();
  }
}

let current = read();
const subs = new Set<() => void>();
const emit = () => subs.forEach((fn) => fn());

window.addEventListener("storage", (e) => {
  if (e.key === KEY) { current = read(); emit(); }
});

export const getState = () => current;
export const useCheckins = () =>
  useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn); }, getState);

/** Re-reads first, so a second open tab can't be overwritten. False when the browser refuses to store. */
export function mutate(fn: (s: CheckState) => CheckState): boolean {
  const next = fn(read());
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    return false;
  }
  current = next;
  emit();
  return true;
}

export function addNote(text: string, via: Via) {
  const at = Date.now();
  return mutate((s) => ({ ...s, notes: [...s.notes, { id: crypto.randomUUID(), at, text, via, updated: at }] }));
}
export const editNote = (id: string, patch: Partial<Pick<CheckNote, "text" | "via">>) =>
  mutate((s) => ({ ...s, notes: s.notes.map((n) => (n.id === id ? { ...n, ...patch, updated: Date.now() } : n)) }));
export const deleteNote = (id: string) =>
  mutate((s) => ({ ...s, notes: s.notes.map((n) => (n.id === id ? { ...n, text: "", deleted: true, updated: Date.now() } : n)) }));
export const setPrefs = (patch: Partial<Pick<CheckPrefs, "question" | "time">>) =>
  mutate((s) => ({ ...s, prefs: { ...s.prefs, ...patch, updated: Date.now() } }));

export type Shared = Pick<CheckState, "notes" | "prefs">;

/** Newest edit of each note wins, whichever device made it. */
export function merge(a: Shared, b: Shared): Shared {
  const byId = new Map(a.notes.map((n) => [n.id, n]));
  for (const n of b.notes) {
    const have = byId.get(n.id);
    if (!have || n.updated > have.updated) byId.set(n.id, n);
  }
  return {
    notes: [...byId.values()].sort((x, y) => x.at - y.at || x.id.localeCompare(y.id)),
    prefs: b.prefs.updated > a.prefs.updated ? b.prefs : a.prefs,
  };
}

const REMINDER_WINDOW_MIN = 60;

/** A note opened within the hour after the reminder is presumed to come from it; the page lets you change that. */
export function presumedVia(time: string, now = new Date()): Via {
  if (!time) return "self";
  const [h, m] = time.split(":").map(Number);
  const since = (now.getHours() * 60 + now.getMinutes() - (h * 60 + m) + 1440) % 1440;
  return since < REMINDER_WINDOW_MIN ? "reminder" : "self";
}
