// A chunk-at-a-time player over window.speechSynthesis -- the same API
// src/betterd/speech.ts already uses for one-off utterances, generalized
// here into a queue with resume/rate/pause support.
//
// Pause is implemented as "cancel the current utterance, remember its
// index" rather than the browser's own speechSynthesis.pause()/resume() --
// that pair is well known to be unreliable across browsers (Chrome in
// particular has long-standing bugs getting stuck paused). Chunks are
// short (roughly one sentence), so resuming by re-speaking the current
// chunk from its start is a small, predictable cost rather than a flaky
// one, and it's exactly the same granularity "remember where I am" is
// already tracked at.
export interface PlayerCallbacks {
  onChunkStart?: (index: number) => void;
  onFinished?: () => void;
  onError?: () => void;
}

export function speechSynthesisSupported(): boolean {
  return "speechSynthesis" in window;
}

export class ChunkPlayer {
  private chunks: string[];
  private index: number;
  private rate: number;
  private callbacks: PlayerCallbacks;
  private playing = false;

  constructor(chunks: string[], startIndex: number, rate: number, callbacks: PlayerCallbacks) {
    this.chunks = chunks;
    this.index = Math.min(Math.max(startIndex, 0), Math.max(chunks.length - 1, 0));
    this.rate = rate;
    this.callbacks = callbacks;
  }

  private speakCurrent(): void {
    if (this.index >= this.chunks.length) {
      this.playing = false;
      this.callbacks.onFinished?.();
      return;
    }
    const utter = new SpeechSynthesisUtterance(this.chunks[this.index]);
    utter.rate = this.rate;
    utter.onstart = () => this.callbacks.onChunkStart?.(this.index);
    utter.onend = () => {
      if (!this.playing) return; // a pause()/stop() already cancelled this logical playback
      this.index++;
      this.speakCurrent();
    };
    utter.onerror = (e) => {
      // "interrupted"/"canceled" are what cancel() itself produces (our own
      // pause/seek/stop) -- not a real failure, so don't report it as one.
      if (e.error === "interrupted" || e.error === "canceled") return;
      this.playing = false;
      this.callbacks.onError?.();
    };
    window.speechSynthesis.speak(utter);
  }

  play(): void {
    if (this.playing) return;
    this.playing = true;
    window.speechSynthesis.cancel();
    this.speakCurrent();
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
    if (this.playing) this.seek(this.index); // restart the current chunk at the new rate
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get currentIndex(): number {
    return this.index;
  }
}
