#!/usr/bin/env python3
"""Stage 2 of the voice-training pipeline. Needs a real GPU.

Thin wrapper around Coqui's own official fine-tuning function,
TTS.demos.xtts_ft_demo.utils.gpt_train.train_gpt() -- see _vendor.py for why
this calls the real one rather than reimplementing XTTS's training loop.
That function downloads the XTTS-v2 base checkpoint + DVAE/mel-norm files
from Hugging Face on first run (network access needed, which is exactly why
this doesn't run in this project's own dev sandbox), then fine-tunes on the
dataset prepare_dataset.py produced.

Usage:
    python train.py --train-csv data/prepared/metadata_train.csv \
        --eval-csv data/prepared/metadata_eval.csv \
        --output-dir checkpoints/run1 --language en --num-epochs 10

The defaults for --batch-size/--grad-accum-steps (3 and 84) are copied
directly from Coqui's own LJSpeech XTTS-v2 recipe, which notes the product
of the two should be at least ~252 for efficient training -- raise
--batch-size (and lower --grad-accum-steps to compensate) if the rented GPU
has more VRAM to spare than a single ~24GB card.

--num-epochs has no authoritative source for "right" on a dataset this
small (tens of minutes, vs. the ~24 hours the official recipe was tuned
against) -- the default here is a starting point to watch the eval loss
against and adjust, not a number to trust blindly.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from _vendor import ensure_xtts_ft_demo_importable


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--train-csv", type=Path, default=Path("data/prepared/metadata_train.csv"))
    parser.add_argument("--eval-csv", type=Path, default=Path("data/prepared/metadata_eval.csv"))
    parser.add_argument("--output-dir", type=Path, default=Path("checkpoints/run1"))
    parser.add_argument("--language", default="en")
    parser.add_argument("--num-epochs", type=int, default=10)
    parser.add_argument("--batch-size", type=int, default=3)
    parser.add_argument("--grad-accum-steps", type=int, default=84)
    parser.add_argument(
        "--max-audio-length-seconds",
        type=float,
        default=11.6,
        help="Clips longer than this are excluded from training, not truncated. format_audio_list() "
        "doesn't hard-cap clip length (it segments on sentence boundaries, not a target duration), so "
        "check data/prepared/manifest.json's clip count against metadata_train.csv's row count after "
        "prepare_dataset.py runs -- a large gap would mean many clips got silently dropped here for "
        "being too long, and --max-audio-length-seconds may need raising.",
    )
    args = parser.parse_args()

    if not args.train_csv.exists():
        print(f"{args.train_csv} doesn't exist -- run prepare_dataset.py first", file=sys.stderr)
        sys.exit(1)

    # Must be absolute -- see the matching comment in prepare_dataset.py.
    # prepare_dataset.py already resolves its own out_dir, so this only
    # matters if these were overridden via --train-csv/--eval-csv directly.
    args.train_csv = args.train_csv.resolve()
    args.eval_csv = args.eval_csv.resolve()
    args.output_dir = args.output_dir.resolve()

    try:
        import torch
    except ImportError:
        print(
            "torch isn't installed. Install it matching this box's CUDA version first, e.g.:\n"
            "  pip install torch --index-url https://download.pytorch.org/whl/cu121\n"
            "(check `nvidia-smi` for the right cu1xx tag). See requirements.txt's own note on this.",
            file=sys.stderr,
        )
        sys.exit(1)

    if not torch.cuda.is_available():
        print(
            "torch.cuda.is_available() is False -- no GPU visible to this process. "
            "Training will technically run on CPU but would take an impractically long time; "
            "this almost certainly means the rented box isn't actually set up right (wrong torch "
            "build for its CUDA version, or the GPU isn't passed through to this environment/container). "
            "Stopping rather than silently starting a CPU run that looks like it's working.",
            file=sys.stderr,
        )
        sys.exit(1)
    print(f"GPU visible: {torch.cuda.get_device_name(0)}", file=sys.stderr)

    ensure_xtts_ft_demo_importable()
    from TTS.demos.xtts_ft_demo.utils.gpt_train import train_gpt

    args.output_dir.mkdir(parents=True, exist_ok=True)
    max_audio_length = int(args.max_audio_length_seconds * 22050)

    config_path, checkpoint_path, vocab_path, trainer_out_path, speaker_ref = train_gpt(
        language=args.language,
        num_epochs=args.num_epochs,
        batch_size=args.batch_size,
        grad_acumm=args.grad_accum_steps,
        train_csv=str(args.train_csv),
        eval_csv=str(args.eval_csv),
        output_path=str(args.output_dir),
        max_audio_length=max_audio_length,
    )

    result = {
        # str() on every path -- trainer.output_path (the source of
        # trainer_out_path) is a pathlib.Path, not a plain string, and
        # json.dump has no default encoder for that. Confirmed in
        # idiap/coqui-ai-Trainer's trainer.py: `self.output_path =
        # Path(output_path)`. This crashed the original version of this
        # script AFTER a full successful training run, losing nothing but
        # this one bookkeeping file -- see reconstruct_train_result.py for
        # the one-off recovery this needed the one time it happened.
        "config_path": str(config_path),
        "base_checkpoint_path": str(checkpoint_path),  # the ORIGINAL pretrained XTTS checkpoint, not the fine-tuned one
        "vocab_path": str(vocab_path),
        "trainer_output_path": str(trainer_out_path),  # the fine-tuned checkpoint (best_model.pth) lives under here
        "speaker_reference_wav": str(speaker_ref),
        "language": args.language,
        "num_epochs": args.num_epochs,
    }
    with open(args.output_dir / "train_result.json", "w") as f:
        json.dump(result, f, indent=2)

    print(json.dumps(result, indent=2))
    print(
        f"\ntraining complete. Find the fine-tuned checkpoint (best_model.pth) under {trainer_out_path} -- "
        f"pass that directory to export_voice.py next.",
        file=sys.stderr,
    )


if __name__ == "__main__":
    main()
