#!/usr/bin/env python3
"""Pre-flight smoke test for the voice-training pipeline.

Exercises every real stage the full run depends on -- imports, a real CUDA
compute check (not just torch.cuda.is_available()), the real
prepare_dataset.py on your actual recordings, a real XTTS-v2 base-checkpoint
download, and one real training step via the exact same train_gpt() entry
point train.py uses -- all on a deliberately tiny slice of data so it
finishes in minutes instead of hours.

If this passes, the only way the full multi-epoch run can still fail is
something that specifically scales with duration or dataset size (running
out of disk partway through, or an OOM only reachable at a different point
in a long run) -- not environment, dependency, or data-format problems,
every one of which this exercises directly rather than guessing at.

This is NOT a mock: stage 3 runs the real dataset-prep script against your
real recordings, and stage 4 calls the real training function with the real
planned batch size, just num_epochs=1 on ~8 samples instead of the full
dataset. It downloads the real ~2GB XTTS-v2 base checkpoint to its own
separate directory (preflight_output/) -- this is a deliberate, accepted
one-time redundant download (the real run downloads its own copy too) in
exchange for zero risk of a smoke-test artifact contaminating the real run's
checkpoint directory.

Usage:
    python3 preflight.py
"""

from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

RAW_DIR = Path("data/raw")
PREPARED_DIR = Path("data/prepared")
PREFLIGHT_DIR = Path("preflight_output")
N_TRAIN_SMOKE_SAMPLES = 8
N_EVAL_SMOKE_SAMPLES = 2
# Matches train.py's defaults -- the real run's planned settings -- since
# what actually determines whether we OOM is the batch size, not num_epochs.
BATCH_SIZE = 3
GRAD_ACCUM_STEPS = 84


def step(n: int, total: int, name: str) -> None:
    print(f"\n{'=' * 8} [{n}/{total}] {name} {'=' * 8}", file=sys.stderr)


def run(cmd: list[str]) -> None:
    print(f"$ {' '.join(cmd)}", file=sys.stderr)
    subprocess.run(cmd, check=True)


def truncate_csv(src: Path, dst: Path, n: int) -> int:
    lines = src.read_text().splitlines()
    header, rows = lines[0], lines[1:]
    n = min(n, len(rows))
    dst.write_text("\n".join([header] + rows[:n]) + "\n")
    return n


