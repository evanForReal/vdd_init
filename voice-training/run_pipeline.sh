#!/usr/bin/env bash
# Single-command driver for the entire voice-training pipeline on a rented
# GPU box: environment setup, preflight (full dataset prep + a real smoke
# test), real training, export + self-test, and packaging for download.
#
# Run it once with:  bash run_pipeline.sh
#
# It backgrounds itself automatically (no need to remember nohup/disown)
# and logs to pipeline.log in this directory. Safe to re-run any time,
# including after an interruption -- every stage is skipped if its output
# already exists. Set FORCE=1 to redo a stage anyway, e.g.:
#   FORCE=1 bash run_pipeline.sh
#
# What this does NOT do, and why: upload the result anywhere, or terminate
# the rented instance. Both would need real credentials (Drive/cloud-
# provider API keys) sitting on a rented box, which is exactly the kind of
# exposure this project avoids on purpose (see the privacy note in
# README.md) -- those two steps stay manual, and this script tells you
# exactly what they are when it finishes.
set -euo pipefail

SCRIPT_PATH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
cd "$(dirname "$SCRIPT_PATH")"

LOG=pipeline.log

if [ -z "${VOICE_PIPELINE_BACKGROUNDED:-}" ]; then
  export VOICE_PIPELINE_BACKGROUNDED=1
  nohup bash "$SCRIPT_PATH" "$@" > "$LOG" 2>&1 < /dev/null &
  echo "backgrounded (pid $!) -- logging to $(pwd)/$LOG"
  echo "check progress any time with: tail -f $(pwd)/$LOG"
  disown
  exit 0
fi

step() { echo; echo "===== $* ====="; date -u +"%Y-%m-%dT%H:%M:%SZ"; }

step "[0/4] environment"
if [ ! -d venv ] || [ "${FORCE:-0}" = "1" ]; then
  python3 -m venv venv
  # shellcheck disable=SC1091
  source venv/bin/activate
  pip install --upgrade pip
  # Plain install, no --index-url: confirmed on the actual rented box that
  # pip resolves a correctly CUDA-enabled wheel on its own (recent PyPI
  # torch releases bundle CUDA by default) -- the manual CUDA-version
  # detection this used to require was never actually necessary.
  pip install torch torchaudio
  pip install -r requirements.txt
else
  # shellcheck disable=SC1091
  source venv/bin/activate
  echo "venv/ already exists -- skipping setup. FORCE=1 to redo."
fi
python3 -c "import torch; assert torch.cuda.is_available(), 'torch.cuda.is_available() is False -- stop here, something about this box/environment is wrong'; print(f'GPU OK: {torch.cuda.get_device_name(0)}')"

step "[1/4] preflight (real dataset prep on data/raw/ + one real training-step sanity check)"
if [ -f .preflight_passed ] && [ "${FORCE:-0}" != "1" ]; then
  echo "already passed (.preflight_passed exists) -- skipping. FORCE=1 to redo."
else
  python3 preflight.py
  touch .preflight_passed
fi

step "[2/4] real training (full dataset, full epochs)"
if [ -f checkpoints/run1/train_result.json ] && [ "${FORCE:-0}" != "1" ]; then
  echo "checkpoints/run1/train_result.json already exists -- skipping. FORCE=1 to redo."
else
  python3 train.py \
    --train-csv data/prepared/metadata_train.csv \
    --eval-csv data/prepared/metadata_eval.csv \
    --output-dir checkpoints/run1 \
    --language en --num-epochs 10
fi

step "[3/4] export + self-test"
if [ -f output/voice-v1/voice_meta.json ] && [ "${FORCE:-0}" != "1" ]; then
  echo "output/voice-v1/voice_meta.json already exists -- skipping. FORCE=1 to redo."
else
  python3 export_voice.py \
    --train-result checkpoints/run1/train_result.json \
    --dataset-manifest data/prepared/manifest.json \
    --out-dir output/voice-v1
fi

step "[4/4] packaging for download"
rm -f output/voice-v1.zip
(cd output && zip -rq voice-v1.zip voice-v1)
echo "wrote output/voice-v1.zip ($(du -h output/voice-v1.zip | cut -f1))"

cat <<'BANNER'

=====================================================================
PIPELINE COMPLETE.

Two things left, both deliberately manual -- neither should ever be
automated from inside a rented box (see this script's own header):

  1. Listen to output/voice-v1/self_test.wav. A bundle that exports
     without error is not automatically a bundle that sounds right.

  2. Download output/voice-v1.zip to your own machine/private storage
     (Jupyter Lab's file browser -> right-click -> Download is the
     path that's worked so far), confirm it landed intact, THEN
     TERMINATE THIS POD from the RunPod dashboard. Nothing here needs
     to keep running, or costing money, once that zip is safely off.
=====================================================================
BANNER
