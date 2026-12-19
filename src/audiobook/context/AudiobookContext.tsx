import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Audiobook, AudiobookChunk, AudiobookLibraryState, AudiobookStatus, Chapter, PlaybackRate } from "../types";
import { deleteChunks, emptyBookMeta, loadChunks, loadLibraryState, saveChunks, saveLibraryState } from "../storage";
import { extractBookFromPdf } from "../textExtract";

interface RepoIndexEntry {
  id: string;
  title: string;
  author?: string;
  totalChunks: number;
}

interface RepoBookFile {
  id: string;
  title: string;
  author?: string;
  chunks: AudiobookChunk[];
  chapters?: Chapter[];
}

// Books seeded into the repo (via `npm run extract-audiobook`, see
// docs/audiobook/issues.md) are static assets under public/audiobooks/ --
// this is how they reach a device that never ran the live converter on
// this particular PDF. It's a one-way, one-time import per book id: once
// a book is present locally (by id), it's never re-fetched or
// overwritten, so a device's own progress/status on it is never clobbered
// by the repo copy on a later visit. Failures (offline, dev server with
// no seeded books yet) are silent -- this is a nice-to-have on top of the
// purely local add-from-file flow, never a requirement for the app to work.
async function seedFromRepoLibrary(
  existingIds: Set<string>
): Promise<{ meta: Audiobook; chunks: AudiobookChunk[] }[]> {
  try {
    const indexRes = await fetch(`${import.meta.env.BASE_URL}audiobooks/index.json`);
    if (!indexRes.ok) return [];
    const index = (await indexRes.json()) as RepoIndexEntry[];
    const toImport = index.filter((entry) => !existingIds.has(entry.id));
    if (toImport.length === 0) return [];

    const results = await Promise.all(
      toImport.map(async (entry) => {
        const res = await fetch(`${import.meta.env.BASE_URL}audiobooks/${entry.id}.json`);
        if (!res.ok) return null;
        const book = (await res.json()) as RepoBookFile;
        const meta = emptyBookMeta(book.id, book.title, book.author, book.chunks.length, book.chapters ?? []);
        return { meta, chunks: book.chunks };
      })
    );
    return results.filter((r): r is { meta: Audiobook; chunks: AudiobookChunk[] } => r !== null);
  } catch {
    return [];
  }
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

interface AudiobookContextValue {
  books: Audiobook[];
  /** Extracts the PDF client-side and adds it to the library. Can take a
   *  few seconds for a long book -- the caller is responsible for showing
   *  progress UI while this resolves. */
  addBookFromFile: (file: File) => Promise<Audiobook>;
  removeBook: (id: string) => Promise<void>;
  setStatus: (id: string, status: AudiobookStatus) => void;
  setCurrentChunkIndex: (id: string, index: number) => void;
  setRate: (id: string, rate: PlaybackRate) => void;
  renameBook: (id: string, title: string) => void;
  getChunks: (id: string) => Promise<AudiobookChunk[] | undefined>;
}

const AudiobookContext = createContext<AudiobookContextValue | null>(null);

export function AudiobookProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AudiobookLibraryState>(() => loadLibraryState());

  useEffect(() => {
    saveLibraryState(state);
  }, [state]);

  // Runs once per mount (not keyed on state, deliberately -- it only ever
  // ADDS books this device doesn't already have, so re-running it against
  // a later state would just no-op on everything it already imported).
  useEffect(() => {
    let cancelled = false;
    seedFromRepoLibrary(new Set(state.books.map((b) => b.id))).then(async (imported) => {
      if (cancelled || imported.length === 0) return;
      await Promise.all(imported.map(({ meta, chunks }) => saveChunks(meta.id, chunks)));
      if (cancelled) return;
      setState((s) => ({ ...s, books: [...s.books, ...imported.map((i) => i.meta)] }));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function addBookFromFile(file: File): Promise<Audiobook> {
    const extracted = await extractBookFromPdf(file);
    const id = uid();
    await saveChunks(id, extracted.chunks);
    const book = emptyBookMeta(id, extracted.title, extracted.author, extracted.chunks.length, extracted.chapters);
    setState((s) => ({ ...s, books: [...s.books, book] }));
    return book;
  }

  async function removeBook(id: string): Promise<void> {
    await deleteChunks(id);
    setState((s) => ({ ...s, books: s.books.filter((b) => b.id !== id) }));
  }

  function updateBook(id: string, patch: Partial<Audiobook>) {
    setState((s) => ({
      ...s,
      books: s.books.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    }));
  }

  function setStatus(id: string, status: AudiobookStatus) {
    updateBook(id, { status });
  }

  function setCurrentChunkIndex(id: string, index: number) {
    updateBook(id, { currentChunkIndex: index });
  }

  function setRate(id: string, rate: PlaybackRate) {
    updateBook(id, { rate });
  }

  function renameBook(id: string, title: string) {
    const trimmed = title.trim();
    if (trimmed) updateBook(id, { title: trimmed });
  }

  function getChunks(id: string): Promise<AudiobookChunk[] | undefined> {
    return loadChunks(id);
  }

  const value: AudiobookContextValue = {
    books: state.books,
    addBookFromFile,
    removeBook,
    setStatus,
    setCurrentChunkIndex,
    setRate,
    renameBook,
    getChunks,
  };

  return <AudiobookContext.Provider value={value}>{children}</AudiobookContext.Provider>;
}

export function useAudiobooks(): AudiobookContextValue {
  const ctx = useContext(AudiobookContext);
  if (!ctx) throw new Error("useAudiobooks must be used within AudiobookProvider");
  return ctx;
}
