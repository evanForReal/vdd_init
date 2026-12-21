# Runbook: fine-tuning the narrator voice on a rented GPU box

This is followed interactively (by Claude, with shell access to the rented
instance) step by step, checking each stage's output before moving to the
next -- not fired as one unattended script. Every stage before this needed
no GPU and no network and was written/tested in the app's own dev sandbox;
everything below is what that sandbox genuinely couldn't do itself.

## 0. Before renting anything

Confirm with the owner what's actually needed: a single consumer-class GPU
with **at least 16GB VRAM** (24GB/RTX 4090 or 3090 class is comfortable;
an A100/H100 is unnecessary expense for a ~82M-decoder-scale fine-tune).
Vast.ai or RunPod Community Cloud, whichever is actually available/cheapest
at the time -- see the model-selection research earlier in this project's
chat history for rough pricing (order of a few dollars total, a handful of
GPU-hours).

## 1. Check the box

```bash
nvidia-smi   # confirms a GPU is actually visible and notes CUDA version
python3 --version
git --version
```

Note the CUDA version from `nvidia-smi`'s header -- needed for step 3.

## 2. Clone this repo and set up the environment

```bash
git clone https://github.com/evanForReal/vdd_init.git
cd vdd_init/voice-training
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
```

## 3. Install torch + torchaudio matching the box's CUDA version

Both, not just torch -- coqui-tts's own package import fails outright
without torchaudio specifically (confirmed the hard way on the actual
rented box: torch alone imports and reports CUDA fine, the failure only
shows up once something tries to `import TTS`).

```bash
# Replace cu121 with whatever nvidia-smi actually reported in step 1
pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu121
python3 -c "import torch, torchaudio; print(torch.cuda.is_available(), torch.cuda.get_device_name(0), torchaudio.__version__)"
```

Both must print sensibly before continuing -- `False` here means stop and
fix it, not proceed and hope training silently falls back to something
reasonable.

## 4. Get the raw recordings onto the box

These live in the owner's private Google Drive (uploaded there when this
pipeline was built -- never in this repo, see README.md). Download them
into `data/raw/` here. The 5 normalized WAVs from this project's own dev
sandbox are also directly available to hand over at this point if Drive
access isn't set up yet by the time this step runs.

```bash
mkdir -p data/raw
# (place the WAV files here)
ls data/raw/
```

## 5. Prepare the dataset

```bash
python3 prepare_dataset.py --raw-dir data/raw --out-dir data/prepared --speaker-name owner --language en
```

**Check before continuing:** read `data/prepared/manifest.json`. Sanity
check `total_source_duration_minutes` roughly matches what's expected
(~23 min from the original recordings). Spot-check a few rows of
`data/prepared/metadata_train.csv` against their actual clip audio --
transcription errors here train the model on wrong text/audio pairs.

## 6. Train

```bash
python3 train.py \
  --train-csv data/prepared/metadata_train.csv \
  --eval-csv data/prepared/metadata_eval.csv \
  --output-dir checkpoints/run1 \
  --language en \
  --num-epochs 10
```

This downloads the ~2GB XTTS-v2 base checkpoint on first run (needs
network, which is exactly why this isn't happening in the dev sandbox).
Watch the eval loss across epochs (tensorboard logs land under
`checkpoints/run1/run/training/`) -- if it's still dropping meaningfully
at epoch 10, rerun with more epochs rather than accepting an undertrained
result; if it plateaus or starts rising (overfitting a small dataset is a
real risk here), fewer epochs or stopping early is the better call. This
is a judgment call made by actually looking at the numbers, not a fixed
rule to follow blindly.

## 7. Export and self-test

```bash
python3 export_voice.py \
  --train-result checkpoints/run1/train_result.json \
  --dataset-manifest data/prepared/manifest.json \
  --out-dir output/voice-v1
```

This runs a real load-and-synthesize smoke test automatically and writes
`output/voice-v1/self_test.wav`. **Actually listen to it** (or have the
owner listen, if there's any way to get the file to them quickly) before
treating this export as done -- a bundle that loads without error isn't
automatically a bundle that sounds right.

## 8. Get the export off the box

`output/voice-v1/` (model.pth + config.json + vocab.json +
speaker_reference.wav + voice_meta.json) is the sensitive artifact -- a
working clone of a real person's voice. Upload it to the owner's private
Google Drive immediately, not left sitting on a GPU rental box a moment
longer than necessary. Confirm the upload succeeded before tearing down
the instance.

## 9. Render a real book, still on this box (cheap to do here, proves the whole chain)

```bash
python3 synthesize.py \
  --voice-dir output/voice-v1 \
  --book-json <path to a public/audiobooks/<id>.json fetched from the repo> \
  --out-dir audio-output/<id>
```

This is also exactly the command that runs later, on CPU, whenever a new
book needs narration -- running it once here (where it's not actually
GPU-bound, Xtts.cpu() is used explicitly in both export_voice.py's
self-test and here) confirms the full pipeline produces real, usable
per-chunk audio before tearing down the rented instance and never coming
back to a GPU for this voice again.

## 10. Tear down

Stop/terminate the rented instance once steps 7-9 are confirmed good and
the export has been safely copied off it. Nothing on the box itself needs
to persist -- the raw recordings and the exported voice both now live in
the owner's private storage instead.
