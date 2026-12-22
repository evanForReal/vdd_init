# Runbook: fine-tuning the narrator voice on a rented GPU box

Almost all of this is now one script, `run_pipeline.sh` -- environment
setup, preflight, training, export, and packaging, in one idempotent,
self-backgrounding command. What's left below is only what genuinely can't
be automated from inside a rented box: renting it, getting raw audio onto
it, listening to the result, getting the export back off, and tearing the
instance down. Nothing with Drive/cloud-provider credentials belongs on a
rented box (see README.md's privacy section) -- that's the line that
decides what's in the script and what's a manual step here.

## 1. Rent a box

A single consumer-class GPU with **at least 16GB VRAM** (24GB/RTX 4090 or
3090 class is comfortable; an A100/H100 is unnecessary expense for a
~82M-decoder-scale fine-tune). Vast.ai or RunPod Community Cloud,
whichever is actually cheapest at the time.

## 2. Clone the repo and get the raw recordings into `data/raw/`

```bash
git clone https://github.com/evanForReal/vdd_init.git
cd vdd_init/voice-training
mkdir -p data/raw
# place the raw recordings here -- from the owner's private Drive folder,
# or handed over directly if Drive access isn't set up yet
ls data/raw/
```

## 3. Run the pipeline

```bash
bash run_pipeline.sh
```

This backgrounds itself and logs to `pipeline.log` -- check progress with
`tail -f pipeline.log` whenever convenient, no need to babysit it. It's
safe to just re-run `bash run_pipeline.sh` again after any interruption
(each stage skips if already done); `FORCE=1 bash run_pipeline.sh` redoes
every stage from scratch if something needs a genuine do-over.

If `preflight.py` (the first real stage) fails, the whole run stops there
automatically, before any GPU time gets spent on the actual multi-epoch
training -- read `pipeline.log` for the actual error.

## 4. When it finishes

The script's own final banner says this, but to spell it out:

1. **Listen to `output/voice-v1/self_test.wav`.** A bundle that exports
   without error is not automatically a bundle that sounds right.
2. **Get `output/voice-v1.zip` off this box** to the owner's own private
   storage -- it's the sensitive artifact (a working clone of a real
   person's voice) and shouldn't sit on a rental box a moment longer than
   necessary. Jupyter Lab's file browser (right-click the zip -> Download)
   is the path that's worked so far if direct SSH/scp isn't set up.
3. **Terminate the rented instance** once the zip is confirmed safely off
   it. Nothing here needs to keep running, or costing money, afterward.

## 5. (Optional, while still on this box) prove the full chain on a real book

```bash
python3 synthesize.py \
  --voice-dir output/voice-v1 \
  --book-json <path to a public/audiobooks/<id>.json fetched from the repo> \
  --out-dir audio-output/<id>
```

This is the exact command that runs later, on CPU, whenever a new book
needs narration -- running it once here (CPU-only, same as always) confirms
real, usable per-chunk audio comes out before tearing down and never
needing a GPU again for this voice.
