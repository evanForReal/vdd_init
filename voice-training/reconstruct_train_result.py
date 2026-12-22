#!/usr/bin/env python3
"""One-off recovery tool. NOT part of the normal pipeline.

train.py originally crashed writing train_result.json AFTER a training run
had already completed successfully (trainer.output_path is a pathlib.Path,
and json.dump has no encoder for that -- fixed in train.py itself now).
That left a fully-trained checkpoint on disk with no train_result.json for
export_voice.py (stage 3) to read.

This recomputes every value train_gpt() would have returned, using the same
deterministic formulas/calls it uses internally -- no GPU, no retraining,
no randomness involved (meta_file_val was passed explicitly, so
load_tts_samples never takes the random-split path; the one thing worth
recomputing, "speaker_ref", is a deterministic argmax over the existing
metadata CSV).

Usage: same arguments you ran the original (crashed) train.py with --
    python3 reconstruct_train_result.py \
        --train-csv data/prepared/metadata_train.csv \
        --eval-csv data/prepared/metadata_eval.csv \
        --output-dir checkpoints/run1 --language en --num-epochs 10
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from _vendor import ensure_xtts_ft_demo_importable


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--train-csv", type=Path, required=True)
    parser.add_argument("--eval-csv", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--language", default="en")
    parser.add_argument("--num-epochs", type=int, required=True)
    args = parser.parse_args()

    train_csv = args.train_csv.resolve()
    eval_csv = args.eval_csv.resolve()
    output_dir = args.output_dir.resolve()

    # Exactly gpt_train.py's own formulas for these paths -- no randomness,
    # just string joins.
    out_path = output_dir / "run" / "training"
    checkpoints_out_path = out_path / "XTTS_v2.0_original_model_files"
    config_path = checkpoints_out_path / "config.json"
    checkpoint_path = checkpoints_out_path / "model.pth"
    vocab_path = checkpoints_out_path / "vocab.json"
    for p in (config_path, checkpoint_path, vocab_path):
        if not p.exists():
            print(f"expected file missing, can't recover: {p}", file=sys.stderr)
            sys.exit(1)

    run_dirs = sorted(out_path.glob("GPT_XTTS_FT-*"), key=lambda p: p.stat().st_mtime)
    if not run_dirs:
        print(f"no GPT_XTTS_FT-* run directory found under {out_path}", file=sys.stderr)
        sys.exit(1)
    if len(run_dirs) > 1:
        print(f"multiple run directories found, using the most recent: {run_dirs[-1]}", file=sys.stderr)
    trainer_out_path = run_dirs[-1]

    ensure_xtts_ft_demo_importable()
    from TTS.tts.datasets.formatters import coqui as coqui_formatter

    # Exactly gpt_train.py's post-training speaker-reference selection:
    # the training sample with the longest transcribed text, by word count.
    train_items = coqui_formatter(str(train_csv.parent), str(train_csv))
    assert len(train_items) > 0, f"coqui formatter found zero samples in {train_csv}"
    samples_len = [len(item["text"].split(" ")) for item in train_items]
    longest_text_idx = samples_len.index(max(samples_len))
    speaker_ref = train_items[longest_text_idx]["audio_file"]

    result = {
        "config_path": str(config_path),
        "base_checkpoint_path": str(checkpoint_path),
        "vocab_path": str(vocab_path),
        "trainer_output_path": str(trainer_out_path),
        "speaker_reference_wav": str(speaker_ref),
        "language": args.language,
        "num_epochs": args.num_epochs,
    }
    with open(output_dir / "train_result.json", "w") as f:
        json.dump(result, f, indent=2)

    print(json.dumps(result, indent=2))
    print(f"\nwrote {output_dir / 'train_result.json'} -- proceed to export_voice.py.", file=sys.stderr)


if __name__ == "__main__":
    main()
