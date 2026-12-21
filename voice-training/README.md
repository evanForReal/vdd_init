# voice-training — a personal narrator voice for the audiobookifier

Fine-tunes [Coqui XTTS-v2](https://github.com/coqui-ai/TTS) on the owner's own
voice (recorded, consented-to, their own) to produce a pre-rendered narration
voice for the audiobook module (`src/audiobook/`), replacing the browser's
robotic `speechSynthesis` for books that have been through this pipeline.

**This is intentionally not part of the Vite/React app build.** It's a
separate Python project: training needs a GPU and network access this
project's own dev sandbox doesn't have (no route to huggingface.co), so it's
designed to be cloned onto a rented GPU instance, run there, and have only
its *output* — rendered audio files per book, never the model itself — flow
back into the app.

## Why a specific real person isn't being cloned here

This fine-tunes the *owner's own voice*, recorded by themselves, for their
own narration. That's the only reason this is being built at all — cloning
a different, non-consenting real person's voice (even from freely-listenable
public audio) is a line this project does not cross. See the chat history
around this pipeline's creation for the fuller reasoning.

## The privacy boundary, stated plainly

The **trained model checkpoint** (`checkpoints/`) and the **raw training
recordings** (`data/raw/`) are a working clone of a real person's voice —
anyone holding that checkpoint could generate arbitrary speech that sounds
like the owner saying anything. Both are gitignored here and must **never**
be committed to this repo, which is public. They live in the owner's own
private storage (their Google Drive, as set up when this pipeline was
built) instead.

What *is* safe to ship in the public repo, same as the book's extracted text
already is (see `docs/audiobook/issues.md` ISSUE-6): the **rendered audio
output** for a specific book — it's just that book's text, spoken. No model,
no raw voice data, ever goes into `public/`.

## Pipeline stages

1. `prepare_dataset.py` — transcribes the raw recordings (faster-whisper),
   segments them into short clips in XTTS's preferred 4-15s range, writes
   `metadata_train.csv` / `metadata_eval.csv` in the LJSpeech-style format
   Coqui's recipe expects.
2. `train.py` — thin, parameterized launcher around Coqui's official
   `recipes/*/xtts_v2/train_gpt_xtts.py` recipe (vendored/cloned at
   execution time — see the script's own header for why it isn't vendored
   verbatim here). Needs a GPU. This is the only stage that does.
3. `export_voice.py` — packages the trained checkpoint + config + vocab +
   a short reference clip into one versioned directory, with a
   `voice_meta.json` describing what it is, when it was made, and from
   what data. Written to private storage, not this repo.
4. `synthesize.py` — CPU-only. Takes a book's chunked text (same JSON
   `extract-audiobook.mjs` already produces) and the exported voice
   directory, renders one compressed audio file per chunk. This is the
   stage that runs again for every future PDF — no GPU needed for it, ever.

## Status

See `docs/audiobook/issues.md` for the tracked status of this whole effort
(ISSUE-9) — what's built, what's pending a GPU rental, what's still
unverified.
