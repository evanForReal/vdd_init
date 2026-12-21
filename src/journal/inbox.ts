// Voice Memos inbox. An iOS Shortcut in Voice Memos' share sheet PUTs each recording into
// `inbox/` of a private repo as `<yyyyMMdd-HHmmss>-<title>.<ext>`; the journal downloads those
// files, imports them, and deletes what it imported. Private because this site's repo is public.

const API = "https://api.github.com/repos/";

interface Entry { name: string; path: string; sha: string; type: string }

const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");

function headers(token: string, accept = "application/vnd.github+json") {
  return { Authorization: `Bearer ${token}`, Accept: accept, "X-GitHub-Api-Version": "2022-11-28" };
}

// "20261221-140812-New Recording 3.m4a" -> name "New Recording 3.m4a", time from the prefix
function unpack(name: string) {
  const m = /^(\d{4})(\d{2})(\d{2})-?(\d{2})(\d{2})(\d{2})-(.+)$/.exec(name);
  if (!m) return { name, time: Date.now() };
  const [, y, mo, d, h, mi, s, rest] = m;
  return { name: rest, time: new Date(+y, +mo - 1, +d, +h, +mi, +s).getTime() };
}

export interface Pulled { file: File; path: string; sha: string }

export async function listInbox(repo: string, token: string): Promise<Entry[]> {
  const r = await fetch(`${API}${repo}/contents/inbox?t=${Date.now()}`, { headers: headers(token), cache: "no-store" });
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(r.status === 401 ? "token rejected" : r.status === 403 ? "token can't read the inbox" : `inbox ${r.status}`);
  const list = (await r.json()) as Entry[];
  return Array.isArray(list) ? list.filter((e) => e.type === "file" && !e.name.startsWith(".")) : [];
}

export async function pullInbox(repo: string, token: string): Promise<Pulled[]> {
  const out: Pulled[] = [];
  for (const e of await listInbox(repo, token)) {
    const r = await fetch(`${API}${repo}/contents/${enc(e.path)}`, { headers: headers(token, "application/vnd.github.raw+json"), cache: "no-store" });
    if (!r.ok) continue;
    const { name, time } = unpack(e.name);
    out.push({ file: new File([await r.blob()], name, { lastModified: time }), path: e.path, sha: e.sha });
  }
  return out;
}

export async function removeFromInbox(repo: string, token: string, items: { path: string; sha: string }[]) {
  // sequential: parallel deletes on one branch race on the ref
  for (const it of items) {
    await fetch(`${API}${repo}/contents/${enc(it.path)}`, {
      method: "DELETE",
      headers: { ...headers(token), "Content-Type": "application/json" },
      body: JSON.stringify({ message: "imported", sha: it.sha }),
    });
  }
}