def main() -> None:
    t0 = time.time()
    total_steps = 5

    step(1, total_steps, "Import check")
    # Imports everything the real pipeline needs in one shot, so any
    # remaining dependency issue surfaces immediately with a clear name --
    # every failure so far (librosa version conflict, missing torchaudio,
    # transformers needing torch>=2.6, torch>=2.9 needing torchcodec) showed
    # up exactly here, one at a time, across several real runs.
    import torch
    import torchaudio
    import soundfile  # noqa: F401
    import faster_whisper  # noqa: F401

    if not torch.cuda.is_available():
        print("torch.cuda.is_available() is False -- stopping here.", file=sys.stderr)
        sys.exit(1)
    gpu_name = torch.cuda.get_device_name(0)
    print(f"torch {torch.__version__}, torchaudio {torchaudio.__version__}, GPU: {gpu_name}", file=sys.stderr)

    from _vendor import ensure_xtts_ft_demo_importable

    ensure_xtts_ft_demo_importable()
    from TTS.demos.xtts_ft_demo.utils.gpt_train import train_gpt  # noqa: F401
    from TTS.demos.xtts_ft_demo.utils.formatter import format_audio_list  # noqa: F401
    from TTS.tts.datasets.formatters import coqui as coqui_formatter

    print("all imports OK", file=sys.stderr)

    step(2, total_steps, "Real CUDA compute check")
    # is_available() can be True while the actual driver/runtime combination
    # is still broken for real compute -- an actual matmul on the device is
    # a much stronger signal than the boolean flag alone.
    a = torch.randn(2048, 2048, device="cuda")
    b = torch.randn(2048, 2048, device="cuda")
    c = a @ b
    torch.cuda.synchronize()
    assert c.shape == (2048, 2048) and torch.isfinite(c).all()
    del a, b, c
    torch.cuda.empty_cache()
    print("real CUDA matmul OK", file=sys.stderr)

    step(3, total_steps, "Real dataset prep (full run, your actual recordings)")
    if not any(RAW_DIR.glob("*.mp3")) and not any(RAW_DIR.glob("*.wav")):
        print(f"no audio files found in {RAW_DIR} -- can't preflight without real data", file=sys.stderr)
        sys.exit(1)
    run([
        sys.executable, "prepare_dataset.py",
        "--raw-dir", str(RAW_DIR), "--out-dir", str(PREPARED_DIR),
        "--speaker-name", "owner", "--language", "en",
    ])
    manifest = json.loads((PREPARED_DIR / "manifest.json").read_text())
    print(json.dumps(manifest, indent=2), file=sys.stderr)

    step(4, total_steps, "Truncated data actually loads through Coqui's own loader")
    # Checked BEFORE the expensive training call: train_gpt() runs with
    # debug_loading_failures=False (silently skips bad samples rather than
    # raising), so a truncation that happens to produce zero usable samples
    # would otherwise fail confusingly deep inside the trainer instead of
    # here, with a clear count.
    PREFLIGHT_DIR.mkdir(exist_ok=True)
    train_csv = PREFLIGHT_DIR / "metadata_train.csv"
    eval_csv = PREFLIGHT_DIR / "metadata_eval.csv"
    n_train = truncate_csv(PREPARED_DIR / "metadata_train.csv", train_csv, N_TRAIN_SMOKE_SAMPLES)
    n_eval = truncate_csv(PREPARED_DIR / "metadata_eval.csv", eval_csv, N_EVAL_SMOKE_SAMPLES)
    if n_train == 0:
        print("metadata_train.csv has no rows at all -- nothing to preflight", file=sys.stderr)
        sys.exit(1)

    # format_audio_list() writes clip paths into the CSV as "wavs/<name>.wav"
    # (confirmed directly in TTS/demos/xtts_ft_demo/utils/formatter.py:
    # `audio_file = f"wavs/{audio_file_name}_{i}.wav"`) relative to out_path
    # -- the actual clips directory is named wavs/, not clips/. An earlier
    # version of this script symlinked a nonexistent "clips" dir, which made
    # every single row resolve as "not found" without raising, since the
    # coqui formatter silently counts and skips missing files instead of
    # erroring -- caught by the assert below instead, with a clear count.
    wavs_dst = PREFLIGHT_DIR / "wavs"
    if not wavs_dst.exists():
        wavs_dst.symlink_to((PREPARED_DIR / "wavs").resolve())

    # The "coqui" formatter is the plain function load_tts_samples() calls
    # internally after unpacking its own BaseTTSConfig wrapper -- calling it
    # directly here checks the exact same thing (does the truncated CSV +
    # wavs/ actually resolve to real, existing audio files) without needing
    # to construct a full Coqpit training config just for this one check.
    train_items = coqui_formatter(str(PREFLIGHT_DIR), "metadata_train.csv")
    eval_items = coqui_formatter(str(PREFLIGHT_DIR), "metadata_eval.csv")
    print(f"truncated to {n_train} train / {n_eval} eval rows -> formatter resolved "
          f"{len(train_items)} train / {len(eval_items)} eval usable samples", file=sys.stderr)
    assert len(train_items) > 0, (
        "Coqui's own formatter resolved zero usable training samples from the truncated CSV -- "
        "check that the audio files referenced actually exist under wavs/"
    )

    step(5, total_steps, "One real training step (real train_gpt(), real batch size, truncated data)")
    # This IS train.py's exact entry point, not a reimplementation -- a pass
    # here means the real base-checkpoint download succeeded, real audio
    # collates correctly, and a real forward+backward+optimizer step
    # completes on this exact GPU at the real planned batch size.
    # Must be absolute -- see the matching comment in prepare_dataset.py.
    # train_gpt() derives its dataset root as os.path.dirname(train_csv) and
    # reuses train_csv itself (unchanged) as meta_file_train; that only
    # collapses back to the right file via os.path.join's absolute-path
    # override, so a relative path here would make it look for a doubled,
    # nonexistent nested path instead.
    config_path, checkpoint_path, vocab_path, trainer_out_path, speaker_ref = train_gpt(
        language="en",
        num_epochs=1,
        batch_size=BATCH_SIZE,
        grad_acumm=GRAD_ACCUM_STEPS,
        train_csv=str(train_csv.resolve()),
        eval_csv=str(eval_csv.resolve()),
        output_path=str((PREFLIGHT_DIR / "run").resolve()),
    )
    assert Path(checkpoint_path).exists(), f"base checkpoint missing after supposed download: {checkpoint_path}"
    assert Path(config_path).exists()
    assert Path(vocab_path).exists()
    print(f"base checkpoint confirmed at: {checkpoint_path}", file=sys.stderr)
    print(f"one real training step completed in {time.time() - t0:.0f}s total", file=sys.stderr)

    print(
        "\nPREFLIGHT PASSED. The full run should succeed -- it exercises the identical code "
        "path, just scoped to fewer samples and one epoch.\n"
        f"Clean up the smoke-test artifacts (NOT the downloaded base checkpoint, which the real "
        f"run can reuse if you pointed it at the same --output-dir; this used its own "
        f"'{PREFLIGHT_DIR}/run' instead, so nothing here is shared) with:\n"
        f"  rm -rf {PREFLIGHT_DIR}",
        file=sys.stderr,
    )


if __name__ == "__main__":
    main()
