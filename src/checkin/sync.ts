// Optional: keeps the same notes on two devices through one file in the private repo that the
// writing module already uses as its inbox, with the token already entered there.
import { load as loadJournal } from "../journal/store";
import { getState, merge, mutate, type Shared } from "./store";

const PATH = "checkin/notes.json";

export function syncTarget() {
  const { inbox, token } = loadJournal().settings;
  return inbox?.trim() && token ? { repo: inbox.trim(), token } : null;
}

const encode = (s: string) => {
  let bin = "";
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin);
};
const decode = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
const same = (a: Shared, b: Shared) => JSON.stringify([a.notes, a.prefs]) === JSON.stringify([b.notes, b.prefs]);

async function run(): Promise<string> {
  const target = syncTarget();
  if (!target) return "add a token in writing settings first";
  const api = `https://api.github.com/repos/${target.repo}`;
  const headers = { Authorization: `Bearer ${target.token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };

  const info = await fetch(api, { headers, cache: "no-store" });
  if (!info.ok) return "can't reach the private repository";
  if ((await info.json()).private !== true) return "not synced: that repository isn't private";

  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(`${api}/contents/${PATH}?t=${Date.now()}`, { headers, cache: "no-store" });
    if (!r.ok && r.status !== 404) return "can't read the synced notes";
    const file = r.ok ? ((await r.json()) as { sha: string; content: string }) : null;
    const remote = file ? (JSON.parse(decode(file.content)) as Shared) : null;
    if (remote && (!Array.isArray(remote.notes) || !remote.prefs)) return "the synced file is unreadable";

    if (remote && !same(merge(getState(), remote), getState()) && !mutate((s) => ({ ...s, ...merge(s, remote) }))) {
      return "this browser is out of storage";
    }
    const { notes, prefs } = getState();
    if (remote && same({ notes, prefs }, remote)) return "in step";
    const put = await fetch(`${api}/contents/${PATH}`, {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ message: "update", content: encode(JSON.stringify({ notes, prefs })), sha: file?.sha }),
    });
    if (put.ok) return "in step";
    // someone else wrote first: read again and merge
    if (put.status !== 409 && put.status !== 422) return "the token can't write to the private repository";
  }
  return "busy, will try again";
}

let running: Promise<string> | null = null;
let again = false;

/** One sync at a time; a change made meanwhile gets a second pass. */
export async function syncNow(): Promise<string> {
  if (running) { again = true; return running; }
  running = (async () => {
    let result: string;
    do { again = false; result = await run(); } while (again);
    return result;
  })().catch(() => "offline, will try again");
  try { return await running; } finally { running = null; }
}
