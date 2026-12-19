import { useState } from "react";
import { ArtworkPanel } from "./components/ArtworkPanel";
import { HomeMenu } from "./components/HomeMenu";
import { BookmarkedArtPage } from "./components/BookmarkedArtPage";
import { todayISO } from "./utils/date";

export function Home({
  onEnterWorkout,
  onEnterNutrition,
  onEnterTd,
  onEnterBetterD,
  onEnterBlog,
  onEnterAudiobook,
}: {
  onEnterWorkout: () => void;
  onEnterNutrition: () => void;
  onEnterTd: () => void;
  onEnterBetterD: () => void;
  onEnterBlog: () => void;
  onEnterAudiobook: () => void;
}) {
  const [showBookmarks, setShowBookmarks] = useState(false);

  if (showBookmarks) {
    return <BookmarkedArtPage onBack={() => setShowBookmarks(false)} />;
  }

  return (
    <div className="home-shell">
      <div className="home-art-backdrop">
        <ArtworkPanel seed={`home-${todayISO()}`} variant="hero" minHeight="100%" />
      </div>
      <div className="home-scrim" />
      <HomeMenu onBookmarkedArt={() => setShowBookmarks(true)} />
      <div className="home-content">
        <h1 className="home-title">the right tracking app</h1>
        <div className="orb-grid">
          <div className="orb-col">
            <button className="orb orb-m" onClick={onEnterWorkout}>
              <span className="orb-label">m</span>
            </button>
            <button className="orb orb-n" onClick={onEnterNutrition}>
              <span className="orb-label">n</span>
            </button>
            <button className="orb orb-blog" onClick={onEnterBlog}>
              <span className="orb-label">f</span>
            </button>
          </div>
          <div className="orb-col orb-col-offset">
            <button className="orb orb-td" onClick={onEnterTd}>
              <span className="orb-label">td</span>
            </button>
            <button className="orb orb-bd" onClick={onEnterBetterD}>
              <span className="orb-label">d</span>
            </button>
            <button className="orb orb-ab" onClick={onEnterAudiobook}>
              <span className="orb-label">a</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
