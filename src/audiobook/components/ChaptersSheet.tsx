import { Sheet } from "../../components/Sheet";
import type { Chapter } from "../types";

export function ChaptersSheet({
  chapters,
  currentChunkIndex,
  onSelect,
  onClose,
}: {
  chapters: Chapter[];
  currentChunkIndex: number;
  onSelect: (chunkIndex: number) => void;
  onClose: () => void;
}) {
  return (
    <Sheet onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title">chapters</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="exercise-list">
        {chapters.map((chapter, i) => {
          const active =
            currentChunkIndex >= chapter.chunkIndex &&
            (i === chapters.length - 1 || currentChunkIndex < chapters[i + 1].chunkIndex);
          return (
            <button
              key={`${chapter.chunkIndex}-${chapter.title}`}
              className={`audiobook-chapter-row ${active ? "active" : ""}`}
              onClick={() => onSelect(chapter.chunkIndex)}
            >
              {chapter.title}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}
