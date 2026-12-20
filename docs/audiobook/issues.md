# issues — audiobookifier (a orb)

Tracked design questions and future directions for the audiobook module, in
the same spirit as `docs/nutrition/issues.md` and `docs/canvas/issues.md`:
things deliberately scoped out of the v1 architecture, recorded here so
they don't just live in chat history and get lost.

---

### Why this isn't `pdf-narrator` or `ebook2audiobook`

Both repos the feature was explicitly modeled on
(`mateogon/pdf-narrator`, `DrewThomasson/ebook2audiobook`) are Python
pipelines around heavy local/GPU TTS models (Kokoro-82M, XTTS, Tortoise,
Bark, ...). This app is zero-backend and static-hosted
(`docs/nutrition/issues.md` and the rest of the codebase both assume
this) — there is nowhere for a Python process to run. v1 instead uses the
browser's own `window.speechSynthesis` (Web Speech API), already
precedented in this codebase by `src/betterd/speech.ts`. That trade gives
up voice cloning, multi-engine choice, and real audio-file export, in
exchange for something that actually runs, for free, on the user's own
phone, with zero infrastructure. The ideas worth keeping from both repos
(chunked narration, per-book resume, review-before-you-commit UX) are
noted below where they were or weren't carried over.

### ISSUE-1 — the syllable-preserving speed algorithm (the actual next step)
**Status:** deliberately deferred, explicitly named as "do this later" by
the person who requested the feature
**Area:** `src/audiobook/tts.ts` (`ChunkPlayer.setRate`)

`SpeechSynthesisUtterance.rate` is a naive, uniform speedup — it raises
rate without touching pitch, but doesn't change where pauses/silence sit,
so very high rates (especially 3x) degrade intelligibility well before
they'd need to. The stated future direction is an algorithm that instead
cuts silence/inter-word gaps to gain speed, keeping syllable duration (and
therefore intelligibility) roughly constant even at high rates. That
needs actual audio-buffer-level processing (Web Audio API, or a
WASM time-stretching library), which only makes sense once there's a real
audio buffer to process — i.e. once narration is rendered to audio rather
than only ever spoken live via `speechSynthesis`. This is the single
biggest reason v1 deliberately stays simple: building the fancy algorithm
before the live-speech architecture even existed would have been
building on sand.

### ISSUE-2 — PDF text-extraction quality is a pile of heuristics, not a real parser
**Status:** shipped, with known, accepted failure modes
**Area:** `src/audiobook/textExtract.ts`

Both reference repos lean on heuristics for PDF specifically (the
ebook2audiobook README is explicit that automatic chapter detection is an
EPUB/MOBI-only feature; PDF gets no special treatment). This module's
heuristics, and their known failure modes, found by actually running the
user's own attached PDF (*What Is Entropy?*, John C. Baez) through it:

- **Running header/footer stripping** (a line repeated as the first/last
  line of >40% of pages is dropped) correctly cleans up page furniture,
  but would also strip a book's title off its own cover page if the title
  is also used as a running header everywhere else — fixed by exempting
  page 1 specifically from stripping, but a book whose header *isn't* set
  until later pages could still lose a legitimate repeated line on a
  later title/section page. Not handled.
- **Title/author guessing** tries PDF metadata first (rejected if it
  looks like a URL — this PDF's embedded `Title` field was literally a
  URL), then the first page's first line, then the filename. On this
  exact PDF, the real title ("What Is Entropy?") is set in a
  distressed/decorative font treatment that doesn't extract as clean
  text, so the guess fell through to the next clean line, "John C.
  Baez" (the author), presented as the title. **Fixed generally, not
  just patched for this case:** the title is a tap-to-rename field in the
  reader (`ReaderPage.tsx`), reusing the existing `.sheet-title-input`
  pattern — a wrong guess is always a one-tap fix, which is a better
  general answer than chasing more fragile title heuristics.
