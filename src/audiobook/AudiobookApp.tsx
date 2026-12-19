import { useState } from "react";
import { AudiobookProvider } from "./context/AudiobookContext";
import { LibraryPage } from "./pages/LibraryPage";
import { ReaderPage } from "./pages/ReaderPage";

type View = { kind: "library" } | { kind: "reader"; bookId: string };

export function AudiobookApp({ onBack }: { onBack: () => void }) {
  const [view, setView] = useState<View>({ kind: "library" });

  return (
    <AudiobookProvider>
      <div className="app-shell">
        {view.kind === "library" && (
          <button className="back-btn" onClick={onBack} aria-label="Back to home">
            ‹ Home
          </button>
        )}
        <main className="app-main">
          {view.kind === "library" && (
            <LibraryPage onOpenBook={(bookId) => setView({ kind: "reader", bookId })} />
          )}
          {view.kind === "reader" && (
            <ReaderPage bookId={view.bookId} onBack={() => setView({ kind: "library" })} />
          )}
        </main>
      </div>
    </AudiobookProvider>
  );
}
