// A book's narration-ready text, split into speakable pieces (a paragraph
// or a small group of sentences). Chunking exists for two reasons: (1)
// SpeechSynthesisUtterance has known truncation/reliability bugs on very
// long strings in some browsers, and (2) a chunk index is the unit resume/
// progress is tracked against -- "page 143 of an audio file" doesn't exist
// here, "chunk 42 of 180" does. Chunks are an internal bookkeeping detail,
// never shown to the listener directly -- see Chapter below for what
// actually surfaces in the UI.
export interface AudiobookChunk {
  text: string;
}

// A best-effort chapter heading, detected from the PDF's own table of
// contents (src/audiobook/textProcessing.ts) and resolved to the chunk it
// actually starts at. Purely a navigation aid layered on top of
// continuous chunk-stream playback -- playing never stops at a chapter
// boundary, it's just where the "jump to..." menu can take you, and what
// the reader displays in place of a raw chunk count.
export interface Chapter {
  title: string;
  chunkIndex: number;
}

export type AudiobookStatus = "to-listen" | "listening" | "done";

// The default rate ("for now") is a straight SpeechSynthesisUtterance.rate
// multiplier -- naive, uniform speedup. The deliberately deferred next step
// (tracked in docs/audiobook/issues.md) is a syllable-preserving algorithm
// that cuts silence/pauses instead of just raising pitch-neutral rate, so
// higher speeds stay intelligible. Nothing below should assume rate is
// anything more sophisticated than that for now.
export type PlaybackRate = 1 | 1.5 | 2 | 3;

export interface Audiobook {
  id: string;
  title: string;
  author?: string;
  addedAt: number;
  status: AudiobookStatus;
  totalChunks: number;
  /** Resume point -- the next chunk to speak when playback resumes. */
  currentChunkIndex: number;
  rate: PlaybackRate;
  chapters: Chapter[];
  /** `SpeechSynthesisVoice.voiceURI` of the last voice used, if any was
   *  explicitly chosen -- voices are enumerated live from the browser, not
   *  stored as a catalog, since the available set varies by device/OS. */
  voiceURI?: string;
  /** Per-chunk pre-rendered narration audio filenames (relative to
   *  `audiobooks/<id>/audio/` under the site's base URL), one entry per
   *  chunk, `null` where that chunk hasn't been rendered -- see
   *  voice-training/synthesize.py, which is what actually produces these.
   *  Only ever set on repo-seeded books (see AudiobookContext's
   *  seedFromRepoLibrary): pre-rendering needs the voice-training pipeline's
   *  Python/GPU stack, which doesn't run in-browser, so a book added live
   *  from a phone's file picker never has this and always uses live
   *  speechSynthesis (tts.ts) instead. Treated as present only when every
   *  entry is non-null -- ReaderPage falls back to live synthesis entirely
   *  for a book whose pre-rendering is incomplete, rather than switching
   *  players mid-book. */
  audioChunkFiles?: (string | null)[];
}

export interface AudiobookLibraryState {
  books: Audiobook[];
}
