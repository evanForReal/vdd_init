import type { Audiobook, AudiobookChunk, AudiobookLibraryState, Chapter } from "./types";

const STORAGE_KEY = "lift-log-audiobooks-v1";

const DEFAULT_STATE: AudiobookLibraryState = { books: [] };

export function loadLibraryState(): AudiobookLibraryState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<AudiobookLibraryState>;
    return { books: parsed.books ?? [] };
  } catch {
    return DEFAULT_STATE;
  }
}

export function saveLibraryState(state: AudiobookLibraryState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// ---------- Chunk text storage (IndexedDB) ----------
// A book's narration text lives here, not in the localStorage blob above --
// the same split the nutrition module uses for photo blobs: the small,
// frequently-written metadata list stays cheap to re-serialize, while the
// (potentially large -- a 300-page book is thousands of chunks) text payload
// is only ever read when a book is actually opened to play.

const DB_NAME = "lift-log-audiobooks";
const STORE_NAME = "chunks";

let dbPromise: Promise<IDBDatabase> | null = null;

function openChunksDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

export async function saveChunks(bookId: string, chunks: AudiobookChunk[]): Promise<void> {
  const db = await openChunksDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(chunks, bookId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadChunks(bookId: string): Promise<AudiobookChunk[] | undefined> {
  const db = await openChunksDb();
  return new Promise<AudiobookChunk[] | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(bookId);
    req.onsuccess = () => resolve(req.result as AudiobookChunk[] | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteChunks(bookId: string): Promise<void> {
  const db = await openChunksDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(bookId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function emptyBookMeta(
  id: string,
  title: string,
  author: string | undefined,
  totalChunks: number,
  chapters: Chapter[] = [],
  audioChunkFiles?: (string | null)[]
): Audiobook {
  return {
    id,
    title,
    author,
    addedAt: Date.now(),
    status: "to-listen",
    totalChunks,
    currentChunkIndex: 0,
    rate: 1,
    chapters,
    audioChunkFiles,
  };
}