- **Sentence splitting** runs per-page specifically so a short,
  unpunctuated front-matter line (a dedication, a byline) doesn't bleed
  into the next page's unrelated opening sentence. It does NOT prevent
  the later *merge* step (short adjacent sentences are joined up to
  ~220 characters for narration pacing) from re-joining a short
  front-matter line with whatever sentence follows it — seen in practice:
  the dedication, the word "Foreword", and the foreword's first sentence
  all land in chunk 1. Accepted for v1: it's a few seconds of odd pacing
  in the first few chunks of front matter, not a body-text quality
  problem, and chasing page-boundary-aware merging is real added
  complexity for a one-time, non-representative cost.
- **Math/symbol-heavy PDFs can extract garbled or missing characters** —
  a PDF font with no proper ToUnicode mapping (common for academic
  math/symbol fonts) has no general fix short of a font-specific glyph
  table. Unprintable/private-use-area characters are stripped so
  narration text stays clean rather than speaking replacement-character
  garbage, but the underlying math content itself may simply be absent
  or wrong in the narration. True of *What Is Entropy?* specifically,
  which is dense with equations.
- No chapter/section detection or review-before-you-commit step exists
  (both repos' README-documented UX, deliberately not carried over for
  v1 — see ISSUE-3).

None of the above should be "fixed" by piling on more heuristics against
this one PDF; they're recorded so the next real failure report can be
checked against this list first.

### ISSUE-3 — chapter detection and a review-before-convert step
**Status:** chapter detection built; review-before-convert step still
deferred
**Area:** `src/audiobook/textProcessing.ts` (`extractTocTitles`,
`locateChapterStarts`), `scripts/extract-audiobook.mjs`,
`src/audiobook/components/ChaptersSheet.tsx`

