import { useCallback, useEffect, useState } from "react";
import { Sheet } from "../components/Sheet";
import { go, useDesktop } from "../desktop/env";
import { formatDateLong, toISODate, todayISO } from "../utils/date";
import { TIMES } from "./times.mjs";
import { DEFAULT_QUESTION, addNote, deleteNote, editNote, getState, mutate, presumedVia, setPrefs, useCheckins, type CheckNote, type Via } from "./store";
import { syncNow, syncTarget } from "./sync";

// Routes: #checkin (write a note), #checkin/reminder (same, opened from a reminder's link),
// #checkin/notes, #checkin/settings.
const TABS = [["", "note"], ["notes", "notes"], ["settings", "reminder"]] as const;
const FULL = "couldn't save: this browser is out of storage";

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function CheckinApp({ route, onBack }: { route: string; onBack: () => void }) {
  const page = route.split("/")[1] ?? "";
  const { notes, prefs, sync } = useCheckins();
  const [status, setStatus] = useState("");

  const runSync = useCallback(() => {
    if (getState().sync) void syncNow().then(setStatus);
  }, []);
  // on open, on return to the app, and shortly after any change
  useEffect(() => {
    const seen = () => { if (document.visibilityState === "visible") runSync(); };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [runSync]);
  useEffect(() => {
    const t = setTimeout(runSync, 800);
    return () => clearTimeout(t);
  }, [notes, prefs, sync, runSync]);

  const settings = <SettingsPage status={status} />;
  const write = <NotePage fromLink={page === "reminder"} />;
  const current = (path: string) => page === path || (path === "" && page === "reminder");

  // On the Mac the notes stay open beside whatever is on the left.
  if (useDesktop()) {
    const left = page === "settings" ? "settings" : "";
    return (
      <div className="checkin checkin-desk">
        <header>
          <button onClick={onBack}>‹ home</button>
          {TABS.filter(([path]) => path !== "notes").map(([path, label]) => (
            <button key={label} aria-current={left === path ? "page" : undefined} onClick={() => go(path ? `checkin/${path}` : "checkin")}>{label}</button>
          ))}
        </header>
        <main>{left ? settings : write}</main>
        <aside><NotesPage /></aside>
      </div>
    );
  }

  return (
    <div className="app-shell checkin">
      <button className="back-btn" onClick={onBack} aria-label="back to home">‹ home</button>
      <main className="app-main">
        {page === "notes" ? <NotesPage /> : page === "settings" ? settings : write}
      </main>
      <nav className="bottom-nav">
        {TABS.map(([path, label]) => (
          <button key={label} className={`nav-btn ${current(path) ? "active" : ""}`} onClick={() => go(path ? `checkin/${path}` : "checkin")}>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function ViaToggle({ via, onChange }: { via: Via; onChange: (v: Via) => void }) {
  return (
    <label className="checkin-via">
      <input type="checkbox" checked={via === "reminder"} onChange={(e) => onChange(e.target.checked ? "reminder" : "self")} />
      from the reminder
    </label>
  );
}

function NotePage({ fromLink }: { fromLink: boolean }) {
  const { prefs } = useCheckins();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Via | null>(null);
  const [message, setMessage] = useState("");
  const via = picked ?? (fromLink ? "reminder" : presumedVia(prefs.time));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    if (!addNote(text.trim(), via)) return setMessage(FULL);
    setText("");
    setPicked(null);
    setMessage("saved");
  }

  return (
    <form className="page checkin-write" onSubmit={submit}>
      <h1 className="checkin-question"><label htmlFor="checkin-text">{prefs.question}</label></h1>
      <input
        id="checkin-text"
        className="text-field"
        placeholder="about five words"
        maxLength={200}
        autoComplete="off"
        enterKeyHint="done"
        autoFocus
        value={text}
        onChange={(e) => { setText(e.target.value); setMessage(""); }}
      />
      <ViaToggle via={via} onChange={setPicked} />
      <button className="primary-btn" type="submit" disabled={!text.trim()}>save</button>
      <p className="hint" role="status">{message}</p>
    </form>
  );
}

function NotesPage() {
  const notes = useCheckins().notes.filter((n) => !n.deleted);
  const [editing, setEditing] = useState<CheckNote | null>(null);
  const [copying, setCopying] = useState(false);

  // only days that have notes; the rest are simply not there
  const days = new Map<string, CheckNote[]>();
  for (const n of [...notes].sort((a, b) => b.at - a.at)) {
    const day = toISODate(new Date(n.at));
    days.set(day, [...(days.get(day) ?? []), n]);
  }

  return (
    <div className="page">
      <div className="checkin-head">
        <h1 className="today-date">notes</h1>
        {notes.length > 0 && <button className="text-btn" onClick={() => setCopying(true)}>copy notes</button>}
      </div>
      {[...days].map(([day, list]) => (
        <section key={day} className="checkin-day">
          <h2>{formatDateLong(day)}</h2>
          {list.map((n) => (
            <button key={n.id} className="checkin-row" onClick={() => setEditing(n)}>
              <time>{clock(n.at)}</time>
              <span className="checkin-text">{n.text}</span>
              {n.via === "reminder" && <small>reminder</small>}
            </button>
          ))}
        </section>
      ))}
      {editing && <EditSheet note={editing} onClose={() => setEditing(null)} />}
      {copying && <CopySheet notes={notes} onClose={() => setCopying(false)} />}
    </div>
  );
}

function SheetHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="sheet-header">
      <h2 className="sheet-title">{title}</h2>
      <button className="icon-btn" onClick={onClose} aria-label="close">✕</button>
    </div>
  );
}

function EditSheet({ note, onClose }: { note: CheckNote; onClose: () => void }) {
  const [text, setText] = useState(note.text);
  const [via, setVia] = useState(note.via);
  const [error, setError] = useState("");
  const done = (ok: boolean) => (ok ? onClose() : setError(FULL));
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={clock(note.at)} onClose={onClose} />
      <div className="form checkin">
        <input className="text-field" aria-label="note" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} />
        <ViaToggle via={via} onChange={setVia} />
        <button className="primary-btn" disabled={!text.trim()} onClick={() => done(editNote(note.id, { text: text.trim(), via }))}>save</button>
        <button className="text-btn checkin-delete" onClick={() => done(deleteNote(note.id))}>delete</button>
        <p className="hint" role="status">{error}</p>
      </div>
    </Sheet>
  );
}

function CopySheet({ notes, onClose }: { notes: CheckNote[]; onClose: () => void }) {
  const [from, setFrom] = useState(() => toISODate(new Date(Math.min(...notes.map((n) => n.at)))));
  const [to, setTo] = useState(todayISO);
  const [message, setMessage] = useState("");
  const text = notes
    .filter((n) => { const d = toISODate(new Date(n.at)); return d >= from && d <= to; })
    .sort((a, b) => a.at - b.at)
    .map((n) => `${toISODate(new Date(n.at))} ${clock(n.at)}  ${n.text}${n.via === "reminder" ? " (reminder)" : ""}`)
    .join("\n");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("copied");
    } catch {
      setMessage("couldn't copy: select the text above instead");
    }
  }

  return (
    <Sheet onClose={onClose}>
      <SheetHead title="copy notes" onClose={onClose} />
      <div className="form checkin">
        <div className="checkin-range">
          <label><span className="field-label">from</span><input className="text-field" type="date" value={from} max={to} onChange={(e) => { setFrom(e.target.value); setMessage(""); }} /></label>
          <label><span className="field-label">to</span><input className="text-field" type="date" value={to} min={from} onChange={(e) => { setTo(e.target.value); setMessage(""); }} /></label>
        </div>
        <pre className="checkin-preview">{text}</pre>
        <button className="primary-btn" disabled={!text} onClick={copy}>copy</button>
        <p className="hint" role="status">{message}</p>
      </div>
    </Sheet>
  );
}

