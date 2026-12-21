// Plays a book's pre-rendered narration audio (voice-training/synthesize.py's
// output -- real recorded-and-cloned-voice audio files, not live
// speechSynthesis) via a single <audio> element, chaining chunks together
// the same strictly-sequential way ChunkPlayer (tts.ts) does: play the
// current file, wait for its own "ended" event, only then set .src to the
// next one. That pattern was hard-won there (see tts.ts's own comment on
// why it isn't a lookahead queue) -- real <audio> elements don't have the
// iOS Safari speechSynthesis hazard that motivated it, but there's no
// reason to introduce a new, untested queueing scheme here instead of the
// one already proven to behave predictably.
import type { AudiobookPlayer, PlayerCallbacks } from "./tts";

export class PrerenderedAudioPlayer implements AudiobookPlayer {
  private urls: string[];
  private index: number;
  private rate: number;
  private callbacks: PlayerCallbacks;
  private playing = false;
  private audio: HTMLAudioElement;

  constructor(urls: string[], startIndex: number, rate: number, callbacks: PlayerCallbacks) {
    this.urls = urls;
    this.index = Math.min(Math.max(startIndex, 0), Math.max(urls.length - 1, 0));
    this.rate = rate;
    this.callbacks = callbacks;
    this.audio = new Audio();
    // Real recorded speech sped up via playbackRate (with the browser's own
    // pitch correction) stays far more intelligible at 2x/3x than naively
    // speeding up robotic TTS ever could -- see docs/audiobook/issues.md
    // ISSUE-1, which this doesn't resolve for live speechSynthesis books but
    // sidesteps entirely for pre-rendered ones.
    this.audio.preservesPitch = true;
    this.audio.onended = () => {
      if (!this.playing) return;
      if (this.index >= this.urls.length - 1) {
        this.playing = false;
        this.callbacks.onFinished?.();
      } else {
        this.index++;
        this.playCurrent();
      }
    };
    this.audio.onerror = () => {
      if (!this.playing) return;
      this.playing = false;
      this.callbacks.onError?.(this.audio.error?.message ?? "audio playback error");
    };
  }

  private playCurrent(): void {
    this.audio.src = this.urls[this.index];
    this.audio.playbackRate = this.rate;
    this.callbacks.onChunkStart?.(this.index);
    // play() returns a promise that rejects on autoplay-policy blocks --
    // every call here follows a real user gesture (a button tap) or a
    // previous chunk's own "ended" event from a session that already
    // started that way, so this is never actually an autoplay attempt; the
    // catch only guards against a genuinely failed/missing file.
    this.audio.play().catch(() => {
      if (!this.playing) return;
      this.playing = false;
      this.callbacks.onError?.(`couldn't play ${this.urls[this.index]}`);
    });
  }

  play(): void {
    if (this.playing || this.index >= this.urls.length) return;
    this.playing = true;
    this.playCurrent();
  }

  pause(): void {
    this.playing = false;
    this.audio.pause();
  }

  stop(): void {
    this.playing = false;
    this.audio.pause();
  }

  seek(index: number): void {
    // Deliberately matches ChunkPlayer.seek() exactly, including NOT firing
    // onChunkStart on a paused seek: ReaderPage.seekTo() already updates the
    // UI itself from player.currentIndex/isPlaying right after calling this,
    // for both player types, so it doesn't need the callback here too.
    const wasPlaying = this.playing;
    this.stop();
    this.index = Math.min(Math.max(index, 0), Math.max(this.urls.length - 1, 0));
    if (wasPlaying) this.play();
  }

  setRate(rate: number): void {
    this.rate = rate;
    this.audio.playbackRate = rate; // takes effect immediately, no restart needed -- unlike ChunkPlayer's speechSynthesis
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get currentIndex(): number {
    return this.index;
  }
}
