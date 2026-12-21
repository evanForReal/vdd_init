#!/usr/bin/env python3
"""Stage 3 of the voice-training pipeline. Still on the GPU box (loading the
checkpoint once here to self-test it is cheap; CPU-only use is synthesize.py's
job, stage 4).

Packages the fine-tuned checkpoint + the files XTTS inference needs
alongside it into one versioned, self-contained directory, with a
voice_meta.json describing what it is. This directory -- not the repo --
is what's sensitive (see README.md's privacy section) and should be pushed
to private storage immediately after this script confirms it works, not
left sitting on the rented GPU box.

Usage:
    python export_voice.py --train-result checkpoints/run1/train_result.json \
        --dataset-manifest data/prepared/manifest.json \
        --out-dir output/voice-v1
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

from _vendor import PINNED_VERSION


def find_best_checkpoint(trainer_output_path: Path) -> Path:
    candidates = sorted(trainer_output_path.rglob("best_model.pth"))
    if not candidates:
        # Trainer falls back to periodic checkpoint files if training ended
        # before a "best" checkpoint was ever written (e.g. stopped early,
        # or save_step never hit before num_epochs completed) -- take the
        # most recently modified one rather than failing outright, but say
        # so loudly since it's a worse result than a real best_model.pth.
        all_checkpoints = sorted(trainer_output_path.rglob("*.pth"), key=lambda p: p.stat().st_mtime)
        if not all_checkpoints:
            raise FileNotFoundError(f"no .pth checkpoint files found anywhere under {trainer_output_path}")
        print(
            f"WARNING: no best_model.pth found under {trainer_output_path}; falling back to the most "
            f"recently modified checkpoint ({all_checkpoints[-1]}). This likely means training didn't "
            f"reach a save_step/eval checkpoint -- consider more epochs or checking train.py's logs.",
            file=sys.stderr,
        )
        return all_checkpoints[-1]
    if len(candidates) > 1:
        print(f"multiple best_model.pth found, using the most recent: {candidates[-1]}", file=sys.stderr)
    return candidates[-1]


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def self_test(voice_dir: Path, language: str) -> str:
    """Loads the exported bundle and synthesizes one short sentence, same
    API synthesize.py (stage 4, CPU-only) will use. Returns the output wav
    path so the caller can decide whether to actually listen to it."""
    from TTS.tts.configs.xtts_config import XttsConfig
    from TTS.tts.models.xtts import Xtts

    config = XttsConfig()
    config.load_json(str(voice_dir / "config.json"))
    # Xtts(config) directly, not the classmethod Xtts.init_from_config(config)
    # -- the latter is itself deprecated upstream (TTS/model.py), in favor of
    # just constructing the model normally.
    model = Xtts(config)
    model.load_checkpoint(config, checkpoint_dir=str(voice_dir), use_deepspeed=False)
    model.cpu()

    # synthesize()'s positional `config` parameter is DEPRECATED and unused
    # (the model already has self.config from construction above) -- passing
    # it just triggers a warning for no effect, so it's left out here.
    outputs = model.synthesize(
        "This is a self test of the exported voice model.",
        speaker_wav=str(voice_dir / "speaker_reference.wav"),
        language=language,
    )
    out_path = voice_dir / "self_test.wav"
    import soundfile as sf

    sf.write(str(out_path), outputs["wav"], config.audio.output_sample_rate)
    return str(out_path)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--train-result", type=Path, default=Path("checkpoints/run1/train_result.json"))
    parser.add_argument("--dataset-manifest", type=Path, default=Path("data/prepared/manifest.json"))
    parser.add_argument("--out-dir", type=Path, default=Path("output/voice-v1"))
    parser.add_argument(
        "--skip-self-test",
        action="store_true",
        help="Skip the load-and-synthesize smoke test. Only use this if the box genuinely can't run "
        "inference (e.g. about to be torn down) -- the self-test is the whole point: it's what actually "
        "proves the exported bundle works, rather than just trusting that file-copying went fine.",
    )
    args = parser.parse_args()

    if not args.train_result.exists():
        print(f"{args.train_result} doesn't exist -- run train.py first", file=sys.stderr)
        sys.exit(1)

    with open(args.train_result) as f:
        train_result = json.load(f)

    trainer_output_path = Path(train_result["trainer_output_path"])
    checkpoint_path = find_best_checkpoint(trainer_output_path)
    config_src = Path(train_result["config_path"])
    vocab_src = Path(train_result["vocab_path"])
    speaker_ref_src = Path(train_result["speaker_reference_wav"])

    for p in (checkpoint_path, config_src, vocab_src, speaker_ref_src):
        if not p.exists():
            print(f"expected file missing: {p}", file=sys.stderr)
            sys.exit(1)

    args.out_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy(checkpoint_path, args.out_dir / "model.pth")
    shutil.copy(config_src, args.out_dir / "config.json")
    shutil.copy(vocab_src, args.out_dir / "vocab.json")
    shutil.copy(speaker_ref_src, args.out_dir / "speaker_reference.wav")

    dataset_manifest = {}
    if args.dataset_manifest.exists():
        with open(args.dataset_manifest) as f:
            dataset_manifest = json.load(f)

    meta = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "coqui_tts_version": PINNED_VERSION,
        "base_model": "coqui/XTTS-v2",
        "base_model_license": "Coqui Public Model License (CPML) -- personal/non-commercial use only, "
        "see https://coqui.ai/cpml",
        "language": train_result.get("language"),
        "num_epochs": train_result.get("num_epochs"),
        "checkpoint_sha256": sha256_of(args.out_dir / "model.pth"),
        "training_dataset": dataset_manifest,
        "privacy_note": "This directory is a working clone of a real person's voice. "
        "Never commit it to a public repository -- see voice-training/README.md.",
    }
    with open(args.out_dir / "voice_meta.json", "w") as f:
        json.dump(meta, f, indent=2)

    print(json.dumps(meta, indent=2))

    if args.skip_self_test:
        print("\n--skip-self-test set -- exported but NOT verified to actually load/run.", file=sys.stderr)
        return

    print("\nrunning self-test synthesis...", file=sys.stderr)
    wav_path = self_test(args.out_dir, train_result.get("language", "en"))
    print(f"self-test OK -- listen to {wav_path} before trusting this export.", file=sys.stderr)


if __name__ == "__main__":
    main()
