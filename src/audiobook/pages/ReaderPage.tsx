import { useEffect, useMemo, useRef, useState } from "react";
import { useAudiobooks } from "../context/AudiobookContext";
import { ChunkPlayer, speechSynthesisSupported, type AudiobookPlayer } from "../tts";
import { PrerenderedAudioPlayer } from "../audioPlayer";
import { PauseIcon, PlayIcon } from "../components/Icons";
import { ChaptersSheet } from "../components/ChaptersSheet";
import type { PlaybackRate } from "../types";

const RATES: PlaybackRate[] = [1, 1.5, 2, 3];

export function ReaderPage({ bookId, onBack }: { bookId: string; onBack: () => void }) {
  const { books, getChunks, setCurrentChunkIndex, setRate, setStatus, renameBook } = useAudiobooks();
  const book = books.find((b) => b.id === bookId);

  const [chunks, setChunks] = useState<string[] | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [index, setIndex] = useState(book?.currentChunkIndex ?? 0);
  const [editingTitle, setEditingTitle] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const playerRef = useRef<AudiobookPlayer | null>(null);

  useEffect(() => {
    let cancelled = false;
    getChunks(bookId).then((loaded) => {
      if (!cancelled) setChunks((loaded ?? []).map((c) => c.text));
    });
    return () => {
      cancelled = true;
    };
  }, [bookId, getChunks]);

  // Real pre-rendered narration (voice-training/) is only ever complete for
  // a book or not at all here -- a partial render (still being generated,
  // or genuinely missing some chunks) falls all the way back to live
  // speechSynthesis for the whole book rather than switching players
  // mid-playback chunk by chunk, which is why this checks every entry is
  // present, not just that the array exists.
  const audioUrls = useMemo(() => {
    const files = book?.audioChunkFiles;
    if (!chunks || !files || files.length !== chunks.length) return null;
    if (!files.every((f): f is string => f != null)) return null;
    return files.map((f) => `${import.meta.env.BASE_URL}audiobooks/${bookId}/audio/${f}`);
  }, [book?.audioChunkFiles, chunks, bookId]);

  useEffect(() => {
    if (!chunks || !book) return;
    const callbacks = {
      onChunkStart: (i: number) => {
        setPlaybackError(null);
        setIndex(i);
        setCurrentChunkIndex(bookId, i);
      },
      onFinished: () => {
        setIsPlaying(false);
        setStatus(bookId, "done");
      },
      onError: (error: string) => {
        setIsPlaying(false);
        setPlaybackError(error);
      },
    };
    const player: AudiobookPlayer = audioUrls
      ? new PrerenderedAudioPlayer(audioUrls, book.currentChunkIndex, book.rate, callbacks)
      : new ChunkPlayer(chunks, book.currentChunkIndex, book.rate, callbacks);
    playerRef.current = player;
    return () => {
      player.stop();
      playerRef.current = null;
    };
    // Rebuilt only when the chunk text, the resolved audio URLs, or book
    // identity changes -- rate and resume position are applied via the
    // player's own setRate/seek below, not by recreating the player (that
    // would restart from book.rate/book.currentChunkIndex as they were at
    // mount, stale on every change).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chunks, audioUrls, bookId]);

  // The chapter containing the current chunk -- the last chapter whose
  // start is at or before it. Chapters are a navigation aid layered on top
  // of continuous playback, never a pause point, so this is purely display.
  const chapters = book?.chapters ?? [];
  const currentChapter = useMemo(() => {
    let current: { title: string; number: number } | undefined;
    chapters.forEach((c, i) => {
      if (c.chunkIndex <= index) current = { title: c.title, number: i + 1 };
    });
    return current;
  }, [chapters, index]);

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
    // Branch on React's own isPlaying, not player.isPlaying -- the two can
    // desync (e.g. a playback error flips the player's internal flag off
    // on its own), and the button has to agree with what it's showing the
    // user, not with a second, independent source of truth.
    if (isPlaying) {
      player.pause();
      setIsPlaying(false);
    } else {
      setPlaybackError(null);
      if (book.status === "to-listen") setStatus(bookId, "listening");
      player.play();
      setIsPlaying(true);
    }
  }

  function skip(delta: number) {
    const player = playerRef.current;
    if (!player) return;
    seekTo(player.currentIndex + delta);
  }

  function seekTo(chunkIndex: number) {
    const player = playerRef.current;
    if (!player) return;
    player.seek(chunkIndex);
    // A paused seek never speaks (speakOne only runs once play() has been
    // called), so it never fires the onChunkStart event the displayed
    // index/caption/chapter normally update from -- update them directly
    // here too, or seeking while paused would silently do nothing visible.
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
          {playbackError && (
            <div className="banner warning">
              playback failed ({playbackError}) -- try again, or a different speed.
            </div>
          )}
          <div className="audiobook-progress-track">
            <div className="audiobook-progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <div className="audiobook-progress-label">
            <span>
              {currentChapter
                ? `${currentChapter.title.toLowerCase()} \u00b7 chapter ${currentChapter.number} of ${chapters.length}`
                : "now playing"}
            </span>
            <span>{pct}%</span>
          </div>
          {chapters.length > 0 && (
            <button className="text-btn audiobook-chapters-btn" onClick={() => setChaptersOpen(true)}>
              chapters
            </button>
          )}

          <p className="audiobook-caption">{currentText}</p>

          <div className="audiobook-transport">
            <button className="icon-btn subtle" onClick={() => skip(-1)} aria-label="Back a bit">
              ‹
            </button>
            <button className="primary-btn audiobook-play-btn" onClick={togglePlay}>
              {isPlaying ? <PauseIcon /> : <PlayIcon />}
            </button>
            <button className="icon-btn subtle" onClick={() => skip(1)} aria-label="Ahead a bit">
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

          {chaptersOpen && (
            <ChaptersSheet
              chapters={chapters}
              currentChunkIndex={index}
              onSelect={(chunkIndex) => {
                seekTo(chunkIndex);
                setChaptersOpen(false);
              }}
              onClose={() => setChaptersOpen(false)}
            />
          )}
        </>
      )}
    </div>
  );
}