Built in response to direct negative feedback ("it should be one flawless
listening experience, possibly with 'chapters' denoting where i am from
the menu"). PDFs have no structural table of contents the way EPUB/MOBI
do, so this harvests chapter titles from the book's own printed TOC page
(regex-matching dot-leader rows like `"Title . . . . 12"`), then searches
forward through the body for each title's real heading occurrence as a
page's own first line, and maps that page to a chunk index through the
chunking pipeline. Two real bugs were found and fixed while building this:

- `pdftotext`'s default (non-`-layout`) mode splits a TOC row's
  dot-leader-aligned page number onto its own output line, so the
  single-line TOC regex never matched at all — fixed by shelling out to
  `pdftotext -layout` instead.
- Even with `-layout`, the dot leaders themselves are *spaced*
  (`". . . . ."`), not consecutive (`"...."`) — the original regex
  (`\.{3,}`) required 3+ consecutive dots and never matched real PDF
  output. Fixed to `(?:\.\s*){3,}` (a dot, optional whitespace, 3+ times).

On the seeded book (*What Is Entropy?*), this resolves 81 of 89 harvested
TOC titles to real chunk positions, surfaced via a "chapters" button in
the reader opening a `ChaptersSheet` (reuses the existing bottom-sheet
component) to jump straight to any chapter. The review-before-convert
step (toggle/edit a detected chapter before committing, as pdf-narrator's
README describes) is still not built — worth adding once a real bad
chapter-boundary guess actually shows up, not speculatively.

### ISSUE-4 — no voice selection UI
**Status:** automatic English-voice scoring built; manual picker still
deferred
**Area:** `src/audiobook/types.ts` (`Audiobook.voiceURI`, unused),
`src/audiobook/tts.ts` (`pickEnglishVoice`, `scoreVoice`)

Originally this chunk player never set `SpeechSynthesisUtterance.lang` at
all, so the browser picked whatever voice it felt like with no language
hint — in practice, an English book got read in a Spanish voice, reported
directly by the user. Fixed two ways: `utter.lang = "en-US"` is now set
unconditionally on every utterance (the actual bug fix — this alone
guarantees an English-language voice is selected), and a `pickEnglishVoice()`
scorer picks the best-available English voice (`en-US` preferred,
`localService` preferred for low latency, name hints like
"enhanced"/"natural" nudged up) to replace whatever default voice the
browser would otherwise have used. Voice selection runs asynchronously
(`speechSynthesis.getVoices()` is empty until a `voiceschanged` event
fires) but is explicitly decoupled from playback start — `play()` never
awaits it — so the ~up-to-1s voice enumeration latency never delays
hands-free playback. `Audiobook.voiceURI` still exists in the data model
but nothing sets or reads it; a manual per-book voice picker is still
unbuilt, worth adding if the automatic pick is ever wrong for a real
voice set.

### ISSUE-5 — iOS Safari `speechSynthesis` reliability: one real bug found and fixed, one still open
**Status:** the silent-playback bug is fixed; screen-lock survival is still
unverified
**Area:** `src/audiobook/tts.ts`

This was originally built and verified only with Playwright/Chromium,
which has its own quirks around `speechSynthesis` (headless environments
often have no real TTS backend at all, so utterance `onstart`/`onend`
timing can't be fully trusted as a stand-in for real-device behavior) —
flagged here as genuinely unverified on iOS. It then actually got tested
on a real iPhone, via a screen recording sent directly: visually, playback
looked completely normal (play button toggled to pause, the caption
advanced through several chunks, the percent ticked forward), but the
recording's own audio track was almost perfectly silent (2 kbps AAC — far
below even normal background noise) for its entire ~19 seconds. That's the
signature of a real, long-documented WebKit bug: calling
`speechSynthesis.speak()` for more than one utterance before the current
one's `onend` fires makes every utterance after the first play back
silently, even though its lifecycle events still fire right on schedule.
The previous version of this player did exactly that on purpose (a
`LOOKAHEAD = 4` pre-queue, written for gapless playback on desktop
Chromium) — which is exactly what broke audio on the one platform this
whole feature is actually for. Fixed by reverting to strict sequential
playback: `speakOne(i)` only ever calls `speak()` for chunk `i`, and
queues chunk `i + 1` from that utterance's own `onend`, never before. The
JS round-trip that adds between chunks is a few milliseconds — not an
audible gap — and it's the only pattern that's actually reliably audible
on iOS.

Still unverified: iOS Safari's other long-documented quirk, that
utterances can stop when the tab backgrounds or the screen locks.
`ChunkPlayer.play()` is always called from a button tap (satisfying the
user-gesture requirement every browser's autoplay policy needs), but
whether playback survives the phone's screen actually locking — the
realistic way someone "listens to an audiobook" hands-free — is still
unconfirmed and needs checking on the user's actual phone, not assumed
from the architecture alone.

**Correction, found while chasing ISSUE-8 below:** the lookahead-queue
removal above was a real fix for a real hazard, but it turned out NOT to
be why playback was actually failing — a second recording, sent after
this fix shipped, showed the exact same "nothing ever really plays"
symptom. The actual root cause was ISSUE-8: a React context bug that tore
down and rebuilt the player on every chunk transition, independent of
iOS, lookahead queueing, or anything about `speechSynthesis` itself. Left
here rather than deleted because the lookahead-queue hazard is real and
the fix for it is still correct and still in place — it just wasn't the
whole story, and claiming otherwise at the time was a mistake worth
being honest about.

### ISSUE-8 — the actual reason playback never sustained past the first chunk
**Status:** fixed
**Area:** `src/audiobook/context/AudiobookContext.tsx`,
`src/audiobook/pages/ReaderPage.tsx`

The real bug behind two straight rounds of "it still doesn't play any
sound" reports, found by instrumenting a fake `speechSynthesis.speak()` in
Playwright and watching exactly when `cancel()` got called: `onChunkStart`
fires `setCurrentChunkIndex(bookId, i)` on *every* chunk transition (the
first one included). That calls `AudiobookProvider`'s `setState`, which
re-renders the provider. `getChunks` (and the whole context `value`
object) was a plain function/object literal recreated fresh on every
render — never memoized — so every single chunk transition handed
`ReaderPage` a "new" `getChunks` reference. `ReaderPage`'s chunk-loading
effect depends on `[bookId, getChunks]`, so a new `getChunks` identity
re-ran it, calling `setChunks` with a brand-new (if content-identical)
array reference, which in turn re-ran the player-creation effect
(`[chunks, bookId]`) — tearing down the in-flight `ChunkPlayer` and
building a fresh one, canceling whatever utterance was mid-flight, every
time. This has nothing to do with iOS specifically: reproduced directly
in headless Chromium by logging every `cancel()` call's stack trace,
which pointed straight at the chunk-loading effect's cleanup running
right after `ChunkPlayer.play()`.

This also explains "i cannot return it to a paused state after playing a
passage" — `playerRef.current` was being silently replaced out from under
the pause button, so by the time anyone tapped pause they were likely
acting on a different player instance than the one actually (trying to)
speak.

Fixed by wrapping every mutator in `AudiobookProvider` in `useCallback`
(all of them already used `setState`'s updater-function form, so none
actually needed to close over `state`) and the context `value` itself in
`useMemo`. Verified directly: an instrumented Playwright run played 370+
sequential utterances over 7.5 seconds without a single unwanted
`cancel()`, advancing cleanly from the book's start to chapter 31 of 81
(43%); a separate pause/resume test confirmed tapping pause actually stops
new utterances from starting (previously indistinguishable from "stuck"),
and tapping play again correctly resumes.

Also fixed while here, a second, independent bug in `ReaderPage.togglePlay`:
it branched on `player.isPlaying` (the `ChunkPlayer`'s own internal flag)
rather than React's own `isPlaying` state to decide whether to pause or
play. Those two can legitimately disagree (an error can flip the player's
internal flag off on its own, for instance), and the button has to agree
with what it's currently showing the user, not with a second, independent
source of truth. Now branches on React's `isPlaying` only.

Also added: `onError` now passes through the real
`SpeechSynthesisErrorEvent.error` code, surfaced as a visible banner in
the reader ("playback failed (...)") instead of silently reverting the
play button with no explanation — if something does go wrong on a real
device from here on, it should be visible, not silent.

Also hedged while here (not confirmed as a cause, but a real, independently
documented iOS Safari hazard `types.ts` already flagged years before any
of this — "SpeechSynthesisUtterance has known truncation/reliability bugs
on very long strings"): each *displayed* chunk (now 1400-2600 chars, up
from the original 220-420, specifically to stop showing a raw "chunk X of
1000" counter) is spoken as however many ≤300-character
`SpeechSynthesisUtterance`s its text splits into internally
(`splitForSpeech`, sentence-aware, falls back to a hard wrap for
punctuation-free text) — invisible to the UI, which still only ever sees
one chunk start and end. The explicit voice-scoring/selection logic
(`pickEnglishVoice`/`scoreVoice`, preferring voices with
"enhanced"/"premium" in the name) was also removed in the same pass: that
preference is itself a known way to end up with a voice `getVoices()`
lists as available but that isn't actually downloaded on-device, which can
make `speak()` produce nothing. `utter.lang = "en-US"` alone -- which is
what actually fixed the wrong-language bug -- is simpler and has no
equivalent failure mode: the browser picks its own installed default for
the language, never a specific voice object that might not work.

### ISSUE-6 — the repo-stored seed library, and its one-way boundary
**Status:** built
**Area:** `scripts/extract-audiobook.mjs`, `public/audiobooks/` (`index.json`
+ one `<id>.json` per book), `src/audiobook/context/AudiobookContext.tsx`
(`seedFromRepoLibrary`), `src/audiobook/textProcessing.ts`

Books added via the live in-app converter stay purely local to the device
that added them (by design, for a zero-backend app) -- which meant there
was no way to get a book onto a second device, or for a book to be added
on the user's behalf by someone else working in the repo, without
re-running the whole PDF-picker flow by hand on every device. Requested
directly: "the library of audiobooks stored in an appropriate data file
on the github repo, which i should be able to access and download from
my phone."

**What this is:** `npm run extract-audiobook -- <path-to-pdf> [--id] [--title] [--author]`
is a manual, run-once-per-book dev tool (not wired into `npm run build` --
deliberately not an automatic, every-deploy dependency on an external
system binary) that shells out to `pdftotext` (poppler-utils) to get
"pages of lines," then runs the *exact same* cleanup/chunking heuristics
the live browser converter uses (`textProcessing.ts`, shared by both --
extracted from the original browser-only `textExtract.ts` specifically so
the two paths can't quietly drift apart). It writes
`public/audiobooks/<id>.json` (full chunked text) and updates
`public/audiobooks/index.json` (a lightweight manifest: id/title/author/
chunk count). These are plain static assets, shipped with every deploy
like any other file in `public/`.

On load, `AudiobookContext` fetches that manifest and imports (once, by
id -- never overwriting a book already present locally) any book not yet
on the current device: metadata into the usual localStorage list, chunk
text into IndexedDB, exactly as if it had been added locally. This is
what makes "access and download from my phone" true for an already-seeded
book: open the app on any device and it's just there.

**The boundary that's NOT crossed, stated plainly:** this is a one-way,
build-time pipeline -- repo → every device -- not a sync layer. A book
added live from a phone's file picker is NOT written back to the repo;
doing that would mean embedding a GitHub-write credential in this app's
public client-side JavaScript, which anyone visiting the deployed site
could read out and use to push to the repo. That's a real security hole,
not a missing feature to build later. Getting a new book into the
repo-seeded set requires someone (the user, or an agent working in this
repo on their behalf) to actually run the extraction script and commit
the result -- the same way any other content gets added to this codebase.

**Public-repo copyright consideration, stated plainly, not resolved by
this script:** this repository is public. Whatever `extract-audiobook.mjs`
writes to `public/audiobooks/` is a full, plain-text, publicly
downloadable copy of that PDF's content -- readable by anyone, not just
the user. The script's own header comment says this; it cannot and does
not check whether a given PDF is actually safe to redistribute this way.
The first book seeded (`what-is-entropy-baez.json`, John C. Baez's *What
Is Entropy?*) checked out specifically because its own PDF metadata
pointed at the author's UCR faculty page -- it's his own freely-shared
booklet. That same judgment call has to be made by hand for every future
book before running the script on it; a purchased novel or a textbook
under normal copyright should not go through this path.

### ISSUE-7 — v1 chunking produced a 1,127-chunk "slideshow," not a listening experience
**Status:** fixed
**Area:** `src/audiobook/textProcessing.ts` (`TARGET_CHUNK_CHARS`,
`MAX_CHUNK_CHARS`), `src/audiobook/tts.ts` (`ChunkPlayer`),
`src/audiobook/pages/ReaderPage.tsx`

Direct negative feedback: "that was poorly done. you chunked it into 1000
stanzas that i must click through individually. horrible. it should be
one flawless listening experience... there should be completely hands
free listening while playing." Two compounding causes, both fixed:

- **Chunks were sentence-sized** (220/420-char targets), producing 1,127
  chunks for one 129-page book, displayed with a literal "chunk X of
  1127" counter — this read as a slideshow to click through even though
  auto-advance technically existed. Fixed by raising the chunk-size
  targets to 1400/2600 chars (paragraph-sized), cutting the same book to
  146 chunks, and removing the raw chunk-count display from the reader
  entirely in favor of a chapter-name + percent-complete label.
- **Continuous multi-chunk auto-advance had never actually been verified
  end-to-end** — prior testing only checked manual skip/speed/status
  controls, never pressed play and confirmed unattended playback advanced
  through several chunks in sequence. `ChunkPlayer` was rewritten to
  pre-queue `LOOKAHEAD = 4` utterances via back-to-back
  `speechSynthesis.speak()` calls (refilling the lookahead window from
  each utterance's own `onstart`), rather than chaining one utterance at
  a time off `onend` — this is what makes playback actually gapless, not
  just nominally auto-advancing. Verified via corrected Playwright
  instrumentation (the first instrumented test had its own bug: a fake
  `speechSynthesis.speak`/`cancel` override that didn't honor
  cancellation, making a React-effect-recreated player's stale queued
  utterances interleave with the new player's and look jumbled — fixing
  the test harness confirmed utterances queue in exact sequential order
  with no gaps or reordering).

### What's deliberately NOT a limitation, just how it works
- **Pause restarts the current chunk from its beginning**, rather than
  resuming mid-sentence — a deliberate choice over fighting
  `speechSynthesis.pause()`/`resume()`'s well-documented cross-browser
  bugs (see `tts.ts`'s own comment). Chunks are short (roughly one
  sentence), so this is a small, predictable cost, not a workaround for a
  deeper problem.
- **Adding a book only happens from the device it's added on** — PDF
  extraction is entirely client-side (by design, for zero-backend), so
  there's no way for this session, or any other device, to add a book to
  someone else's browser storage remotely. The person adds a PDF from
  their own phone, in their own copy of the app.
