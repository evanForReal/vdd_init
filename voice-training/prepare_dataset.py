#!/usr/bin/env python3
"""Stage 1 of the voice-training pipeline.

Thin wrapper around Coqui's own official fine-tuning dataset-prep function,
TTS.demos.xtts_ft_demo.utils.formatter.format_audio_list() -- see _vendor.py
for why this calls the real one rather than reimplementing it. That
function transcribes each raw recording (faster-whisper, large-v2) and
segments it into one clip per sentence (split on . ! ?), writing clips plus
a pipe-delimited metadata_train.csv/metadata_eval.csv in the exact format
TTS.demos.xtts_ft_demo.utils.gpt_train.train_gpt() (stage 2, train.py)
expects.

Needs a GPU to run in reasonable time (large-v2 on CPU would work but be
slow) and network access to huggingface.co for the whisper weights -- this
project's own dev sandbox has neither, so this runs on the rented GPU box,
same as the actual training stage, even though dataset prep itself isn't
GPU-architecture-specific the way training is.

Usage:
    python prepare_dataset.py --raw-dir data/raw --out-dir data/prepared \
        --speaker-name owner --language en
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from _vendor import ensure_xtts_ft_demo_importable

AUDIO_EXTENSIONS = (".wav", ".mp3", ".flac", ".m4a")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw"))
    parser.add_argument("--out-dir", type=Path, default=Path("data/prepared"))
    parser.add_argument("--speaker-name", default="owner")
    parser.add_argument("--language", default="en")
    parser.add_argument(
        "--eval-percentage",
        type=float,
        default=0.15,
        help="Fraction of clips held out for eval. The upstream default (0.15) is fine "
        "for a dataset of any real size; for a very small one (well under ~20min) consider "
        "lowering this so eval doesn't eat too much of an already-small training set.",
    )
    args = parser.parse_args()
    # Must be absolute: train_gpt() (stage 2) builds its dataset config as
    # path=os.path.dirname(train_csv), meta_file_train=train_csv (the full
    # path, unchanged) -- os.path.join(root_path, meta_file) only collapses
    # back to the right file when meta_file is itself absolute (Python's
    # os.path.join discards earlier components once it hits an absolute
    # one); a relative out_dir here would make that join double up into a
    # nonexistent nested path downstream. Coqui's own demo app defaults its
    # equivalent --out_path to /tmp/xtts_ft/ (absolute) for the same reason.
    args.out_dir = args.out_dir.resolve()

    raw_files = sorted(
        p for p in args.raw_dir.iterdir() if p.suffix.lower() in AUDIO_EXTENSIONS
    )
    if not raw_files:
        print(f"no audio files found in {args.raw_dir}", file=sys.stderr)
        sys.exit(1)
    print(f"found {len(raw_files)} source recording(s): {[p.name for p in raw_files]}", file=sys.stderr)

    ensure_xtts_ft_demo_importable()
    from TTS.demos.xtts_ft_demo.utils.formatter import format_audio_list

    args.out_dir.mkdir(parents=True, exist_ok=True)
    train_csv, eval_csv, total_seconds = format_audio_list(
        [str(p) for p in raw_files],
        target_language=args.language,
        out_path=str(args.out_dir),
        eval_percentage=args.eval_percentage,
        speaker_name=args.speaker_name,
    )

    manifest = {
        "speaker_name": args.speaker_name,
        "language": args.language,
        "source_files": [p.name for p in raw_files],
        "total_source_duration_seconds": round(total_seconds, 1),
        "total_source_duration_minutes": round(total_seconds / 60, 1),
        "train_csv": train_csv,
        "eval_csv": eval_csv,
    }
    with open(args.out_dir / "manifest.json", "w") as f:
        json.dump(manifest, f, indent=2)

    print(json.dumps(manifest, indent=2))
    print(f"\nwrote dataset to {args.out_dir} -- inspect metadata_train.csv/metadata_eval.csv before training.", file=sys.stderr)


if __name__ == "__main__":
    main()