function spoken(time: string) {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

function SettingsPage({ status }: { status: string }) {
  const { prefs, sync } = useCheckins();
  const [question, setQuestion] = useState(prefs.question);
  const [error, setError] = useState("");
  useEffect(() => setQuestion(prefs.question), [prefs.question]);
  const saved = (ok: boolean) => setError(ok ? "" : FULL);
  const target = syncTarget();

  return (
    <div className="page">
      <h1 className="today-date">reminder</h1>
      <div className="form">
        <label className="field-label" htmlFor="checkin-time">once a day, at</label>
        <select id="checkin-time" className="text-field" value={prefs.time} onChange={(e) => saved(setPrefs({ time: e.target.value }))}>
          <option value="">no reminder</option>
          {TIMES.map((t) => <option key={t} value={t}>{spoken(t)}</option>)}
        </select>
        {prefs.time && (
          <div className="checkin-setup">
            <a className="primary-btn" href={`./reminders/${prefs.time.replace(":", "")}.ics`}>add to calendar</a>
            <p className="hint">
              adds a daily event called “check-in” with an alert. pick a calendar only you can see, and check that its alert says “at time of event”.
              to move it or stop it, delete the event and all future ones.
            </p>
            <details>
              <summary>i'd rather be able to snooze it</summary>
              <p className="hint">
                skip the calendar and say to siri: “remind me every day at {spoken(prefs.time)} to check in”.
                apple reminders can snooze, but keeps an ignored one on its list until you tick it.
              </p>
            </details>
          </div>
        )}

        <label className="field-label" htmlFor="checkin-q">question</label>
        <input
          id="checkin-q"
          className="text-field"
          maxLength={120}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onBlur={() => { const q = question.trim() || DEFAULT_QUESTION; setQuestion(q); if (q !== prefs.question) saved(setPrefs({ question: q })); }}
        />

        <label className="checkin-via checkin-sync">
          <input type="checkbox" checked={sync} disabled={!target && !sync} onChange={(e) => saved(mutate((s) => ({ ...s, sync: e.target.checked })))} />
          same notes on phone and mac
        </label>
        <p className="hint">
          {target
            ? `off, notes stay in this browser. on, they are also kept in your private repository ${target.repo}, where deleted notes remain in its history. switch it on on both devices.`
            : "notes stay in this browser. to share them between devices, first add your token in writing settings."}
        </p>
        <p className="hint" role="status">{error || (sync ? status : "")}</p>
      </div>
    </div>
  );
}
