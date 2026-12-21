// A chunk-at-a-time player over window.speechSynthesis -- the same API
// src/betterd/speech.ts already uses for one-off utterances, generalized
// here into an auto-advancing queue with resume/rate/pause support.
//
// Pause is implemented as "cancel the current utterance, remember its
// index" rather than the browser's own speechSynthesis.pause()/resume() --
// that pair is well known to be unreliable across browsers (Chrome in
// particular has long-standing bugs getting stuck paused). Resuming
// re-speaks the current chunk from its start, a small, predictable cost.
//
// Not a lookahead queue: an earlier version called speak() for several
// chunks ahead of time, which is a real, confirmed-on-device iOS Safari
// hazard (queuing more than one utterance before the current one finishes
// can make every utterance after the first play silently). Strictly
// sequential -- speak(), wait for that utterance's own onend, only then
// speak() the next one -- is the only pattern verified reliable on iOS.
//
// SpeechSynthesisUtterance's text length itself is a second, independent
// iOS Safari hazard -- see types.ts's own long-standing comment on why
// chunking exists at all ("known truncation/reliability bugs on very long
// strings"). The paragraph-sized chunks this reader displays (searched for
// specifically to stop showing a raw "chunk X of 1000" counter) can run
// well past what's safe to hand to a single utterance on a real device --
// confirmed directly from a real iPhone recording where play/pause kept
// toggling correctly but speech never audibly started and the displayed
// position only ever moved via manual skip taps, never on its own. Each
// *displayed* chunk is therefore spoken as however many short
// SpeechSynthesisUtterances its text splits into (see splitForSpeech) --
// invisible to the UI, which still only ever sees one chunk start and end.
// Implemented by both ChunkPlayer here (live speechSynthesis) and
// PrerenderedAudioPlayer (audioPlayer.ts, real pre-rendered audio files) so
// ReaderPage can hold either behind one reference and not care which book
// it's actually playing.
export interface AudiobookPlayer {
  play(): void;
  pause(): void;
  stop(): void;
  seek(index: number): void;
  setRate(rate: number): void;
  readonly isPlaying: boolean;
  readonly currentIndex: number;
}

export interface PlayerCallbacks {
  onChunkStart?: (index: number) => void;
  onFinished?: () => void;
  /** `error` is the raw SpeechSynthesisErrorEvent.error code (e.g.
   *  "synthesis-failed", "language-unavailable") so a caller can actually
   *  show what went wrong instead of just reverting to a paused-looking
   *  state with no explanation. */
  onError?: (error: string) => void;
}

export function speechSynthesisSupported(): boolean {
  return "speechSynthesis" in window;
}

// Keeps each individual utterance short regardless of how large a
// *displayed* chunk is. Splits on sentence boundaries first (so a sentence
// is never cut mid-word if avoidable), then hard-wraps anything still over
// the limit (a chunk with no punctuation at all, e.g. a run-on heading).
const MAX_UTTERANCE_CHARS = 300;

function splitForSpeech(text: string): string[] {
  const sentences = text.match(/[^.!?]+[.!?]*\s*|[^.!?]+$/g) ?? [text];
  const pieces: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (current && (current + sentence).length > MAX_UTTERANCE_CHARS) {
      pieces.push(current.trim());
      current = "";
    }
    if (sentence.length > MAX_UTTERANCE_CHARS) {
      if (current) {
        pieces.push(current.trim());
        current = "";
      }
      for (let i = 0; i < sentence.length; i += MAX_UTTERANCE_CHARS) {
        pieces.push(sentence.slice(i, i + MAX_UTTERANCE_CHARS).trim());
      }
    } else {
      current += sentence;
    }
  }
  if (current.trim()) pieces.push(current.trim());
  return pieces.filter((p) => p.length > 0);
}

export class ChunkPlayer implements AudiobookPlayer {
  private chunks: string[];
  private index: number;
  private pieces: string[] = [];
  private pieceIndex = 0;
  private rate: number;
  private callbacks: PlayerCallbacks;
  private playing = false;

  constructor(chunks: string[], startIndex: number, rate: number, callbacks: PlayerCallbacks) {
    this.chunks = chunks;
    this.index = Math.min(Math.max(startIndex, 0), Math.max(chunks.length - 1, 0));
    this.rate = rate;
    this.callbacks = callbacks;
  }

  private speakPiece(): void {
    const utter = new SpeechSynthesisUtterance(this.pieces[this.pieceIndex]);
    // `lang` alone is what fixes narration being read in the wrong
    // voice/accent -- no explicit `.voice` assignment. An earlier version
    // picked a specific SpeechSynthesisVoice (preferring ones with
    // "enhanced"/"premium" in the name), which is itself a known iOS
    // hazard: a voice `getVoices()` lists as available isn't necessarily
    // actually downloaded on-device, and assigning one that isn't can make
    // speak() fail with no audible result. Leaving `.voice` unset lets the
    // browser pick its own installed default for the language, which is
    // never in that broken state.
    utter.lang = "en-US";
    utter.rate = this.rate;
    const chunkAtStart = this.index;
    const isFirstPiece = this.pieceIndex === 0;
    utter.onstart = () => {
      if (!this.playing) return;
      if (isFirstPiece) this.callbacks.onChunkStart?.(chunkAtStart);
    };
    utter.onend = () => {
      if (!this.playing) return;
      if (this.pieceIndex < this.pieces.length - 1) {
        this.pieceIndex++;
        this.speakPiece();
      } else if (this.index === this.chunks.length - 1) {
        this.playing = false;
        this.callbacks.onFinished?.();
      } else {
        this.index++;
        this.pieces = splitForSpeech(this.chunks[this.index]);
        this.pieceIndex = 0;
        this.speakPiece();
      }
    };
    utter.onerror = (e) => {
      // "interrupted"/"canceled" are what cancel() itself produces (our own
      // pause/seek/stop) -- not a real failure, so don't report it as one.
      if (e.error === "interrupted" || e.error === "canceled") return;
      this.playing = false;
      this.callbacks.onError?.(e.error);
    };
    window.speechSynthesis.speak(utter);
  }

  play(): void {
    if (this.playing || this.index >= this.chunks.length) return;
    this.playing = true;
    window.speechSynthesis.cancel();
    this.pieces = splitForSpeech(this.chunks[this.index]);
    this.pieceIndex = 0;
    this.speakPiece();
  }

  pause(): void {
    this.playing = false;
    window.speechSynthesis.cancel();
  }

  stop(): void {
    this.playing = false;
    window.speechSynthesis.cancel();
  }

  seek(index: number): void {
    const wasPlaying = this.playing;
    this.stop();
    this.index = Math.min(Math.max(index, 0), Math.max(this.chunks.length - 1, 0));
    if (wasPlaying) this.play();
  }

  setRate(rate: number): void {
    this.rate = rate;
    if (this.playing) this.seek(this.index); // restart the current chunk, now queued at the new rate
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get currentIndex(): number {
    return this.index;
  }
}
