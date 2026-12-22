import { useMemo, useState } from "react";
import { ARTWORKS, pickArtwork } from "../data/artworks";

const WASHES = [
  "linear-gradient(155deg, #6b3f2a 0%, #2c1810 60%, #14100c 100%)",
  "linear-gradient(155deg, #40506b 0%, #202a3a 55%, #14100c 100%)",
  "linear-gradient(155deg, #5c4a2e 0%, #2a2015 55%, #14100c 100%)",
  "linear-gradient(155deg, #4a3350 0%, #251c2a 55%, #14100c 100%)",
  "linear-gradient(155deg, #2e4a3e 0%, #1a251f 55%, #14100c 100%)",
];

// The journal's raw variant: torn, tilted, ink-washed, and always the full-resolution original.
export function JournalArt({ seed, id }: { seed: string; id?: string }) {
  const a = useMemo(() => ARTWORKS.find((x) => x.id === id) ?? pickArtwork(seed), [seed, id]);
  const [failed, setFailed] = useState(false);
  const src = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(a.commonsFile.replace(/ /g, "_"))}`;
  return (
    <div className="journal-art">
      {failed ? (
        <div className="artwork-panel-fallback" style={{ background: WASHES[Math.abs(seed.length + a.id.length) % WASHES.length] }}>
          <svg className="artwork-panel-fallback-mark" viewBox="0 0 64 64" aria-hidden="true">
            <path d="M8 44 C 18 20, 30 20, 32 32 C 34 44, 46 44, 56 20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="32" cy="32" r="3" fill="currentColor" />
          </svg>
        </div>
      ) : (
        <img src={src} alt={`${a.title} by ${a.artist}`} loading="lazy" decoding="async" onError={() => setFailed(true)} />
      )}
    </div>
  );
}
