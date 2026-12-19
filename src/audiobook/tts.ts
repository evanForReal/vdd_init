// A chunk-at-a-time player over window.speechSynthesis -- the same API
// src/betterd/speech.ts already uses for one-off utterances, generalized
// here into a lookahead queue with resume/rate/pause support.
//
// Pause is implemented as "cancel the current utterance, remember its
// index" rather than the browser's own speechSynthesis.pause()/resume() --
// that pair is well known to be unreliable across browsers (Chrome in
// particular has long-standing bugs getting stuck paused). Resuming
// re-speaks the current chunk from its start, a small, predictable cost.
//
// Gapless playback: rather than wait for each utterance's onend event,
// then run JS, then call speak() for the next one (a callback round-trip
// per chunk that's an audible gap waiting to happen), several utterances
// ahead are queued with speechSynthesis.speak() up front -- the Web Speech
// spec guarantees utterances play in call order, so the browser's own
// queue chains them with whatever gap it can manage, not whatever gap a
// JS event round-trip adds on top.
export interface PlayerCallbacks {
  onChunkStart?: (index: number) => void;
  onFinished?: () => void;
  onError?: () => void;
}

export function speechSynthesisSupported(): boolean {
  return "speechSynthesis" in window;
}

// getVoices() is synchronously empty until the browser has actually loaded
// its voice list, which fires the 'voiceschanged' event once -- a direct
// call right after the page loads (exactly when a reader is most likely to
// hit "play" first) can easily race that and come back empty.
function getVoicesAsync(): Promise<SpeechSynthesisVoice[]> {
  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) return Promise.resolve(existing);
  return new Promise((resolve) => {
    const onChange = () => {
      window.speechSynthesis.removeEventListener("voiceschanged", onChange);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener("voiceschanged", onChange);
    // Some browsers never fire the event if there's only ever been one
    // (synchronously available) voice list revision -- don't hang forever.
    setTimeout(() => {
      window.speechSynthesis.removeEventListener("voiceschanged", onChange);
      resolve(window.speechSynthesis.getVoices());
    }, 1000);
  });
}

// Scores candidate voices so the player can pick a sensible one without
// knowing what's actually installed on a given device: must be English
// (narration text here is always English -- see AudiobookChunk's doc
// comment on why there's no per-book language yet), strongly prefer a
// local/on-device voice over a network one (a network voice adds real
// per-utterance latency, directly undermining gapless playback), mildly
// prefer a name that advertises itself as higher quality.
function scoreVoice(voice: SpeechSynthesisVoice): number {
  if (!voice.lang?.toLowerCase().startsWith("en")) return -1;
  let score = 0;
  if (voice.lang.toLowerCase() === "en-us") score += 10;
  if (voice.localService) score += 20;
  if (/enhanced|premium|neural|natural/i.test(voice.name)) score += 5;
  if (voice.default) score += 1;
  return score;
}

async function pickEnglishVoice(): Promise<SpeechSynthesisVoice | undefined> {
  const voices = await getVoicesAsync();
  const candidates = voices.map((v) => ({ v, score: scoreVoice(v) })).filter((c) => c.score >= 0);
  if (candidates.length === 0) return undefined;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].v;
}

// How many chunks beyond the one currently speaking stay queued with the
// browser at once. Large enough that the queue never runs dry between a
// chunk starting and its onstart handler topping it back up; small enough
// that changing speed/seeking (which cancels the whole queue) never has to
// discard more than a few seconds of lookahead.
const LOOKAHEAD = 4;

export class ChunkPlayer {
  private chunks: string[];
  private index: number;
  private queuedUpTo: number;
  private rate: number;
  private voice: SpeechSynthesisVoice | undefined;
  private callbacks: PlayerCallbacks;
  private playing = false;

  constructor(chunks: string[], startIndex: number, rate: number, callbacks: PlayerCallbacks) {
    this.chunks = chunks;
    this.index = Math.min(Math.max(startIndex, 0), Math.max(chunks.length - 1, 0));
    this.queuedUpTo = this.index - 1;
    this.rate = rate;
    this.callbacks = callbacks;
    // Fire-and-forget: `lang` alone (set unconditionally in speakOne, no
    // lookup needed) is what actually fixes narration being read in the
    // wrong voice/accent, so playback must never block on this resolving --
    // voice list enumeration can take up to ~1s (see getVoicesAsync). Any
    // utterance already queued before this resolves just plays with the
    // browser's own default English voice; everything queued after it
    // picks up the preferred one automatically (speakOne reads
    // `this.voice` fresh each call).
    pickEnglishVoice().then((v) => {
      this.voice = v;
    });
  }

  private speakOne(i: number): void {
    const utter = new SpeechSynthesisUtterance(this.chunks[i]);
    utter.lang = "en-US";
    if (this.voice) utter.voice = this.voice;
    utter.rate = this.rate;
    utter.onstart = () => {
      if (!this.playing) return;
      this.index = i;
      this.callbacks.onChunkStart?.(i);
      this.queueUpcoming();
    };
    utter.onend = () => {
      if (this.playing && i === this.chunks.length - 1) {
        this.playing = false;
        this.callbacks.onFinished?.();
      }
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

  private queueUpcoming(): void {
    while (this.playing && this.queuedUpTo < this.chunks.length - 1 && this.queuedUpTo < this.index + LOOKAHEAD) {
      this.queuedUpTo++;
      this.speakOne(this.queuedUpTo);
    }
  }

  play(): void {
    if (this.playing || this.index >= this.chunks.length) return;
    this.playing = true;
    window.speechSynthesis.cancel();
    this.queuedUpTo = this.index - 1;
    this.queueUpcoming();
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
