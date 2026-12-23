import { useMemo, useRef, useState } from "react";
import { motion, useScroll, useTransform, type MotionValue } from "framer-motion";
import { ARTWORKS, artworkImageUrl, pickArtwork, type Artwork } from "../data/artworks";
import artworkSizes from "../data/artwork-sizes.json";
import { Lightbox } from "../components/Lightbox";
import { useBookmarks } from "../context/BookmarksContext";
import { POSTS } from "../journal/posts";
import { load, save } from "../journal/store";
import { todayISO } from "../utils/date";
import { go, useStill } from "./env";
import { Drift, Painting, Tilt, usePointer } from "./motion";
import { OrbField, type FieldOrb } from "./OrbField";

const WALL = 9;
// Pixel size of each bundled painting. One that isn't listed is left off this page.
const SIZES = artworkSizes as unknown as Record<string, [number, number] | undefined>;
const ratio = (a: Artwork) => { const s = SIZES[a.id]; return s ? s[0] / s[1] : 0; };
// Wide enough to fill a Mac window without losing its subject, and large enough to stay sharp.
const fillsWindow = (a: Artwork) => ratio(a) >= 1.25 && ratio(a) <= 2.4 && SIZES[a.id]![0] >= 1400;
const fitsWall = (a: Artwork) => ratio(a) >= 0.55 && ratio(a) <= 2.6;

// The day's painting if it suits, else the next pick for that day that does.
function pickWhere(seed: string, ok: (a: Artwork) => boolean): Artwork {
  for (let i = 0; i < 400; i++) {
    const a = pickArtwork(i ? `${seed}-${i}` : seed);
    if (ok(a)) return a;
  }
  return ARTWORKS.find(ok) ?? pickArtwork(seed);
}
const credit = (a: Artwork) => `${a.artist}, ${a.year} · ${a.museum}`;

export function DesktopHome({ orbs, onBookmarks, onArchive }: { orbs: FieldOrb[]; onBookmarks: () => void; onArchive: () => void }) {
  const day = todayISO();
  const still = useStill();
  const pointer = usePointer();
  const page = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLElement>(null);
  const wall = useRef<HTMLElement>(null);
  const [open, setOpen] = useState<Artwork | null>(null);
  const { isBookmarked, toggleBookmark } = useBookmarks();

  const art = useMemo(() => pickWhere(`home-${day}`, fillsWindow), [day]);
  const columns = useMemo(() => {
    const out: Artwork[] = [];
    for (let i = 0; out.length < WALL && i < 200; i++) {
      const a = pickArtwork(`wall-${i}-${day}`);
      if (a.id !== art.id && !out.includes(a) && fitsWall(a)) out.push(a);
    }
    // uncropped pieces differ in height: each goes to the column that is shortest so far
    const cols = [0, 1, 2].map(() => ({ height: 0, items: [] as Artwork[] }));
    for (const a of out) {
      const c = cols.reduce((x, y) => (y.height < x.height ? y : x));
      c.items.push(a);
      c.height += 1 / ratio(a);
    }
    return cols.map((c) => c.items);
  }, [day, art]);
  const drafts = useMemo(() => {
    const s = load();
    return s.drafts
      .filter((d) => !d.publishedPath && (d.title.trim() || d.body.trim()))
      .sort((a, b) => b.updated - a.updated)
      .slice(0, 6)
      .map((d) => ({ ...d, words: d.body.split(/\s+/).filter(Boolean).length }));
  }, []);

  const h = useScroll({ container: page, target: hero, offset: ["start start", "end start"] }).scrollYProgress;
  const k = still ? 0 : 1;
  const paintingY = useTransform(h, [0, 1], ["0%", `${28 * k}%`]);
  const titleY = useTransform(h, [0, 1], [0, -140 * k]);
  const fade = useTransform(h, [0, 0.75], [1, still ? 1 : 0]);
  const w = useScroll({ container: page, target: wall, offset: ["start end", "end start"] }).scrollYProgress;

  function openDraft(workspaceId: string) {
    const s = load();
    s.current = workspaceId;
    save(s);
    go("journal/write");
  }

  return (
    <div className="desk-home" ref={page}>
      <nav className="desk-nav">
        <button onClick={() => go("journal")}>writing</button>
        <button onClick={onBookmarks}>bookmarked art</button>
        <button onClick={onArchive}>archive</button>
      </nav>

      <header className="desk-hero" ref={hero}>
        <motion.div className="desk-hero-back" style={{ y: paintingY }}>
          <Drift pointer={pointer} depth={22} className="desk-fill">
            <Painting art={art} sharp />
          </Drift>
        </motion.div>
        <div className="desk-hero-scrim" />
        <motion.div className="desk-hero-front" style={{ y: titleY, opacity: fade }}>
          <Drift pointer={pointer} depth={-7}>
            <h1>the right tracking app</h1>
          </Drift>
          <OrbField orbs={orbs} />
        </motion.div>
        <motion.div className="desk-credit" style={{ opacity: fade }}>
          <button onClick={() => setOpen(art)}><em>{art.title}</em><span>{credit(art)}</span></button>
          <label>
            <input type="checkbox" checked={isBookmarked(art.id)} onChange={() => toggleBookmark(art.id)} />
            {isBookmarked(art.id) ? "bookmarked" : "bookmark"}
          </label>
        </motion.div>
      </header>

      <section className="desk-paper blog-shell">
        <div className="desk-inner">
          <div className="desk-section-head">
            <h2>writing</h2>
            <button className="journal-pill journal-pill-strong" onClick={() => go("journal/write")}>write</button>
          </div>
          <div className="desk-cards">
            {POSTS.slice(0, 6).map((p) => (
              <Tilt key={p.slug}>
                <button className="desk-card" onClick={() => go(`journal/read/${p.slug}`)}>
                  <strong>{p.title}</strong>
                  {p.summary && <p>{p.summary}</p>}
                  <small>{p.date} · {p.minutes} min</small>
                </button>
              </Tilt>
            ))}
            {drafts.map((d) => (
              <Tilt key={d.id}>
                <button className="desk-card desk-card-draft" onClick={() => openDraft(d.workspaceId)}>
                  <strong>{d.title || "untitled"}</strong>
                  <p>{d.summary || d.body.slice(0, 140)}</p>
                  <small>draft · {d.words} words</small>
                </button>
              </Tilt>
            ))}
          </div>
          {!POSTS.length && !drafts.length && <p className="desk-empty">nothing here yet</p>}
        </div>
      </section>

      <section className="desk-wall" ref={wall}>
        {columns.map((items, c) => (
          <Column key={c} progress={w} travel={still ? 0 : [-60, 130, -170][c]}>
            {items.map((a) => (
              <Tilt key={a.id} max={4}>
                <button className="desk-piece" style={{ aspectRatio: ratio(a) }} onClick={() => setOpen(a)}>
                  <Painting art={a} />
                  <span><em>{a.title}</em>{credit(a)}</span>
                </button>
              </Tilt>
            ))}
          </Column>
        ))}
      </section>

      {open && <Lightbox src={artworkImageUrl(open, 1920)} alt={`${open.title} by ${open.artist}`} caption={`${open.title}, ${credit(open)}`} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Column({ progress, travel, children }: { progress: MotionValue<number>; travel: number; children: React.ReactNode }) {
  const y = useTransform(progress, [0, 1], [travel, -travel]);
  return <motion.div className="desk-col" style={{ y }}>{children}</motion.div>;
}
