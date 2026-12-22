import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useScroll, useTransform } from "framer-motion";
import "katex/dist/katex.min.css";
import { render, serialize, slugify } from "../../shared/render.mjs";
import { Sheet } from "../components/Sheet";
import { MenuIcon, MicIcon, PlusIcon } from "../nutrition/components/Icons";
import { POSTS, type Post } from "./posts";
import { JournalArt } from "./JournalArt";
import { ARTWORKS, pickArtwork } from "../data/artworks";
import { go, useDesktop, useRoute, useStill } from "../desktop/env";
import { Drift, Painting, Tilt, usePointer } from "../desktop/motion";
import { importFiles } from "./importer";
import { isMarkdown, readMarkdown } from "./upload";
import { pullInbox, removeFromInbox } from "./inbox";
import { BUILD } from "../version";
import {
  clip, delAudio, fmtSec, fmtTime, getAudio, load, putAudio, save, splitTags, suggestBullets, today, uid,
  type Comment, type Draft, type JournalState, type Note,
} from "./store";

type Tab = "read" | "write" | "notes";
type SheetKind = null | { kind: "note"; id: string } | { kind: "workspaces" } | { kind: "settings" } | { kind: "comment"; quote: string; at: number };

const SR: (new () => SpeechRecognitionLike) | undefined =
  (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ??
  (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

const StopIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" />
  </svg>
);
const ArrowIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h13M13 6.5l5.5 5.5-5.5 5.5" />
  </svg>
);

