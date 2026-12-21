#!/usr/bin/env python3
"""Stage 4 of the voice-training pipeline. CPU-only -- this is the stage
that runs again for every future PDF, and the whole point of this project
is that it never needs a GPU to do it.

Takes a book's chunked text (the same JSON extract-audiobook.mjs already
produces: {id, title, author, chunks: [{text}], chapters: [...]}) plus an
exported voice directory (export_voice.py's output) and renders one
compressed audio file per chunk.

XTTS's own max_text_length limit (used only during training, 200 chars) is
NOT a hard inference-time limit -- inference instead takes
enable_text_splitting=True, which internally splits long text into
sentence-sized pieces (TTS.tts.layers.xtts.tokenizer.split_sentence) and
concatenates their audio into one waveform. Our chunks (1400-2600 chars,
sized for the reader UI, not for XTTS) pass straight through as a single
call per chunk -- no manual splitting needed on this side.

Usage:
    python synthesize.py --voice-dir output/voice-v1 \
        --book-json /path/to/public/audiobooks/some-book.json \
        --out-dir /path/to/public/audiobooks/some-book/audio
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

MP3_BITRATE = "48k"  # mono speech: plenty for clean narration, keeps the public repo small


def load_model(voice_dir: Path):
    import torch
    from TTS.tts.configs.xtts_config import XttsConfig
    from TTS.tts.models.xtts import Xtts

    config = XttsConfig()
    config.load_json(str(voice_dir / "config.json"))
    model = Xtts(config)
    model.load_checkpoint(config, checkpoint_dir=str(voice_dir), use_deepspeed=False)
    model.cpu()
    torch.set_num_threads(max(1, (torch.get_num_threads())))
    return model, config


def synthesize_chunk(model, config, text: str, speaker_wav: Path, language: str, out_wav: Path):
    import soundfile as sf

    outputs = model.synthesize(
        text,
        speaker_wav=str(speaker_wav),
        language=language,
        enable_text_splitting=True,
    )
    sf.write(str(out_wav), outputs["wav"], config.audio.output_sample_rate)


def transcode_to_mp3(wav_path: Path, mp3_path: Path):
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav_path), "-ac", "1", "-b:a", MP3_BITRATE, str(mp3_path)],
        check=True,
    )
    wav_path.unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--voice-dir", type=Path, required=True)
    parser.add_argument("--book-json", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument(
        "--language",
        default=None,
        help="Defaults to voice_meta.json's recorded training language if not given.",
    )
    parser.add_argument(
        "--start-at",
        type=int,
        default=0,
        help="Chunk index to start from. Existing output files are skipped regardless (resumable by "
        "default) -- this is for deliberately skipping ahead, e.g. to re-render from a known-bad point.",
    )
    args = parser.parse_args()

    if not (args.voice_dir / "model.pth").exists():
        print(f"{args.voice_dir} doesn't look like an exported voice directory (no model.pth)", file=sys.stderr)
        sys.exit(1)

    with open(args.book_json) as f:
        book = json.load(f)
    chunks = book["chunks"]
    print(f"'{book.get('title', args.book_json.stem)}': {len(chunks)} chunks", file=sys.stderr)

    language = args.language
    if language is None:
        meta_path = args.voice_dir / "voice_meta.json"
        if meta_path.exists():
            with open(meta_path) as f:
                language = json.load(f).get("language", "en")
        else:
            language = "en"

    args.out_dir.mkdir(parents=True, exist_ok=True)
    speaker_wav = args.voice_dir / "speaker_reference.wav"

    print("loading model (CPU)...", file=sys.stderr)
    model, config = load_model(args.voice_dir)

    # Dense, index-parallel to `chunks` (chunkFiles[i] is chunk i's audio, or
    # null if not yet rendered) -- NOT a sparse list of whatever happened to
    # get rendered. The app side maps chunk index straight to this array; a
    # sparse list would silently shift every later index the moment any one
    # chunk was skipped (e.g. via --start-at, or a run that stopped partway),
    # desyncing chunk N's text from chunk N's audio with no indication.
    rendered: list[str | None] = [None] * len(chunks)
    n_done = 0
    start_time = time.time()
    for i, chunk in enumerate(chunks):
        filename = f"{i:04d}.mp3"
        out_path = args.out_dir / filename
        if out_path.exists():
            rendered[i] = filename
            n_done += 1
            continue
        if i < args.start_at:
            continue  # left as null -- genuinely not rendered, not just "skipped over"

        text = chunk["text"]
        wav_path = args.out_dir / f"{i:04d}.wav"
        t0 = time.time()
        synthesize_chunk(model, config, text, speaker_wav, language, wav_path)
        transcode_to_mp3(wav_path, out_path)
        elapsed = time.time() - t0
        rendered[i] = filename
        n_done += 1
        print(
            f"  [{i + 1}/{len(chunks)}] {filename} ({len(text)} chars, {elapsed:.1f}s)",
            file=sys.stderr,
        )

    index = {"chunkFiles": rendered}
    with open(args.out_dir / "index.json", "w") as f:
        json.dump(index, f, indent=2)

    total_elapsed = time.time() - start_time
    print(
        f"\nwrote {n_done}/{len(chunks)} audio files to {args.out_dir} in {total_elapsed / 60:.1f} min",
        file=sys.stderr,
    )
    if n_done < len(chunks):
        print(
            "fewer files than chunks -- re-run the same command (without --start-at) to fill in "
            "the rest; existing files are always skipped, never re-rendered.",
            file=sys.stderr,
        )


if __name__ == "__main__":
    main()
