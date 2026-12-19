import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Audiobook, AudiobookChunk, AudiobookLibraryState, AudiobookStatus, PlaybackRate } from "../types";
import { deleteChunks, emptyBookMeta, loadChunks, loadLibraryState, saveChunks, saveLibraryState } from "../storage";
import { extractBookFromPdf } from "../textExtract";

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

  async function addBookFromFile(file: File): Promise<Audiobook> {
    const extracted = await extractBookFromPdf(file);
    const id = uid();
    await saveChunks(id, extracted.chunks);
    const book = emptyBookMeta(id, extracted.title, extracted.author, extracted.chunks.length);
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
