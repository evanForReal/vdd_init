import { useEffect, useRef, useState } from "react";
import { useAudiobooks } from "../context/AudiobookContext";
import { ChunkPlayer, speechSynthesisSupported } from "../tts";
import { PauseIcon, PlayIcon } from "../components/Icons";
import type { PlaybackRate } from "../types";

const RATES: PlaybackRate[] = [1, 1.5, 2, 3];

export function ReaderPage({ bookId, onBack }: { bookId: string; onBack: () => void }) {
  const { books, getChunks, setCurrentChunkIndex, setRate, setStatus, renameBook } = useAudiobooks();
  const book = books.find((b) => b.id === bookId);

  const [chunks, setChunks] = useState<string[] | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [index, setIndex] = useState(book?.currentChunkIndex ?? 0);
  const [editingTitle, setEditingTitle] = useState(false);
  const playerRef = useRef<ChunkPlayer | null>(null);

  useEffect(() => {
    let cancelled = false;
    getChunks(bookId).then((loaded) => {
      if (!cancelled) setChunks((loaded ?? []).map((c) => c.text));
    });
    return () => {
      cancelled = true;
    };
  }, [bookId, getChunks]);

  useEffect(() => {
    if (!chunks || !book) return;
    const player = new ChunkPlayer(chunks, book.currentChunkIndex, book.rate, {
      onChunkStart: (i) => {
        setIndex(i);
        setCurrentChunkIndex(bookId, i);
      },
      onFinished: () => {
        setIsPlaying(false);
        setStatus(bookId, "done");
      },
      onError: () => setIsPlaying(false),
    });
    playerRef.current = player;
    return () => {
      player.stop();
      playerRef.current = null;
    };
    // Rebuilt only when the chunk text or book identity changes -- rate and
    // resume position are applied via the player's own setRate/seek below,
    // not by recreating the player (that would restart from book.rate /
    // book.currentChunkIndex as they were at mount, stale on every change).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chunks, bookId]);

  if (!book) {
    return (
      <div className="page">
        <button className="back-btn" onClick={onBack} aria-label="Back to library">
          ‹ library
        </button>
        <p className="empty-state">book not found.</p>
      </div>
    );
  }

  function togglePlay() {
    const player = playerRef.current;
    if (!player || !book) return;
    if (player.isPlaying) {
      player.pause();
      setIsPlaying(false);
    } else {
      if (book.status === "to-listen") setStatus(bookId, "listening");
      player.play();
      setIsPlaying(true);
    }
  }

  function skip(delta: number) {
    const player = playerRef.current;
    if (!player) return;
    player.seek(player.currentIndex + delta);
    // A paused seek never speaks (speakCurrent only runs if play() follows),
    // so it never fires the onChunkStart event the displayed index/caption
    // normally updates from -- update them directly here too, or skipping
    // while paused would silently do nothing visible.
    setIndex(player.currentIndex);
    setCurrentChunkIndex(bookId, player.currentIndex);
    setIsPlaying(player.isPlaying);
  }

  function changeRate(rate: PlaybackRate) {
    playerRef.current?.setRate(rate);
    setRate(bookId, rate);
  }

  const total = chunks?.length ?? book.totalChunks;
  const pct = total > 0 ? Math.min(100, Math.round((index / total) * 100)) : 0;
  const currentText = chunks?.[index] ?? "";

  return (
    <div className="page">
      <button className="back-btn" onClick={onBack} aria-label="Back to library">
        ‹ library
      </button>

      <header className="today-header audiobook-reader-header">
        {editingTitle ? (
          <input
            className="sheet-title-input"
            autoFocus
            defaultValue={book.title}
            onBlur={(e) => {
              renameBook(bookId, e.target.value);
              setEditingTitle(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        ) : (
          <button className="today-date audiobook-title-btn" onClick={() => setEditingTitle(true)}>
            {book.title}
          </button>
        )}
        {book.author && <div className="meso-name">{book.author}</div>}
      </header>

      {!speechSynthesisSupported() ? (
        <div className="banner warning">this browser can't read text aloud.</div>
      ) : !chunks ? (
        <p className="empty-state">loading...</p>
      ) : (
        <>
          <div className="audiobook-progress-track">
            <div className="audiobook-progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <p className="audiobook-progress-label">
            chunk {Math.min(index + 1, total)} of {total}
          </p>

          <p className="audiobook-caption">{currentText}</p>

          <div className="audiobook-transport">
            <button className="icon-btn" onClick={() => skip(-1)} aria-label="Previous chunk">
              ‹
            </button>
            <button className="primary-btn audiobook-play-btn" onClick={togglePlay}>
              {isPlaying ? <PauseIcon /> : <PlayIcon />}
            </button>
            <button className="icon-btn" onClick={() => skip(1)} aria-label="Next chunk">
              ›
            </button>
          </div>

          <div className="mode-toggle audiobook-rate-toggle">
            {RATES.map((rate) => (
              <button
                key={rate}
                className={`mode-toggle-btn ${book.rate === rate ? "active" : ""}`}
                onClick={() => changeRate(rate)}
              >
                {rate}x
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