export function JournalApp({ onBack }: { onBack: () => void }) {
  const [S, setS] = useState<JournalState>(load);
  const desktop = useDesktop();
  const [, seg, slug] = useRoute().split("/");
  const tab: Tab = seg === "write" || seg === "notes" ? seg : "read";
  const reading = tab === "read" && slug ? POSTS.find((p) => p.slug === slug) ?? null : null;
  // imports finish late; they must not pull someone back who has already left the journal
  const setTab = (t: Tab) => { if (/^#\/?journal/.test(location.hash)) go(`journal/${t}`); };
  const setReading = (p: Post | null) => go(p ? `journal/read/${p.slug}` : "journal/read");
  const [dropping, setDropping] = useState(false);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [status, setStatus] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<[number, number] | null>(null);

  useEffect(() => {
    try {
      save(S);
    } catch {
      setStatus("failed to save: browser storage is full");
    }
  }, [S]);
  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(""), status.includes("can't") || status.includes("failed") ? 7000 : 3000);
    return () => clearTimeout(t);
  }, [status]);

  const update = (fn: (s: JournalState) => void) =>
    setS((prev) => {
      const next = structuredClone(prev);
      fn(next);
      return next;
    });

  const ws = S.workspaces.find((w) => w.id === S.current)!;
  const draft: Draft = S.drafts.find((d) => d.workspaceId === ws.id) ?? {
    id: `d-${ws.id}`, workspaceId: ws.id, title: "", kind: "post", summary: "", tags: [], body: "", author: S.settings.author, updated: 0,
  };
  // a caret position belongs to the draft it was left in
  useEffect(() => { caret.current = null; }, [ws.id]);
  const setDraft = (patch: Partial<Draft>) =>
    update((s) => {
      let d = s.drafts.find((x) => x.workspaceId === ws.id);
      if (!d) s.drafts.push((d = { ...draft }));
      Object.assign(d, patch, { updated: Date.now() });
    });

  // Files and pasted text arrive from any tab; they land in the current workspace's notes.
  const busy = useRef(false);
  async function addFiles(files: File[]) {
    if (!files.length || busy.current) return;
    busy.current = true;
    setTab("notes");
    setStatus(`adding ${files.length}…`);
    try {
      const { notes, skipped } = await importFiles(files, S.current, S.settings.author);
      if (notes.length) update((s) => { s.notes.push(...notes); });
      setStatus([notes.length ? `added ${notes.length}` : "", skipped.length ? `can't read ${skipped.join(", ")}` : ""].filter(Boolean).join(" · "));
      if (notes.length === 1 && !notes[0].transcript) setSheet({ kind: "note", id: notes[0].id });
    } catch (e) {
      setStatus(`import failed: ${(e as Error).message}`);
    } finally {
      busy.current = false;
    }
  }

  // Markdown becomes drafts, one workspace each; the first fills the current draft if that is empty.
  async function uploadMd(files: File[]) {
    if (!files.length) return;
    try {
      const { drafts, skipped } = await readMarkdown(files);
      const made = drafts.map((d) => ({ d, id: uid(), wsId: uid() }));
      if (made.length) {
        caret.current = null;
        update((s) => {
          for (const { d, id, wsId } of made) {
            const old = s.drafts.find((x) => x.workspaceId === s.current);
            if (d === drafts[0] && !old?.title.trim() && !old?.body.trim()) {
              s.drafts = s.drafts.filter((x) => x !== old);
              s.drafts.push({ ...d, id: old?.id ?? `d-${s.current}`, workspaceId: s.current, author: s.settings.author });
              continue;
            }
            s.workspaces.push({ id: wsId, name: d.title, created: Date.now() });
            s.drafts.push({ ...d, id, workspaceId: wsId, author: s.settings.author });
            if (d === drafts[0]) s.current = wsId;
          }
        });
        setTab("write");
      }
      setStatus([made.length ? `uploaded ${made.length}` : "", skipped.length ? `can't upload ${skipped.join(", ")}` : ""].filter(Boolean).join(" · "));
    } catch (e) {
      setStatus(`upload failed: ${(e as Error).message}`);
    }
  }

  // Dropped or pasted: markdown goes to drafts, except on the notes tab, where everything is a note.
  function receive(files: File[]) {
    if (tab !== "notes" && files.length && files.every(isMarkdown)) return uploadMd(files);
    return addFiles(files);
  }
  const addRef = useRef(receive);
  addRef.current = receive;

  // Voice Memos inbox: pulled on open, on return to the app, and from the add menu.
  const live = useRef(S);
  live.current = S;
  const syncing = useRef(false);
  async function syncInbox(manual: boolean): Promise<number> {
    const { inbox, token, author } = live.current.settings;
    if (!inbox?.trim() || !token) {
      if (manual) setSheet({ kind: "settings" });
      return -1;
    }
    if (syncing.current || busy.current) return 0;
    syncing.current = true;
    try {
      if (manual) setStatus("checking voice memos…");
      const pulled = await pullInbox(inbox.trim(), token);
      if (!pulled.length) {
        if (manual) setStatus("");
        return 0;
      }
      const { notes, skipped } = await importFiles(pulled.map((p) => p.file), live.current.current, author);
      if (notes.length) update((s) => { s.notes.push(...notes); });
      await removeFromInbox(inbox.trim(), token, pulled.filter((p) => !skipped.includes(p.file.name)));
      if (!notes.length && !manual) return 0;
      setTab("notes");
      setStatus([`added ${notes.length} from voice memos`, skipped.length ? `can't read ${skipped.join(", ")}` : ""].filter(Boolean).join(" · "));
      return notes.length;
    } catch (e) {
      if (manual) setStatus(`voice memos: ${(e as Error).message}`);
      return 0;
    } finally {
      syncing.current = false;
    }
  }
  const syncRef = useRef(syncInbox);
  syncRef.current = syncInbox;
  useEffect(() => {
    void syncRef.current(false);
    const onVis = () => { if (document.visibilityState === "visible") void syncRef.current(false); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // The picker opens natively from the menu item; if a Shortcut inbox is configured, collect it too.
  function voiceMemos() {
    void syncInbox(false);
  }

  useEffect(() => {
    const inField = () => {
      const el = document.activeElement;
      return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable;
    };
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) { e.preventDefault(); void addRef.current(files); return; }
      if (inField()) return;
      const t = e.clipboardData?.getData("text/plain")?.trim();
      if (!t) return;
      e.preventDefault();
      void addRef.current([new File([t], "pasted.txt", { type: "text/plain" })]);
    };
    let leave = 0;
    const onDrop = (e: DragEvent) => {
      clearTimeout(leave);
      setDropping(false);
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      void addRef.current([...e.dataTransfer.files]);
    };
    const onOver = (e: DragEvent) => { 
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      setDropping(true);
      clearTimeout(leave);
      leave = window.setTimeout(() => setDropping(false), 250); // dragover repeats while the file hovers
    };
    document.addEventListener("paste", onPaste);
    document.addEventListener("drop", onDrop);
    document.addEventListener("dragover", onOver);
    return () => {
      clearTimeout(leave);
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("drop", onDrop);
      document.removeEventListener("dragover", onOver);
    };
  }, []);

  function insert(text: string) {
    const el = bodyRef.current;
    const v = draft.body;
    const [s, e] = caret.current ?? (el && el === document.activeElement ? [el.selectionStart, el.selectionEnd] : [v.length, v.length]);
    const pad = v.slice(0, s) && !v.slice(0, s).endsWith("\n") ? "\n" : "";
    setDraft({ body: v.slice(0, s) + pad + text + v.slice(e) });
    caret.current = [s + pad.length + text.length, s + pad.length + text.length];
    setTab("write");
    setStatus("inserted");
  }

  return (
    <div className={`${desktop ? "journal-desk" : "app-shell"} blog-shell journal`}>
      {desktop && <Backdrop seed={ws.id} />}
      {dropping && <div className="journal-drop">{tab === "notes" ? "add to notes" : "drop .md to open as a draft"}</div>}
      {desktop && (
        <aside className="journal-side">
          <button className="journal-side-home" onClick={onBack}>‹ home</button>
          <nav>
            {(["read", "write", "notes"] as Tab[]).map((t) => (
              <button key={t} aria-current={tab === t ? "page" : undefined} onClick={() => setTab(t)}>
                {tab === t && <motion.span layoutId="journal-side-pill" className="journal-side-pill" transition={{ type: "spring", stiffness: 420, damping: 30 }} />}
                <span>{t}</span>
              </button>
            ))}
          </nav>
          <h2>workspaces</h2>
          <div className="journal-side-list">
            {S.workspaces.map((w) => (
              <button key={w.id} className="keep-case" aria-current={w.id === S.current} onClick={() => { update((s) => { s.current = w.id; }); if (tab === "read") setTab("write"); }}>
                {w.name}
              </button>
            ))}
          </div>
          <div className="journal-side-foot">
            <button onClick={() => setSheet({ kind: "workspaces" })}>new or rename</button>
            <MdUpload className="journal-side-upload" onFiles={uploadMd}>upload .md</MdUpload>
            <button onClick={() => setSheet({ kind: "settings" })}>settings</button>
          </div>
        </aside>
      )}
      {!desktop && <button className="back-btn" onClick={reading ? () => setReading(null) : onBack}>
        ‹ {reading ? "read" : "home"}
      </button>}
      {!desktop && <div className="journal-top">
        {tab !== "read" && (
          <button className="journal-ws" onClick={() => setSheet({ kind: "workspaces" })}>
            {ws.name}
            <span aria-hidden="true"> ▾</span>
          </button>
        )}
        <button className="icon-btn" aria-label="settings" onClick={() => setSheet({ kind: "settings" })}>
          <MenuIcon />
        </button>
      </div>}

      <main className="app-main">
        {tab === "read" && (reading ? <Reader key={reading.slug} post={reading} onBack={() => setReading(null)} /> : <ReadList onOpen={setReading} />)}
        {tab === "write" && (
          <WriteTab
            S={S}
            draft={draft}
            setDraft={setDraft}
            bodyRef={bodyRef}
            caret={caret}
            status={status}
            setStatus={setStatus}
            onComment={(quote, at) => setSheet({ kind: "comment", quote, at })}
            update={update}
            onUpload={uploadMd}
            onInsert={insert}
            onNote={(id) => setSheet({ kind: "note", id })}
          />
        )}
        {tab === "notes" && <NotesTab S={S} update={update} onOpen={(id) => setSheet({ kind: "note", id })} onInsert={insert} setStatus={setStatus} status={status} onFiles={addFiles} onVoiceMemos={voiceMemos} />}
      </main>

      {!desktop && <nav className="bottom-nav">
        {(["read", "write", "notes"] as Tab[]).map((t) => (
          <button key={t} className={`nav-btn ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </nav>}

      {sheet?.kind === "note" && <NoteSheet S={S} id={sheet.id} update={update} onClose={() => setSheet(null)} />}
      {sheet?.kind === "workspaces" && <WorkspaceSheet S={S} update={update} onClose={() => setSheet(null)} />}
      {sheet?.kind === "settings" && <SettingsSheet S={S} update={update} onClose={() => setSheet(null)} setStatus={setStatus} />}
      {sheet?.kind === "comment" && (
        <CommentSheet
          quote={sheet.quote}
          onClose={() => setSheet(null)}
          onSave={(text) => {
            const at = sheet.at;
            update((s) => {
              if (!s.drafts.some((d) => d.id === draft.id)) s.drafts.push({ ...draft });
              s.comments.push({ id: uid(), draftId: draft.id, quote: sheet.quote, at, text, author: s.settings.author, created: Date.now(), resolved: false });
            });
            setSheet(null);
          }}
        />
      )}
    </div>
  );
}

// The workspace's painting, faint behind the page and moving against the pointer.
function Backdrop({ seed }: { seed: string }) {
  const pointer = usePointer();
  const art = useMemo(() => pickArtwork(`desk-${seed}`, ["landscape", "abstract"]), [seed]);
  return (
    <div className="journal-backdrop" aria-hidden="true">
      <Drift pointer={pointer} depth={26} className="desk-fill"><Painting art={art} /></Drift>
    </div>
  );
}

function MdUpload({ className, onFiles, children }: { className: string; onFiles: (files: File[]) => void; children: React.ReactNode }) {
  return (
    <label className={`${className} journal-file`}>
      {children}
      {/* no `accept`: iOS can grey out .md files under a type filter */}
      <input type="file" multiple aria-label="upload markdown" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; onFiles(f); }} />
    </label>
  );
}

// ---------------- read ----------------
function Meta({ p }: { p: Post }) {
  return (
    <div className="blog-article-meta journal-meta">
      <span>{p.date}</span>
      <span>{p.minutes} min</span>
      {p.tags.map((t) => (
        <span key={t} className="journal-tag">{t}</span>
      ))}
    </div>
  );
}

function ReadList({ onOpen }: { onOpen: (p: Post) => void }) {
  const desktop = useDesktop();
  if (desktop) {
    return (
      <div className="page journal-library">
        <h1 className="blog-page-title journal-title">writing</h1>
        {!POSTS.length && <p className="desk-empty">nothing published yet</p>}
        <div className="journal-shelf">
          {POSTS.map((p) => (
            <Tilt key={p.slug}>
              <button className="desk-card journal-cover" onClick={() => onOpen(p)}>
                {p.art !== "none" && <span className="journal-cover-art"><Painting art={postArt(p)} /></span>}
                <strong>{p.title}</strong>
                {p.summary && <p>{p.summary}</p>}
                <Meta p={p} />
              </button>
            </Tilt>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="page">
      <h1 className="blog-page-title journal-title">writing</h1>
      <div className="blog-article-list">
        {POSTS.map((p) => (
          <button key={p.slug} className="blog-article-card" onClick={() => onOpen(p)}>
            <span className="blog-article-title">{p.title}</span>
            {p.summary && <span className="journal-summary keep-case">{p.summary}</span>}
            <Meta p={p} />
          </button>
        ))}
      </div>
    </div>
  );
}

const postArt = (p: Post) => ARTWORKS.find((a) => a.id === p.art) ?? pickArtwork(`post-${p.slug}`);

function Reader({ post, onBack }: { post: Post; onBack: () => void }) {
  const desktop = useDesktop();
  const html = useMemo(() => render(post.body), [post]);
  useEffect(() => {
    document.querySelector(".journal .app-main")?.scrollTo(0, 0);
  }, [post]);
  if (desktop) return <DeskReader post={post} html={html} onBack={onBack} />;
  return (
    <article className="page">
      {post.art !== "none" && <JournalArt seed={`post-${post.slug}`} id={post.art} />}
      <h1 className="journal-post-title">{post.title}</h1>
      <Meta p={post} />
      <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />
    </article>
  );
}

// The painting scrolls at a third of the page's speed; the title rises slightly ahead of its text.
function DeskReader({ post, html, onBack }: { post: Post; html: string; onBack: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const still = useStill();
  const { scrollY, scrollYProgress } = useScroll({ container: box });
  const y = useTransform(scrollY, (v) => (still ? 0 : v * 0.66));
  const titleY = useTransform(scrollY, (v) => (still ? 0 : Math.max(-26, v * -0.12)));
  const bare = post.art === "none";
  return (
    <div className="journal-reader" ref={box}>
      <motion.div className="journal-progress" style={{ scaleX: scrollYProgress }} />
      <div className="journal-reader-back"><button className="journal-pill" onClick={onBack}>‹ writing</button></div>
      {!bare && <div className="journal-reader-art"><motion.div className="desk-fill" style={{ y }}><Painting art={postArt(post)} sharp /></motion.div></div>}
      <article className={bare ? "bare" : ""}>
        <motion.header style={{ y: bare ? 0 : titleY }}>
          <h1 className="journal-post-title keep-case">{post.title}</h1>
          <Meta p={post} />
        </motion.header>
        <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />
      </article>
    </div>
  );
}

// ---------------- write ----------------
function WriteTab({
  S, draft, setDraft, bodyRef, caret, status, setStatus, onComment, update, onUpload, onInsert, onNote,
}: {
  S: JournalState;
  draft: Draft;
  setDraft: (p: Partial<Draft>) => void;
  bodyRef: React.RefObject<HTMLTextAreaElement>;
  caret: React.MutableRefObject<[number, number] | null>;
  status: string;
  setStatus: (s: string) => void;
  onComment: (quote: string, at: number) => void;
  update: (fn: (s: JournalState) => void) => void;
  onUpload: (files: File[]) => void;
  onInsert: (text: string) => void;
  onNote: (id: string) => void;
}) {
  const desktop = useDesktop();
  const [view, setView] = useState<"write" | "read">("write");
  const [tagText, setTagText] = useState(draft.tags.join(", "));
  const [busy, setBusy] = useState(false);
  useEffect(() => setTagText(draft.tags.join(", ")), [draft.id, draft.tags.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = bodyRef.current;
    if (el && caret.current) {
      el.focus();
      el.setSelectionRange(...caret.current);
      caret.current = null;
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const comments = S.comments.filter((c) => c.draftId === draft.id).sort((a, b) => Number(a.resolved) - Number(b.resolved) || a.at - b.at);

  function comment() {
    const el = bodyRef.current;
    if (!el || el.selectionStart === el.selectionEnd) return setStatus("no selection");
    onComment(el.value.slice(el.selectionStart, el.selectionEnd).slice(0, 280), el.selectionStart);
  }
  function jump(c: Comment) {
    setView("write");
    requestAnimationFrame(() => {
      const el = bodyRef.current!;
      const v = el.value;
      let best = -1, dist = Infinity, i = v.indexOf(c.quote);
      while (i >= 0) {
        if (Math.abs(i - c.at) < dist) [best, dist] = [i, Math.abs(i - c.at)];
        i = v.indexOf(c.quote, i + 1);
      }
      if (best < 0) return setStatus("passage changed");
      el.focus();
      el.setSelectionRange(best, best + c.quote.length);
    });
  }

  // An unpublished draft exports without a date, so any date in an uploaded file was meant.
  const md = (date = draft.publishedDate) =>
    serialize(
      { ...draft.extra, title: draft.title || "untitled", date, summary: draft.summary, tags: draft.tags, kind: draft.kind === "post" ? undefined : draft.kind },
      draft.body,
    );
  function exportMd() {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([md()], { type: "text/markdown" })), download: `${slugify(draft.title)}.md` });
    document.body.append(a);
    a.click();
    a.remove();
  }
  async function publish() {
    const s = S.settings;
    if (!draft.title.trim() || !draft.body.trim()) return setStatus("needs title and body");
    if (!s.token) return setStatus("no token");
    const date = draft.publishedDate || today();
    const path = draft.publishedPath || `posts/${date}-${slugify(draft.title)}.md`;
    const api = `https://api.github.com/repos/${s.repo}/contents/${path}`;
    const h = { Authorization: `Bearer ${s.token}`, Accept: "application/vnd.github+json" };
    setBusy(true);
    setStatus("publishing");
    try {
      const cur = await fetch(`${api}?ref=${encodeURIComponent(s.branch)}`, { headers: h });
      const sha = cur.ok ? (await cur.json()).sha : undefined;
      const content = btoa(Array.from(new TextEncoder().encode(md(date)), (b) => String.fromCharCode(b)).join(""));
      const res = await fetch(api, { method: "PUT", headers: h, body: JSON.stringify({ message: `${sha ? "update" : "publish"}: ${draft.title}`, content, branch: s.branch, sha }) });
      if (!res.ok) throw new Error((await res.json()).message || String(res.status));
      setDraft({ publishedPath: path, publishedDate: date });
      setStatus("published");
    } catch (e) {
      setStatus(`failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  const commentList = comments.length > 0 && (
        <ul className="journal-comments">
          {comments.map((c) => (
            <li key={c.id} className={`journal-comment ${c.resolved ? "resolved" : ""}`}>
              <button className="journal-quote keep-case" onClick={() => jump(c)}>“{c.quote}”</button>
              <div className="keep-case journal-comment-text">{c.text}</div>
              <div className="journal-comment-foot">
                <span>{c.author} · {fmtTime(c.created)}</span>
                <button className="text-btn" onClick={() => update((s) => { const x = s.comments.find((y) => y.id === c.id)!; x.resolved = !x.resolved; })}>{c.resolved ? "reopen" : "resolve"}</button>
                <button className="text-btn" onClick={() => update((s) => { s.comments = s.comments.filter((y) => y.id !== c.id); })}>delete</button>
              </div>
            </li>
          ))}
        </ul>
      );
  const editor = (
    <div className="page journal-write">
      <input className="journal-input-title keep-case" value={draft.title} onChange={(e) => setDraft({ title: e.target.value })} aria-label="title" placeholder={desktop ? "title" : undefined} />
      <div className="journal-row">
        <select className="text-field journal-kind" value={draft.kind} onChange={(e) => setDraft({ kind: e.target.value as Draft["kind"] })} aria-label="kind">
          <option value="post">post</option>
          <option value="script">script</option>
          <option value="note">note</option>
        </select>
        <input className="text-field keep-case" value={tagText} onChange={(e) => setTagText(e.target.value)} onBlur={() => setDraft({ tags: splitTags(tagText) })} aria-label="tags" placeholder={desktop ? "tags, comma separated" : undefined} />
      </div>
      <input className="text-field keep-case journal-summary-input" value={draft.summary} onChange={(e) => setDraft({ summary: e.target.value })} aria-label="summary" placeholder={desktop ? "summary" : undefined} />
      <div className="journal-seg" role="tablist">
        {(["write", "read"] as const).map((v) => (
          <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}>{v}</button>
        ))}
      </div>
      {view === "write" ? (
        <textarea
          ref={bodyRef}
          className="journal-body keep-case"
          value={draft.body}
          onChange={(e) => setDraft({ body: e.target.value })}
          onBlur={(e) => (caret.current = [e.target.selectionStart, e.target.selectionEnd])}
          aria-label="body"
        />
      ) : (
        <div className="journal-preview">
          {draft.title && <h1 className="journal-post-title">{draft.title}</h1>}
          <div className="prose" dangerouslySetInnerHTML={{ __html: render(draft.body) }} />
        </div>
      )}
      <div className="journal-row journal-bar">
        <button className="journal-pill" onMouseDown={(e) => e.preventDefault()} onClick={comment} disabled={view !== "write"}>comment</button>
        <span className="journal-status">{status}</span>
        <MdUpload className="journal-pill" onFiles={onUpload}>upload</MdUpload>
        <button className="journal-pill" onClick={exportMd}>download</button>
        <button className="journal-pill journal-pill-strong" onClick={publish} disabled={busy}>publish</button>
      </div>
      {!desktop && commentList}
    </div>
  );
  if (!desktop) return editor;

  const notes = S.notes.filter((n) => n.workspaceId === draft.workspaceId).sort((x, y) => y.created - x.created);
  return (
    <div className="journal-studio">
      {editor}
      <aside className="journal-rail">
        {commentList && <h2>comments</h2>}
        {commentList}
        <h2>notes</h2>
        {!notes.length && <p className="desk-empty">none in this workspace</p>}
        {notes.map((n) => (
          <div key={n.id} className="journal-rail-note">
            <button className="keep-case" onClick={() => onNote(n.id)}>{n.label || clip(n.transcript, 8) || "untitled"}</button>
            {n.bullets.map((b, i) => (
              <button key={i} className="journal-rail-bullet keep-case" title="insert into draft" onClick={() => onInsert(`- ${b}\n`)}>{b}</button>
            ))}
          </div>
        ))}
      </aside>
    </div>
  );
}

// ---------------- notes ----------------
function UploadIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 15V4.5M7.5 9 12 4.5 16.5 9M5 15.5v4h14v-4" />
    </svg>
  );
}

interface Rec {
  mr: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  start: number;
  final: string;
  interim: string;
  recog: SpeechRecognitionLike | null;
  live: boolean;
}

function NotesTab({
  S, update, onOpen, onInsert, setStatus, status, onFiles, onVoiceMemos,
}: {
  S: JournalState;
  update: (fn: (s: JournalState) => void) => void;
  onOpen: (id: string) => void;
  onInsert: (text: string) => void;
  setStatus: (s: string) => void;
  status: string;
  onFiles: (files: File[]) => void;
  onVoiceMemos: () => void;
}) {
  const desktop = useDesktop();
  const [menu, setMenu] = useState(false);
  const rec = useRef<Rec | null>(null);
  const [live, setLive] = useState<{ secs: number; text: string } | null>(null);
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [tags, setTags] = useState<string[]>([]);

  useEffect(() => () => { const r = rec.current; if (r) { r.live = false; r.recog?.stop(); r.mr.stop(); r.stream.getTracks().forEach((t) => t.stop()); } }, []);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => { const r = rec.current; if (r) setLive({ secs: (Date.now() - r.start) / 1000, text: r.final + r.interim }); }, 400);
    return () => clearInterval(t);
  }, [!!live]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return setStatus("microphone blocked");
    }
    const r: Rec = { mr: new MediaRecorder(stream), stream, chunks: [], start: Date.now(), final: "", interim: "", recog: null, live: true };
    r.mr.ondataavailable = (e) => e.data.size && r.chunks.push(e.data);
    if (SR) {
      const g = new SR();
      g.continuous = true;
      g.interimResults = true;
      g.lang = navigator.language || "en-US";
      g.onresult = (e) => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal) r.final += res[0].transcript.trim() + ". ";
          else interim += res[0].transcript;
        }
        r.interim = interim;
      };
      g.onend = () => { if (r.live) try { g.start(); } catch { /* already running */ } };
      try { g.start(); r.recog = g; } catch { /* no speech service */ }
    }
    r.mr.start(1000);
    rec.current = r;
    setLive({ secs: 0, text: "" });
  }

  async function stop() {
    const r = rec.current!;
    rec.current = null;
    r.live = false;
    try { r.recog?.stop(); } catch { /* stopped */ }
    await new Promise((res) => { r.mr.onstop = res; r.mr.stop(); });
    r.stream.getTracks().forEach((t) => t.stop());
    setLive(null);
    const transcript = (r.final + r.interim).trim();
    const audioId = uid();
    await putAudio(audioId, new Blob(r.chunks, { type: r.mr.mimeType || "audio/webm" }));
    const n: Note = {
      id: uid(), workspaceId: S.current, kind: "voice", label: transcript ? clip(transcript, 5).replace(/…$/, "") : "",
      transcript, bullets: suggestBullets(transcript), tags: [], marks: [], audioId, duration: (Date.now() - r.start) / 1000, author: S.settings.author, created: Date.now(),
    };
    update((s) => { s.notes.push(n); });
    if (!transcript) onOpen(n.id);
  }

  function textNote() {
    const n: Note = { id: uid(), workspaceId: S.current, kind: "text", label: "", transcript: "", bullets: [], tags: [], marks: [], author: S.settings.author, created: Date.now() };
    update((s) => { s.notes.push(n); });
    onOpen(n.id);
  }

  const allTags = [...new Set(S.notes.filter((n) => all || n.workspaceId === S.current).flatMap((n) => n.tags))].sort();
  const notes = S.notes
    .filter((n) => (all || n.workspaceId === S.current) && tags.every((t) => n.tags.includes(t)) && (!q || [n.label, n.transcript, ...n.bullets].join(" ").toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => b.created - a.created);

  return (
    <div className="page">
      <div className="journal-recorder">
        <button className={`orb journal-rec ${live ? "on" : ""}`} onClick={live ? stop : start} aria-label={live ? "stop recording" : "record"}>
          {live ? <StopIcon /> : <MicIcon />}
        </button>
        {live ? (
          <div className="journal-live keep-case"><span className="journal-live-t">{fmtSec(live.secs)}</span>{live.text.slice(-180)}</div>
        ) : (
          <>
            <button className="icon-btn" onClick={textNote} aria-label="text note"><PlusIcon /></button>
            <div className="journal-add">
              <button className="icon-btn" aria-label="add" aria-expanded={menu} onClick={() => setMenu((m) => !m)}><UploadIcon /></button>
              {menu && (
                <>
                  <div className="journal-menu-scrim" onClick={() => setMenu(false)} />
                  <div className="journal-menu" role="menu">
                    <label role="menuitem" className="journal-file" onClick={onVoiceMemos}>
                      voice memos
                      <input
                        type="file" multiple accept="audio/*,.m4a,.qta"
                        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; setMenu(false); onFiles(f); }}
                      />
                    </label>
                    <label role="menuitem" className="journal-file">
                      files
                      <input
                        type="file" multiple
                        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; setMenu(false); onFiles(f); }}
                      />
                    </label>
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </div>
      {status && <p className="journal-status journal-notes-status keep-case" role="status">{status}</p>}

      <input className="text-field keep-case journal-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="search notes" placeholder={desktop ? "search" : undefined} />
      <div className="journal-chips">
        <button className="journal-chip" aria-pressed={all} onClick={() => setAll((x) => !x)}>all</button>
        {allTags.map((t) => (
          <button key={t} className="journal-chip" aria-pressed={tags.includes(t)} onClick={() => setTags((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]))}>{t}</button>
        ))}
      </div>

      <ul className="journal-notes">
        {notes.map((n) => (
          <li key={n.id} className="blog-article-card journal-note">
            <button className="journal-note-head" onClick={() => onOpen(n.id)}>
              <span className="blog-article-title keep-case">{n.label || clip(n.transcript, 8)}</span>
              <span className="blog-article-meta">{fmtTime(n.created)}{n.duration ? ` · ${fmtSec(n.duration)}` : ""}</span>
            </button>
            {n.bullets.length > 0 && (
              <ul className="journal-bullets">
                {n.bullets.map((b, i) => (
                  <li key={i}>
                    <span className="keep-case">{b}</span>
                    <button className="journal-send" onClick={() => onInsert(`- ${b}\n`)} aria-label="insert into draft"><ArrowIcon /></button>
                  </li>
                ))}
              </ul>
            )}
            {(n.tags.length > 0 || all) && (
              <div className="journal-chips small">
                {all && <span className="journal-chip ws">{S.workspaces.find((w) => w.id === n.workspaceId)?.name}</span>}
                {n.tags.map((t) => <span key={t} className="journal-chip">{t}</span>)}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------- sheets ----------------
function SheetHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="sheet-header">
      <h2 className="sheet-title">{title}</h2>
      <button className="icon-btn" onClick={onClose} aria-label="close">✕</button>
    </div>
  );
}

function NoteSheet({ S, id, update, onClose }: { S: JournalState; id: string; update: (fn: (s: JournalState) => void) => void; onClose: () => void }) {
  const n = S.notes.find((x) => x.id === id);
  const [label, setLabel] = useState(n?.label ?? "");
  const [bullets, setBullets] = useState(n?.bullets.join("\n") ?? "");
  const [text, setText] = useState(n?.transcript ?? "");
  const [tags, setTags] = useState(n?.tags.join(", ") ?? "");
  const [wsId, setWsId] = useState(n?.workspaceId ?? S.current);
  const [src, setSrc] = useState<string>();
  const audio = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    let url: string | undefined;
    if (n?.audioId) getAudio(n.audioId).then((b) => { if (b) setSrc((url = URL.createObjectURL(b))); });
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [n?.audioId]);
  if (!n) return null;

  function close() {
    update((s) => {
      const x = s.notes.find((y) => y.id === id);
      if (!x) return;
      const t = text.trim();
      x.bullets = bullets.split("\n").map((b) => b.replace(/^[-*•]\s*/, "").trim()).filter(Boolean);
      if (!x.bullets.length && t) x.bullets = suggestBullets(t);
      x.label = label.trim() || (t ? clip(t, 5).replace(/…$/, "") : "");
      x.transcript = text;
      if (x.kind === "text" && !x.label && !t && !x.bullets.length) s.notes = s.notes.filter((y) => y.id !== id);
      x.tags = splitTags(tags);
      x.workspaceId = wsId;
    });
    onClose();
  }
  function mark() {
    const t = audio.current?.currentTime ?? 0;
    const m = prompt(fmtSec(t));
    if (m?.trim()) update((s) => { s.notes.find((y) => y.id === id)!.marks.push({ id: uid(), t, text: m.trim(), author: s.settings.author, created: Date.now() }); });
  }

  return (
    <Sheet onClose={close}>
      <SheetHead title={n.kind === "voice" ? "voice note" : "note"} onClose={close} />
      <div className="form">
        <label className="field-label">label</label>
        <input className="text-field keep-case" value={label} onChange={(e) => setLabel(e.target.value)} />
        {n.kind === "voice" && (
          <>
            <audio ref={audio} className="journal-audio" controls src={src} />
            <div className="journal-row">
              <button className="journal-pill" onClick={mark}>mark</button>
            </div>
            {n.marks.length > 0 && (
              <ul className="journal-marks">
                {[...n.marks].sort((a, b) => a.t - b.t).map((m) => (
                  <li key={m.id}>
                    <button onClick={() => { if (audio.current) { audio.current.currentTime = m.t; audio.current.play(); } }}>{fmtSec(m.t)}</button>
                    <span className="keep-case">{m.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <label className="field-label">bullets</label>
        <textarea className="text-field textarea-field keep-case" style={{ minHeight: 90 }} value={bullets} onChange={(e) => setBullets(e.target.value)} />
        <button className="text-btn" onClick={() => setBullets(suggestBullets(text).join("\n"))}>suggest</button>
        <label className="field-label">{n.kind === "voice" ? "transcript" : "text"}</label>
        <textarea className="text-field textarea-field keep-case" value={text} onChange={(e) => setText(e.target.value)} />
        <label className="field-label">tags</label>
        <input className="text-field keep-case" value={tags} onChange={(e) => setTags(e.target.value)} />
        <label className="field-label">workspace</label>
        <select className="text-field" value={wsId} onChange={(e) => setWsId(e.target.value)}>
          {S.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <div className="journal-row" style={{ marginTop: 18 }}>
          <button
            className="secondary-btn"
            onClick={() => {
              if (!confirm("delete?")) return;
              if (n.audioId) delAudio(n.audioId);
              update((s) => { s.notes = s.notes.filter((y) => y.id !== id); });
              onClose();
            }}
          >
            delete
          </button>
          <button className="primary-btn journal-done" onClick={close}>done</button>
        </div>
      </div>
    </Sheet>
  );
}

function WorkspaceSheet({ S, update, onClose }: { S: JournalState; update: (fn: (s: JournalState) => void) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  return (
    <Sheet onClose={onClose}>
      <SheetHead title="workspaces" onClose={onClose} />
      <div className="journal-ws-list">
        {S.workspaces.map((w) => (
          <button key={w.id} className="blog-article-card journal-ws-item" aria-current={w.id === S.current} onClick={() => { update((s) => { s.current = w.id; }); onClose(); }}>
            <span className="blog-article-title keep-case">{w.name}</span>
            <span className="blog-article-meta">{S.notes.filter((n) => n.workspaceId === w.id).length}</span>
          </button>
        ))}
      </div>
      <div className="form">
        <label className="field-label">name</label>
        <input className="text-field keep-case" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="journal-row" style={{ marginTop: 14 }}>
          <button className="secondary-btn" disabled={!name.trim()} onClick={() => { update((s) => { s.workspaces.find((w) => w.id === s.current)!.name = name.trim(); }); onClose(); }}>rename</button>
          <button className="primary-btn journal-done" disabled={!name.trim()} onClick={() => { const w = { id: uid(), name: name.trim(), created: Date.now() }; update((s) => { s.workspaces.push(w); s.current = w.id; }); onClose(); }}>new</button>
        </div>
      </div>
    </Sheet>
  );
}

function CommentSheet({ quote, onClose, onSave }: { quote: string; onClose: () => void; onSave: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <Sheet onClose={onClose}>
      <SheetHead title="comment" onClose={onClose} />
      <div className="form">
        <blockquote className="journal-quote-block keep-case">“{quote}”</blockquote>
        <textarea className="text-field textarea-field keep-case" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        <button className="primary-btn journal-done" disabled={!text.trim()} onClick={() => onSave(text.trim())}>add</button>
      </div>
    </Sheet>
  );
}

function SettingsSheet({ S, update, onClose, setStatus }: { S: JournalState; update: (fn: (s: JournalState) => void) => void; onClose: () => void; setStatus: (s: string) => void }) {
  const [f, setF] = useState({ ...S.settings });
  const close = () => { update((s) => { Object.assign(s.settings, f, { author: f.author.trim() || "me" }); }); onClose(); };
  const b64 = (b: Blob) => new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(",")[1]); fr.readAsDataURL(b); });

  async function backup() {
    const audio: Record<string, { type: string; data: string }> = {};
    for (const n of S.notes) if (n.audioId) { const b = await getAudio(n.audioId); if (b) audio[n.audioId] = { type: b.type, data: await b64(b) }; }
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([JSON.stringify({ ...S, settings: { ...S.settings, token: "" }, audio })], { type: "application/json" })), download: `journal-${today()}.json` });
    document.body.append(a); a.click(); a.remove();
  }
  async function restore(file: File) {
    const data = JSON.parse(await file.text());
    for (const [id, a] of Object.entries(data.audio || {}) as [string, { type: string; data: string }][]) {
      await putAudio(id, new Blob([Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0))], { type: a.type }));
    }
    delete data.audio;
    data.settings.token = S.settings.token;
    update((s) => Object.assign(s, data));
    setStatus("restored");
    onClose();
  }

  return (
    <Sheet onClose={close}>
      <SheetHead title="settings" onClose={close} />
      <div className="form">
        {(["author", "repo", "branch", "inbox"] as const).map((k) => (
          <div key={k} className="form">
            <label className="field-label">{k === "author" ? "name" : k}</label>
            <input className="text-field keep-case" value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
          </div>
        ))}
        <label className="field-label">token</label>
        <input className="text-field" type="password" autoComplete="off" value={f.token} onChange={(e) => setF({ ...f, token: e.target.value.trim() })} />
        <div className="journal-row" style={{ marginTop: 18 }}>
          <button className="secondary-btn" onClick={backup}>backup</button>
          <label className="secondary-btn journal-file">restore<input type="file" accept="application/json,.json" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) restore(f); }} /></label>
        </div>
        <p className="journal-build">{BUILD}</p>
      </div>
    </Sheet>
  );
}
