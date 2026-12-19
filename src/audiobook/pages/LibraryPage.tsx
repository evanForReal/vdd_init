import { useRef, useState } from "react";
import { useAudiobooks } from "../context/AudiobookContext";
import { BookIcon, CheckIcon, PlusIcon } from "../components/Icons";
import type { Audiobook } from "../types";

const STATUS_LABEL: Record<Audiobook["status"], string> = {
  "to-listen": "to listen",
  listening: "listening",
  done: "done",
};

// Currently-listening first (what you'd tap back into), then unstarted,
// then done last -- a finished book shouldn't crowd out what's active.
const STATUS_ORDER: Record<Audiobook["status"], number> = {
  listening: 0,
  "to-listen": 1,
  done: 2,
};

export function LibraryPage({ onOpenBook }: { onOpenBook: (id: string) => void }) {
  const { books, addBookFromFile, setStatus } = useAudiobooks();
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const sorted = [...books].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.addedAt - a.addedAt);

  async function handleFile(file: File) {
    setImportError(null);
    setImporting(true);
    try {
      const book = await addBookFromFile(file);
      onOpenBook(book.id);
    } catch {
      setImportError("couldn't read that pdf -- try a different file.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="page">
      <header className="program-header">
        <h1>audiobooks</h1>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void handleFile(file);
        }}
      />
      <button
        className="add-exercise-btn"
        onClick={() => fileInputRef.current?.click()}
        disabled={importing}
      >
        <PlusIcon className="audiobook-inline-icon" /> {importing ? "reading pdf..." : "add audiobook"}
      </button>
      {importError && <p className="audiobook-import-error">{importError}</p>}

      {sorted.length === 0 ? (
        <div className="empty-state">
          <BookIcon className="audiobook-empty-icon" />
          <h2>your library is empty</h2>
          <p>add a pdf to turn it into something you can listen to.</p>
        </div>
      ) : (
        <div className="exercise-list">
          {sorted.map((book) => (
            <div className="audiobook-card" key={book.id}>
              <button className="audiobook-card-main" onClick={() => onOpenBook(book.id)}>
                <span className="audiobook-card-title">{book.title}</span>
                <span className="audiobook-card-meta">
                  {book.author ? `${book.author} \u00b7 ` : ""}
                  {STATUS_LABEL[book.status]}
                  {book.totalChunks > 0 && ` \u00b7 ${Math.round((book.currentChunkIndex / book.totalChunks) * 100)}%`}
                </span>
              </button>
              <button
                className={`icon-btn audiobook-done-toggle ${book.status === "done" ? "active" : ""}`}
                onClick={() => setStatus(book.id, book.status === "done" ? "to-listen" : "done")}
                aria-label={book.status === "done" ? "mark not done" : "mark done"}
              >
                <CheckIcon />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
