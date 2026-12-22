import { useState } from "react";
import { MenuIcon, BookmarkIcon } from "../nutrition/components/Icons";

// Mirrors TdMenu.tsx's foldout-hamburger pattern, applied to the Home
// screen itself rather than a module tab.
export function HomeMenu({
  onBookmarkedArt,
  onArchive,
}: {
  onBookmarkedArt: () => void;
  onArchive: () => void;
}) {
  const [open, setOpen] = useState(false);

  function pick(fn: () => void) {
    setOpen(false);
    fn();
  }

  return (
    <div className="home-menu">
      <button
        className="icon-btn home-menu-btn"
        onClick={() => setOpen((o) => !o)}
        aria-label="menu"
      >
        <MenuIcon />
      </button>
      {open && (
        <>
          <div className="home-menu-scrim" onClick={() => setOpen(false)} />
          <div className="home-menu-panel">
            <button
              className="home-menu-item"
              onClick={() => pick(onBookmarkedArt)}
            >
              <BookmarkIcon className="home-menu-icon" />
              <span>bookmarked art</span>
            </button>
            <button className="home-menu-item" onClick={() => pick(onArchive)}>
              <svg className="home-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3.5 5.5h17v4h-17zM5 9.5v9h14v-9M10 13h4" />
              </svg>
              <span>archive</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
