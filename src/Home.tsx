import { useState } from "react";
import { ArtworkPanel } from "./components/ArtworkPanel";
import { HomeMenu } from "./components/HomeMenu";
import { BookmarkedArtPage } from "./components/BookmarkedArtPage";
import { DesktopHome } from "./desktop/DesktopHome";
import { useDesktop } from "./desktop/env";
import { todayISO } from "./utils/date";

export function Home({
  onEnterWorkout,
  onEnterNutrition,
  onEnterTd,
  onEnterBetterD,
  onEnterBlog,
  onEnterAudiobook,
  onEnterCheckin,
}: {
  onEnterWorkout: () => void;
  onEnterNutrition: () => void;
  onEnterTd: () => void;
  onEnterBetterD: () => void;
  onEnterBlog: () => void;
  onEnterAudiobook: () => void;
  onEnterCheckin: () => void;
}) {
  const desktop = useDesktop();
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [showArchive, setShowArchive] = useState(false);

  // Reading order of the honeycomb (left, right, left, ...). `archived` is set here in code only:
  // archived modules leave the home screen and wait in the menu's archive, still openable.
  const orbs: Orb[] = [
    { key: "m", label: "m", name: "workouts", cls: "orb-m", open: onEnterWorkout, archived: true },
    { key: "td", label: "td", name: "to do", cls: "orb-td", open: onEnterTd, archived: true },
    { key: "n", label: "n", name: "nutrition", cls: "orb-n", open: onEnterNutrition },
    { key: "d", label: "d", name: "languages", cls: "orb-bd", open: onEnterBetterD, archived: true },
    { key: "w", label: "w", name: "writing", cls: "orb-blog", open: onEnterBlog },
    { key: "a", label: "a", name: "audiobooks", cls: "orb-ab", open: onEnterAudiobook },
    { key: "c", label: "c", name: "check-ins", cls: "orb-ci", open: onEnterCheckin },
  ];

  if (showBookmarks) {
    return <BookmarkedArtPage onBack={() => setShowBookmarks(false)} />;
  }
  if (showArchive) {
    return (
      <div className="app-shell home-archive">
        <button className="back-btn" onClick={() => setShowArchive(false)} aria-label="back to home">
          ‹ home
        </button>
        <main className="app-main">
          <div className="page">
            <h1 className="home-archive-title">archive</h1>
            <OrbGrid orbs={orbs.filter((o) => o.archived)} />
          </div>
        </main>
      </div>
    );
  }

  if (desktop) {
    return <DesktopHome orbs={orbs.filter((o) => !o.archived)} onBookmarks={() => setShowBookmarks(true)} onArchive={() => setShowArchive(true)} />;
  }

  return (
    <div className="home-shell">
      <div className="home-art-backdrop">
        <ArtworkPanel seed={`home-${todayISO()}`} variant="hero" minHeight="100%" />
      </div>
      <div className="home-scrim" />
      <HomeMenu onBookmarkedArt={() => setShowBookmarks(true)} onArchive={() => setShowArchive(true)} />
      <div className="home-content">
        <h1 className="home-title">the right tracking app</h1>
        <OrbGrid orbs={orbs.filter((o) => !o.archived)} />
      </div>
    </div>
  );
}

interface Orb {
  key: string;
  label: string;
  name: string;
  cls: string;
  open: () => void;
  archived?: boolean;
}

function OrbGrid({ orbs }: { orbs: Orb[] }) {
  const col = (side: number) =>
    orbs
      .filter((_, i) => i % 2 === side)
      .map((o) => (
        <button key={o.key} className={`orb ${o.cls}`} onClick={o.open}>
          <span className="orb-label">{o.label}</span>
        </button>
      ));
  return (
    <div className="orb-grid">
      <div className="orb-col">{col(0)}</div>
      <div className="orb-col orb-col-offset">{col(1)}</div>
    </div>
  );
}
