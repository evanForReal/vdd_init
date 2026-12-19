// A book's narration-ready text, split into short, speakable pieces (a
// sentence or a small group of them). Chunking exists for two reasons: (1)
// SpeechSynthesisUtterance has known truncation/reliability bugs on long
// strings in some browsers, and (2) a chunk index is the unit resume/
// progress is tracked against -- "page 143 of an audio file" doesn't exist
// here, "chunk 212 of 480" does.
export interface AudiobookChunk {
  text: string;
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
  /** `SpeechSynthesisVoice.voiceURI` of the last voice used, if any was
   *  explicitly chosen -- voices are enumerated live from the browser, not
   *  stored as a catalog, since the available set varies by device/OS. */
  voiceURI?: string;
}

export interface AudiobookLibraryState {
  books: Audiobook[];
}
